import { addMonths, fmtDayShort, monthStart, parts, toDay } from '../lib/dates'
import type { MeterConf, Model, Tariff, Vorjahr } from '../types'
import { aggregate, perDayOfMonth, type Daily, type Totals } from './engine'
import { customMeters, meterName } from './meters'

/* ───────────── Kostenaufstellung pro Monat ───────────── */

export interface CostRow {
  start: number
  from: number
  to: number
  /** alle Grundgebühren (Strom, WP-Tarif, eigene Zähler) */
  fix: number
  /** Arbeitskosten Strom */
  arbeit: number
  /** davon Wärmepumpe und Wallbox */
  wp: number
  wb: number
  verg: number
  /** mengenabhängige Kosten der eigenen Zähler */
  eigene: number
  /** fix + arbeit + eigene − verg */
  saldo: number
}

export function costTable(daily: Daily, from: number, to: number) {
  const rows: CostRow[] = []
  for (let a = monthStart(from); a < to; a = addMonths(a, 1)) {
    const f = Math.max(a, from)
    const b = Math.min(addMonths(a, 1), to)
    const t = aggregate(daily, f, b)
    if (!t.days) continue
    const fix = t.kGrund + t.kWPGrund + t.kCustGrund
    const arbeit = t.kHaus + t.kWP + t.kWB
    rows.push({
      start: a, from: t.from, to: t.to, fix, arbeit, wp: t.kWP, wb: t.kWB, verg: t.verg, eigene: t.kCustVar,
      saldo: fix + arbeit + t.kCustVar - t.verg,
    })
  }
  const sum = rows.reduce(
    (s, r) => ({
      ...s, fix: s.fix + r.fix, arbeit: s.arbeit + r.arbeit, wp: s.wp + r.wp, wb: s.wb + r.wb,
      verg: s.verg + r.verg, eigene: s.eigene + r.eigene, saldo: s.saldo + r.saldo,
    }),
    { start: from, from, to, fix: 0, arbeit: 0, wp: 0, wb: 0, verg: 0, eigene: 0, saldo: 0 } as CostRow,
  )
  return { rows, sum }
}

/* ───────────── Amortisation PV + Speicher ───────────── */

export interface Amortisation {
  invest: number
  /** Nutzen bis zur letzten Ablesung (Vorjahre + gemessen bzw. geschätzt) */
  nutzen: number
  gemessen: number
  /** aus eingetragenen Vorjahren */
  vorjahre: number
  /** Schätzung für die Zeit vor den Daten, wenn keine Vorjahre eingetragen sind */
  geschaetzt: number
  /** Vorjahre, die sich mit gemessenen Daten überschneiden und deshalb nicht zählen */
  ignoriert: number[]
  pct: number
  /** Nutzen pro Jahr (letzte 12 Monate oder hochgerechnet) */
  proJahr: number
  /** voraussichtlicher Tag der Amortisation */
  tag?: number
}

/** Nutzen eines Vorjahres: selbst genutzter PV-Strom × Arbeitspreis + Einspeisung × Vergütung. */
export const vorjahrNutzen = (v: Vorjahr) => (Math.max(0, v.pv - v.einsp) * v.ap + v.einsp * v.ct) / 100

/**
 * Nutzen = Ersparnis durch selbst genutzten PV-Strom + Einspeisevergütung.
 * Eingetragene Vorjahre zählen für die Jahre vor den gemessenen Daten. Ohne Vorjahre wird
 * die Zeit seit Inbetriebnahme aus dem PV-Gesamtzähler geschätzt (markiert).
 */
