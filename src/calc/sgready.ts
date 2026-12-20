import { addMonths, monthStart, parts } from '../lib/dates'
import type { Model } from '../types'
import { aggregate, feedInAt, tariffAt, type Daily } from './engine'
import { WARMWASSER_PRO_PERSON } from './heating'

export interface SgMonat {
  start: number
  tage: number
  einsp: number
  wp: number
  /** WP-Strom, der heute aus dem Netz kommt (geschätzt) */
  wpNetz: number
  /** verschiebbar: Warmwasser + Heizung in den Mittag */
  verschiebbar: number
  /** tatsächlich verschoben (begrenzt durch nutzbaren Überschuss) */
  verschoben: number
  /** Mehrverbrauch durch höhere Temperaturen */
  mehr: number
  /** entgangene Einspeisevergütung (€) */
  entgangen: number
  ersparnis: number
}

export interface SgErgebnis {
  von: number
  bis: number
  monate: SgMonat[]
  verschoben: number
  mehr: number
  entgangen: number
  ersparnis: number
  /** Wert einer verschobenen kWh: Arbeitspreis − Vergütung (ct) */
  ctProKwh: number
  bezugVorher: number
  autarkieVorher?: number
  autarkieNachher?: number
  /** Jahre bis die Nachrüstung bezahlt ist */
  amortJahre?: number
  /** Zeitraum kürzer als ein Jahr: auf 12 Monate hochgerechnet */
  hochgerechnet: boolean
  ersparnisJahr: number
}

/**
 * SG-Ready-Rechner: Wie viel WP-Strom ließe sich in Stunden mit PV-Überschuss verschieben,
 * und was bringt das? Rechnet monatsweise mit den eigenen Werten der letzten 12 Monate.
 *
 * Verschiebbar sind Warmwasser (der Teil, der heute nicht schon tagsüber läuft) und ein Teil der
 * Heizung über Vorheizen (Sollwertanhebung). Begrenzt durch den nutzbaren Anteil der Einspeisung
 * und den WP-Strom, der heute aus dem Netz kommt. Jede verschobene kWh spart den Arbeitspreis,
 * kostet aber die Einspeisevergütung – samt Mehrverbrauch durch höhere Temperaturen.
 */
export function sgReady(daily: Daily, m: Model): SgErgebnis | undefined {
  if (!daily.days.length) return undefined
  const bis = daily.end
  const von = Math.max(daily.start, addMonths(bis, -12))
  if (bis - von < 28) return undefined
  const sg = m.settings.sg
  const h = m.settings.heiz
  const personen = m.settings.house.personen ?? 2
  const monate: SgMonat[] = []
  for (let a = monthStart(von); a < bis; a = addMonths(a, 1)) {
    const f = Math.max(a, von)
    const t = Math.min(addMonths(a, 1), bis)
    const s = aggregate(daily, f, t)
    if (!s.days || !s.nWp) continue
    const tage = s.days
    const pvAnteil = s.nWrE ? (s.wp > 0 ? s.pvWP / s.wp : 0) : (h.pvAnteil[parts(a).m] ?? 0)
    const wpNetz = s.wp * (1 - Math.min(1, Math.max(0, pvAnteil)))
    const wwStrom = h.warmwasser ? ((personen * WARMWASSER_PRO_PERSON) / 365) * tage / sg.jazWW : 0
    const ww = Math.min(wwStrom, s.wp) * (1 - sg.wwSchonSonne)
    const heiz = Math.max(0, s.wp - wwStrom) * sg.heizAnteil
    const verschiebbar = Math.min(ww + heiz, wpNetz)
    const verschoben = Math.min(verschiebbar, (s.ze * sg.nutzbar) / (1 + sg.verlust))
    const mehr = verschoben * sg.verlust
    // Preise in der Monatsmitte
    const mitte = Math.round((f + t) / 2)
    const ap = (tariffAt(m.tariffs, mitte)?.arbeitspreis ?? 0) / 100
    const ct = (feedInAt(m.feedins, mitte)?.ct ?? 0) / 100
    const entgangen = (verschoben + mehr) * ct
    const ersparnis = verschoben * ap - entgangen
    monate.push({ start: a, tage, einsp: s.ze, wp: s.wp, wpNetz, verschiebbar, verschoben, mehr, entgangen, ersparnis })
  }
  if (!monate.length) return undefined
  const sum = (k: keyof SgMonat) => monate.reduce((x, mo) => x + (mo[k] as number), 0)
  const t = aggregate(daily, von, bis)
  const verschoben = sum('verschoben')
  const mehr = sum('mehr')
  const ersparnis = sum('ersparnis')
  const tage = sum('tage')
  const ersparnisJahr = tage > 0 ? (ersparnis / tage) * 365 : 0
  const ap = tariffAt(m.tariffs, bis - 1)?.arbeitspreis ?? 0
  const ct = feedInAt(m.feedins, bis - 1)?.ct ?? 0
  let autarkieVorher: number | undefined
  let autarkieNachher: number | undefined
  if (t.nPv >= t.days && t.pv > 0) {
    const verbrauch = t.bezugP + t.pv - t.zeP
    autarkieVorher = 1 - t.bezugP / verbrauch
    autarkieNachher = 1 - (t.bezugP - verschoben) / (verbrauch + mehr)
  }
  return {
    von, bis, monate, verschoben, mehr, entgangen: sum('entgangen'), ersparnis, ctProKwh: ap - ct, bezugVorher: t.bezug,
    autarkieVorher, autarkieNachher,
    amortJahre: ersparnisJahr > 0 ? sg.kosten / ersparnisJahr : undefined,
    hochgerechnet: tage < 360, ersparnisJahr,
  }
}
