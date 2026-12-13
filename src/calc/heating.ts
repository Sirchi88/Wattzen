import { parts } from '../lib/dates'
import type { Daemmung, HeizSystem, Model } from '../types'
import { feedInAt, tariffAt, wpSeparatAm, type Daily } from './engine'
import { hgtSum, type Climate, type WxMap } from './smart'

/** Heizwert der Brennstoffe */
export const KWH_PRO_LITER_OEL = 10
export const KWH_PRO_KG_PELLETS = 4.9

/** CO₂ je kWh Endenergie (kg), gerundete Richtwerte */
export const CO2 = { oel: 0.266, gas: 0.201, pellets: 0.023, fernwaerme: 0.18, strom: 0.38 }

/** Spezifischer Heizwärmebedarf je Dämmstandard, kWh pro m² und Jahr (Richtwerte) */
export const DAEMMUNG: Record<Daemmung, { name: string; kwhM2: number }> = {
  unsaniert: { name: 'Unsaniert (vor 1978)', kwhM2: 200 },
  teilsaniert: { name: 'Teilsaniert', kwhM2: 130 },
  gut: { name: 'Gut gedämmt (ab ca. 2002 oder saniert)', kwhM2: 80 },
  neubau: { name: 'Neubau / KfW 55', kwhM2: 45 },
  passiv: { name: 'Passivhaus', kwhM2: 15 },
}
/** Warmwasser pro Person und Jahr, kWh Wärme */
export const WARMWASSER_PRO_PERSON = 700

export const SYSTEM_NAME: Record<HeizSystem, string> = {
  oelAlt: 'Ölheizung, 20 Jahre alt',
  oelNeu: 'Öl-Brennwert, neu',
  gas: 'Gas-Brennwert',
  pellets: 'Pelletheizung',
  fernwaerme: 'Fernwärme',
}

export interface Alternative {
  key: HeizSystem
  name: string
  eta: number
  /** Endenergie (Brennstoff) in kWh */
  endenergie: number
  /** Menge in natürlicher Einheit, z. B. Liter Heizöl */
  menge: { v: number; einheit: string }
  brennstoff: number
  fix: number
  kosten: number
  co2: number
  /** > 0: so viel teurer als die Wärmepumpe */
  mehr: number
}

export interface Heizvergleich {
  tage: number
  wp: number
  /** PV-Strom in der WP (geschätzt oder gemessen) */
  pv: number
  netz: number
  /** Anteil der Tage mit gemessenem PV-Anteil (WechselRichter) */
  pvGemessen: number
  /** Wärme für Heizung und Warmwasser */
  waerme: number
  /** Anteil der Wärme aus dem Wärmemengenzähler */
  waermeGemessen: number
  wpKosten: { netz: number; pv: number; grund: number; wartung: number; gesamt: number }
  /** durchschnittliche Preise im Zeitraum, ct/kWh */
  ctNetz: number
  ctPv: number
  wpCo2: number
  alternativen: Alternative[]
  /** Gegenprobe aus Gebäudedaten, falls Wohnfläche hinterlegt */
  gebaeude?: { erwartet: number; heizung: number; warmwasser: number; abweichung: number }
}

/**
 * Was Heizen und Warmwasser im Zeitraum [from, to) mit der Wärmepumpe gekostet hat –
 * und was dieselbe Wärme mit anderen Heizungen gekostet hätte.
 *
 * WP-Strom aus dem Netz kostet den Arbeitspreis. PV-Strom in der WP kostet die entgangene
 * Einspeisevergütung (der Strom hätte sonst Geld gebracht). Ohne WechselRichter-Daten wird der
 * PV-Anteil je Monat geschätzt. Wärme = WP-Strom × Jahresarbeitszahl, wo kein Wärmemengenzähler misst.
 */