export function amortisation(daily: Daily, m: Model): Amortisation | undefined {
  const h = m.settings.house
  const invest = (h.investPv ?? 0) + (h.investSpeicher ?? 0)
  if (invest <= 0 || !daily.days.length) return undefined
  const all = aggregate(daily, daily.start, daily.end)
  const vj = m.vorjahre ?? []
  if (!all.nPv && !vj.length) return undefined
  const gemessen = all.ersparnis + all.verg
  const firstPvDay = daily.days.findIndex((d) => d.nPv > 0)
  const startJahr = parts(firstPvDay >= 0 ? daily.start + firstPvDay : daily.start).y
  const gueltig = vj.filter((v) => v.jahr < startJahr)
  const ignoriert = vj.filter((v) => v.jahr >= startJahr).map((v) => v.jahr)
  const vorjahre = gueltig.reduce((s, v) => s + vorjahrNutzen(v), 0)
  let geschaetzt = 0
  const firstPv = daily.series.pv[0]
  if (!vj.length && h.inbetrieb && firstPv && toDay(h.inbetrieb) < firstPv.day && all.pv > 0) {
    // PV-Gesamtstand zu Beginn der Daten = Ertrag seit Inbetriebnahme
    geschaetzt = Math.max(0, firstPv.v) * (gemessen / all.pv)
  }
  const nutzen = gemessen + vorjahre + geschaetzt
  const len = Math.min(365, daily.end - daily.start)
  const last = aggregate(daily, daily.end - len, daily.end)
  let proJahr = len > 0 ? ((last.ersparnis + last.verg) / len) * 365 : 0
  if (proJahr <= 0 && gueltig.length) proJahr = vorjahre / gueltig.length
  const rest = invest - nutzen
  const tag = rest <= 0 ? daily.end : proJahr > 0 ? Math.round(daily.end + (rest / proJahr) * 365) : undefined
  return { invest, nutzen, gemessen, vorjahre, geschaetzt, ignoriert, pct: nutzen / invest, proJahr, tag }
}

/* ───────────── Gesamtrechnung ───────────── */

export interface Gesamtrechnung {
  /** Tage mit PV-Daten / Tage im Zeitraum */
  abdeckung: number
  produziert: number
  eingespeist: number
  bezogen: number
  /** PV-Strom, der im Haus geblieben ist (direkt oder über den Speicher) */
  selbstGenutzt: number
  /** Gesamtverbrauch aus der Bilanz: Bezug + PV − Einspeisung */
  verbrauch: number
  /** Verbrauch laut Zählern, soweit vorhanden */
  haus?: number
  wp?: number
  wb?: number
  /** Bilanz − Summe der Zähler: Speicher- und Messverluste */
  verluste?: number
  autarkie: number
  eigenverbrauch: number
  /** Was der gesamte Verbrauch ohne PV gekostet hätte (Arbeitspreis + Grundgebühr) */
  ohnePv: number
  /** Was dich der Strom mit PV gekostet hat: Bezugskosten − Vergütung (ohne Bonus, der gälte auch ohne PV) */
  tatsaechlich: number
  /** ohnePv − tatsaechlich = selbst genutzter PV-Strom × Arbeitspreis + Vergütung */
  gespart: number
  /** davon durch selbst genutzten PV-Strom */
  gespartSelbst: number
}

/**
 * Energiebilanz und Geld für den Zeitraum: produziert, verbraucht, bezogen, eingespeist –
 * und was dich der Strom ohne PV gekostet hätte.
 */
export function gesamtrechnung(t: Totals, b: Bilanz): Gesamtrechnung | undefined {
  if (!t.nPv || t.pv <= 0) return undefined
  const produziert = t.pv
  const eingespeist = t.zeP
  const bezogen = t.bezugP
  const selbstGenutzt = Math.max(0, produziert - eingespeist)
  const verbrauch = bezogen + selbstGenutzt
  const voll = (n: number) => n >= t.nPv
  const haus = voll(t.nWrH) ? t.wrH : undefined
  const wp = voll(t.nWp) ? t.wp : undefined
  const wb = voll(t.nWb) ? t.wb : undefined
  const verluste = haus !== undefined && wp !== undefined && wb !== undefined ? verbrauch - haus - wp - wb : undefined
  const ohnePv = b.kosten + t.ersparnis
  const tatsaechlich = b.kosten - b.verguetung
  return {
    abdeckung: t.days ? t.nPv / t.days : 0,
    produziert, eingespeist, bezogen, selbstGenutzt, verbrauch, haus, wp, wb, verluste,
    autarkie: verbrauch > 0 ? 1 - bezogen / verbrauch : 0,
    eigenverbrauch: produziert > 0 ? selbstGenutzt / produziert : 0,
    ohnePv, tatsaechlich, gespart: ohnePv - tatsaechlich, gespartSelbst: t.ersparnis,
  }
}

/* ───────────── Vertragsende-Hinweise ───────────── */

export interface ContractHint {
  key: string
  text: string
  sub?: string
  /** Vertragsende */
  ende: number
  /** Kündigungsfrist bis */
  frist?: number
  title: string
}

const lastOf = (tariffs: Tariff[]) =>
  [...tariffs].sort((a, b) => (a.from < b.from ? 1 : -1))[0]

/**
 * Hinweis ab `contractLead` Wochen vor Ablauf bzw. vor der Kündigungsfrist,
 * bis ein neuer Tarif hinterlegt ist. Weggewischt: 7 Tage Ruhe.
 */
export function contractHints(m: Model, today: number, includeDismissed = false): ContractHint[] {
  const lead = (m.settings.contractLead ?? 8) * 7
  const out: ContractHint[] = []
  const check = (key: string, title: string, label: string, ende?: string, fristWochen?: number) => {
    if (!ende) return
    const e = toDay(ende)
    const frist = fristWochen ? e - fristWochen * 7 : undefined
    const stichtag = frist ?? e
    if (today < stichtag - lead) return
    const dismissed = m.settings.dismissed?.[key]
    if (!includeDismissed && dismissed && today < toDay(dismissed) + 7) return
    const vorbei = today > e
    out.push({
      key, title, ende: e, frist,
      text: vorbei ? `Dein ${label} ist am ${fmtDayShort(e)} ausgelaufen` : `Dein ${label} läuft am ${fmtDayShort(e)} aus`,
      sub:
        frist !== undefined && !vorbei
          ? today <= frist
            ? `Kündigen bis ${fmtDayShort(frist)} · noch ${frist - today} Tage`
            : `Kündigungsfrist ist am ${fmtDayShort(frist)} abgelaufen`
          : 'Neuen Tarif im Meisterbereich hinterlegen, dann verschwindet der Hinweis.',
    })
  }
  const hh = lastOf(m.tariffs.filter((t) => t.kind === 'haushalt'))
  if (hh) check(`tarif-${hh.id}-${hh.to}`, 'Stromvertrag', 'Stromvertrag', hh.to, hh.fristWochen)
  if (m.settings.wpTarifAktiv) {
    const wp = lastOf(m.tariffs.filter((t) => t.kind === 'wp'))
    if (wp) check(`tarif-${wp.id}-${wp.to}`, 'WP-Tarif', 'WP-Tarif', wp.to, wp.fristWochen)
  }
  for (const c of customMeters(m)) {
    if (!c.active || !c.costs?.vertragEnde) continue
    check(`zaehler-${c.id}-${c.costs.vertragEnde}`, meterName(c), `Vertrag für ${meterName(c)}`, c.costs.vertragEnde, c.costs.fristWochen)
  }
  return out.sort((a, b) => (a.frist ?? a.ende) - (b.frist ?? b.ende))
}

/** Ablesung fällig: seit dem 1. des Monats wurde noch nicht abgelesen. */
export function ablesungFaellig(m: Model, today: number) {
  if (!m.readings.length) return false
  const first = monthStart(today)
  return !m.readings.some((r) => toDay(r.date) >= first)
}

/* ───────────── Bilanz: bezogen, bezahlt, eingespeist, bekommen ───────────── */

export interface Bilanz {
  /** Strombezug */
  bezug: number
  /** Stromkosten (Arbeitspreis × Bezug + Grundgebühren) */
  kosten: number
  /** davon Arbeitspreis × Bezug */
  arbeit: number
  /** davon Grundgebühren (Strom und WP-Tarif) */
  grund: number
  /** Abschläge, anteilig nach Tagen */
  bezahlt: number
  /** Sonderzahlungen Strom: + bekommen, − bezahlt */
  sonderStrom: number
  /** > 0 Guthaben beim Strom */
  diffStrom: number
  einsp: number
  /** Einspeisevergütung (Einspeisung × Vergütungssatz) */
  verguetung: number
  /** Einspeise-Abschläge anteilig + Sonderzahlungen Einspeisung */
  bekommen: number
  sonderEinsp: number
  /** > 0 du bekommst noch Geld für die Einspeisung */
  diffEinsp: number
  /** Gesamt: > 0 im Plus, < 0 im Minus */
  saldo: number
  /** Was der Strom tatsächlich gekostet hat: Kosten − Bonus/Sonderzahlungen Strom − Vergütung */
  netto: number
}