export function heizvergleich(
  daily: Daily,
  model: Model,
  from: number,
  to: number,
  wx?: WxMap,
  clim?: Climate,
): Heizvergleich | undefined {
  const h = model.settings.heiz
  const a = Math.max(from, daily.start)
  const b = Math.min(to, daily.end)
  if (b <= a) return undefined
  let wp = 0
  let pv = 0
  let netz = 0
  let pvTage = 0
  let waerme = 0
  let waermeMess = 0
  let kNetz = 0
  let kPv = 0
  let grund = 0
  let tageWp = 0
  for (let day = a; day < b; day++) {
    const d = daily.days[day - daily.start]
    if (!d.nWp) continue
    tageWp++
    const sep = wpSeparatAm(model, day)
    // PV-Anteil: gemessen, wenn der WechselRichter-Export erfasst ist, sonst Schätzung je Monat
    let pvDay: number
    if (sep) pvDay = 0
    else if (d.nWrE) {
      pvDay = d.pvWP
      pvTage++
    } else pvDay = d.wp * (h.pvAnteil[parts(day).m] ?? 0)
    pvDay = Math.min(Math.max(0, pvDay), d.wp)
    const netzDay = d.wp - pvDay
    const t = tariffAt(model.tariffs, day, sep ? 'wp' : 'haushalt')
    const ap = (t?.arbeitspreis ?? 0) / 100
    const ct = (feedInAt(model.feedins, day)?.ct ?? 0) / 100
    wp += d.wp
    pv += pvDay
    netz += netzDay
    kNetz += netzDay * ap
    kPv += pvDay * ct
    grund += d.kWPGrund
    if (d.nWpW) {
      waerme += d.wpW
      waermeMess += d.wpW
    } else waerme += d.wp * h.jaz
  }
  if (!tageWp || wp <= 0) return undefined
  const tage = b - a
  const jahr = tage / 365
  const wartungWp = h.wartung.wp * jahr
  const wpGesamt = kNetz + kPv + grund + wartungWp
  const preis: Record<HeizSystem, { ctKwh: number; grundJahr: number; menge: (kwh: number) => { v: number; einheit: string }; co2: number }> = {
    oelAlt: { ctKwh: (h.oelProLiter / KWH_PRO_LITER_OEL) * 100, grundJahr: 0, menge: (k) => ({ v: k / KWH_PRO_LITER_OEL, einheit: 'l Heizöl' }), co2: CO2.oel },
    oelNeu: { ctKwh: (h.oelProLiter / KWH_PRO_LITER_OEL) * 100, grundJahr: 0, menge: (k) => ({ v: k / KWH_PRO_LITER_OEL, einheit: 'l Heizöl' }), co2: CO2.oel },
    gas: { ctKwh: h.gasCt, grundJahr: h.gasGrundJahr, menge: (k) => ({ v: k, einheit: 'kWh Gas' }), co2: CO2.gas },
    pellets: { ctKwh: (h.pelletsProTonne / 1000 / KWH_PRO_KG_PELLETS) * 100, grundJahr: 0, menge: (k) => ({ v: k / KWH_PRO_KG_PELLETS / 1000, einheit: 't Pellets' }), co2: CO2.pellets },
    fernwaerme: { ctKwh: h.fernwaermeCt, grundJahr: h.fernwaermeGrundJahr, menge: (k) => ({ v: k, einheit: 'kWh Fernwärme' }), co2: CO2.fernwaerme },
  }
  const alternativen: Alternative[] = h.systeme.map((key) => {
    const p = preis[key]
    const eta = h.eta[key]
    const endenergie = waerme / eta
    const brennstoff = (endenergie * p.ctKwh) / 100
    const fix = (p.grundJahr + h.wartung[key]) * jahr
    const kosten = brennstoff + fix
    return {
      key, name: SYSTEM_NAME[key], eta, endenergie, menge: p.menge(endenergie), brennstoff, fix, kosten,
      co2: endenergie * p.co2, mehr: kosten - wpGesamt,
    }
  })

  // Gegenprobe aus Gebäudedaten: Heizwärme nach Heizgradtagen verteilt, Warmwasser gleichmäßig
  let gebaeude: Heizvergleich['gebaeude']
  const flaeche = model.settings.house.flaeche
  if (flaeche && clim) {
    const grenze = model.settings.heizgrenze
    const wxm = wx ?? new Map()
    const jahrHgt = hgtSum(a - 365, a, new Map(), clim, grenze) || 1
    const anteil = Math.min(2, hgtSum(a, b, wxm, clim, grenze) / jahrHgt)
    const heizung = flaeche * DAEMMUNG[h.daemmung].kwhM2 * anteil
    const ww = h.warmwasser ? (model.settings.house.personen ?? 2) * WARMWASSER_PRO_PERSON * jahr : 0
    const erwartet = heizung + ww
    gebaeude = { erwartet, heizung, warmwasser: ww, abweichung: erwartet > 0 ? waerme / erwartet - 1 : 0 }
  }

  return {
    tage, wp, pv, netz, pvGemessen: tageWp ? pvTage / tageWp : 0,
    waerme, waermeGemessen: waerme > 0 ? waermeMess / waerme : 0,
    wpKosten: { netz: kNetz, pv: kPv, grund, wartung: wartungWp, gesamt: wpGesamt },
    ctNetz: netz > 0 ? (kNetz / netz) * 100 : 0,
    ctPv: pv > 0 ? (kPv / pv) * 100 : 0,
    wpCo2: netz * CO2.strom,
    alternativen: alternativen.sort((x, y) => x.kosten - y.kosten),
    gebaeude,
  }
}