/**
 * Wie viel habe ich bezogen und dafür schon bezahlt, wie viel eingespeist und dafür schon bekommen –
 * und bin ich damit im Plus oder im Minus? Abschläge zählen anteilig nach Tagen, Sonderzahlungen am Zahltag.
 */
export function bilanz(t: Totals, sonder?: { strom: number; einsp: number }): Bilanz {
  if (sonder) t = { ...t, sonderStrom: sonder.strom, sonderEinsp: sonder.einsp }
  const arbeit = t.kHaus + t.kWP + t.kWB
  const grund = t.kGrund + t.kWPGrund
  const kosten = arbeit + grund
  const diffStrom = t.abStrom + t.sonderStrom - kosten
  const bekommen = t.abEinsp + t.sonderEinsp
  const diffEinsp = t.verg - bekommen
  return {
    bezug: t.bezug, kosten, arbeit, grund, bezahlt: t.abStrom, sonderStrom: t.sonderStrom, diffStrom,
    einsp: t.ze, verguetung: t.verg, bekommen, sonderEinsp: t.sonderEinsp, diffEinsp,
    saldo: diffStrom + diffEinsp,
    netto: kosten - t.sonderStrom - t.verg,
  }
}

/* ───────────── Eigene Zähler auf der Startseite ───────────── */

export interface CustomBilanz {
  meter: MeterConf
  /** Menge im Zeitraum */
  qty: number
  /** Tage mit Daten */
  n: number
  grund: number
  /** Preisbestandteile mit Menge und Kosten */
  parts: { name: string; preis: number; menge: number; kosten: number; minus?: string }[]
  kosten: number
  /** Abschläge anteilig nach Tagen */
  bezahlt: number
  /** > 0 Guthaben */
  diff: number
  hatAbschlag: boolean
}

/** Verbrauch, Kostenaufstellung und Abschläge eines eigenen Zählers im Zeitraum [from, to). */
export function customBilanz(daily: Daily, meter: MeterConf, from: number, to: number): CustomBilanz {
  const c = daily.custom[meter.id]
  const costs = meter.costs
  const a = Math.max(from, daily.start)
  const b = Math.min(to, daily.end)
  let qty = 0
  let n = 0
  let grund = 0
  let bezahlt = 0
  const parts = new Map<string, { name: string; preis: number; menge: number; kosten: number; minus?: string }>()
  for (let day = a; day < b; day++) {
    const i = day - daily.start
    for (const ab of costs?.abschlaege ?? [])
      if (toDay(ab.from) <= day && (!ab.to || toDay(ab.to) >= day)) bezahlt += perDayOfMonth(ab.betrag, day)
    if (!c || Number.isNaN(c.qty[i])) continue
    const q = c.qty[i]
    qty += q
    n++
    grund += c.grund[i]
    for (const p of costs?.parts ?? []) {
      if (toDay(p.from) > day || (p.to && toDay(p.to) < day)) continue
      const other = p.minus ? daily.custom[p.minus]?.qty[i] : undefined
      const menge = Math.max(0, q - (other === undefined || Number.isNaN(other) ? 0 : other))
      const key = `${p.name}|${p.preis}|${p.minus ?? ''}`
      const cur = parts.get(key) ?? { name: p.name, preis: p.preis, menge: 0, kosten: 0, minus: p.minus }
      cur.menge += menge
      cur.kosten += menge * p.preis
      parts.set(key, cur)
    }
  }
  const list = [...parts.values()]
  const kosten = grund + list.reduce((s, p) => s + p.kosten, 0)
  return {
    meter, qty, n, grund, parts: list, kosten, bezahlt, diff: bezahlt - kosten,
    hatAbschlag: (costs?.abschlaege.length ?? 0) > 0,
  }
}

/**
 * Sonderzahlungen (Bonus, Gutschrift, Nachzahlung) mit Datum in [from, to): + bekommen, − bezahlt.
 * Unabhängig von den Ablesungen – ein Bonus nach der letzten Ablesung zählt trotzdem.
 */
export function sonderSumme(model: Pick<Model, 'sonderzahlungen'>, from: number, to: number) {
  let strom = 0
  let einsp = 0
  for (const z of model.sonderzahlungen ?? []) {
    const d = toDay(z.date)
    if (d < from || d >= to) continue
    const v = z.richtung === 'bezahlt' ? -z.betrag : z.betrag
    if (z.bereich === 'einspeisung') einsp += v
    else strom += v
  }
  return { strom, einsp }
}

/**
 * Zeitraum für Sonderzahlungen: ab dem gewählten Beginn (auch vor der ersten Ablesung);
 * endet der Zeitraum bei der letzten Ablesung, zählen Zahlungen bis heute mit.
 */
export function sonderZeitraum(daily: Daily, from: number, to: number, today: number) {
  return { from, to: to >= daily.end ? Math.max(to, today + 1) : to }
}

/* ───────────── Gesamtrechnung: Was ist da, was fehlt? ───────────── */

export type CheckKey = 'bezug' | 'einsp' | 'wp' | 'pv' | 'wrHaus' | 'wb'
export const CHECK_NAME: Record<CheckKey, string> = {
  bezug: 'Netzbezug',
  einsp: 'Einspeisung',
  wp: 'Wärmepumpe',
  pv: 'PV-Ertrag',
  wrHaus: 'Hausverbrauch',
  wb: 'Wallbox',
}

export interface CheckRow {
  key: CheckKey
  name: string
  /** Stand am 1.1. */
  start?: { v: number; quelle: 'ablesung' | 'jahreswert' | 'berechnet' }
  /** Wert wird als „seit 1.1.“ eingetragen – ein Stand am 1.1. ist nicht nötig */
  jahreswert: boolean
  /** letzter eingetragener Stand bis zum Stichtag; bei Jahreswerten zusätzlich der Wert seit 1.1. */
  zuletzt?: { v: number; day: number; jahr?: number }
  /** am Stichtag vorhanden */
  amStichtag: boolean
}

/**
 * Für das Jahr des Stichtags: Welche Stände sind am 1. Januar bekannt (aus einer Ablesung, aus „seit 1.1.“
 * oder zwischen zwei Ablesungen berechnet), und welche liegen schon für den Stichtag vor?
 */
export function gesamtCheck(model: Pick<Model, 'readings' | 'gesamt'>, daily: Daily, stichtag: number): CheckRow[] {
  const y = parts(stichtag).y
  const jan1 = toDay(`${y}-01-01`)
  const keys: CheckKey[] = ['bezug', 'einsp', 'wp', 'pv', 'wrHaus', 'wb']
  const gesamtFeld: Partial<Record<CheckKey, 'wp' | 'pv' | 'haus' | 'wb'>> = { wp: 'wp', pv: 'pv', wrHaus: 'haus', wb: 'wb' }
  return keys.map((key) => {
    const pts = daily.series[key] ?? []
    const at = pts.find((p) => p.day === jan1)
    let start: CheckRow['start']
    if (at) {
      const ausAblesung = model.readings.some((r) => toDay(r.date) === jan1 && r.values[key] !== undefined)
      const ausGesamt = model.gesamt.some((g) => g.date === `${y}-01-01` && gesamtFeld[key] && g[gesamtFeld[key]!] !== undefined)
      start = { v: at.v, quelle: ausAblesung || ausGesamt ? 'ablesung' : 'jahreswert' }
    } else {
      const before = [...pts].reverse().find((p) => p.day < jan1)
      const after = pts.find((p) => p.day > jan1)
      if (before && after) start = { v: before.v + ((after.v - before.v) * (jan1 - before.day)) / (after.day - before.day), quelle: 'berechnet' }
    }
    const jahreswert = key === 'pv' || key === 'wrHaus' || key === 'wb'
    if (jahreswert) start = { v: 0, quelle: 'jahreswert' }
    const last = [...pts].reverse().find((p) => p.day <= stichtag && p.day >= jan1)
    return {
      key, name: CHECK_NAME[key], start, jahreswert,
      zuletzt:
        last && last.day > jan1
          ? { v: last.v, day: last.day, jahr: jahreswert ? last.v - (pts.find((q) => q.day === jan1)?.v ?? 0) : undefined }
          : undefined,
      amStichtag: !!last && last.day === stichtag,
    }
  })
}
