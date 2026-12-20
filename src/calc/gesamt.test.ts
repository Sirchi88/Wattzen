import { describe, expect, it } from 'vitest'
import { toDay } from '../lib/dates'
import type { GesamtEintrag } from '../types'
import { aggregate, computeDaily, gesamtPunkte } from './engine'
import { amortisation, bilanz, gesamtCheck, gesamtrechnung, vorjahrNutzen } from './finance'
import { model, rd, tarif } from './testutil'

// Ablesungen am Hauptzähler und an der WP; PV, Haus und Wallbox aus der Gesamtrechnung
const readings = [
  rd('2026-01-01', { bezug: 10000, einsp: 20000, wp: 5000 }),
  rd('2026-12-01', { bezug: 13000, einsp: 26000, wp: 7500 }),
]
// Am 1.12.: PV gesamt 40.000 (seit 1.1.: 9.500), Haus gesamt 20.000 (seit 1.1.: 2.600), Wallbox 6.000 (seit 1.1.: 1.200)
const eintrag: GesamtEintrag = { id: 'g', date: '2026-12-01', pvJahr: 9500, hausJahr: 2600, wbJahr: 1200 }
const m = model({
  readings,
  gesamt: [eintrag],
  tariffs: [tarif('2025-01-01', 30, 15)],
  feedins: [{ id: 'f', from: '2025-01-01', ct: 8 }],
  s: { house: { investPv: 15000, investSpeicher: 6000, inbetrieb: '2022-06-01' } },
})
const daily = computeDaily(m)
const t = aggregate(daily, toDay('2026-01-01'), toDay('2026-12-01'))
const b = bilanz(t)
const g = gesamtrechnung(t, b)!

describe('Gesamtrechnung: Jahreswerte für PV, Haus und Wallbox', () => {
  it('jedes Jahr beginnt am 1.1. bei 0', () => {
    const p = gesamtPunkte([eintrag]).filter((r) => r.values.pv !== undefined)
    expect(p.map((r) => [r.date, r.values.pv])).toEqual([
      ['2026-01-01', 0],
      ['2026-12-01', 9500],
    ])
  })

  it('Jahreswechsel: Sockel = Jahreswert zum 31.12., fortgeschrieben ab dem letzten Eintrag', () => {
    const p = gesamtPunkte([
      { id: 'a', date: '2026-12-01', pvJahr: 9500 },
      { id: 'b', date: '2027-03-01', pvJahr: 1000 },
    ]).filter((r) => r.values.pv !== undefined)
    const jan27 = p.find((r) => r.date === '2027-01-01')!.values.pv!
    // 9.500 in 334 Tagen → bis 1.1.2027 (31 Tage mehr) fortgeschrieben
    expect(jan27).toBeCloseTo(9500 + (9500 / 334) * 31, 6)
    expect(p.find((r) => r.date === '2027-03-01')!.values.pv).toBeCloseTo(jan27 + 1000, 6)
  })

  it('Eintrag am 31.12. ergibt den Jahreswert fast exakt', () => {
    const p = gesamtPunkte([
      { id: 'a', date: '2026-12-31', pvJahr: 9800 },
      { id: 'b', date: '2027-02-01', pvJahr: 500 },
    ]).filter((r) => r.values.pv !== undefined)
    expect(p.find((r) => r.date === '2027-01-01')!.values.pv!).toBeCloseTo(9800 + 9800 / 364, 6)
  })

  it('Wärmepumpe als Zählerstand', () => {
    const p = gesamtPunkte([{ id: 'w', date: '2026-12-01', wp: 7500 }])
    expect(p).toEqual([{ id: 'g-wp-w', date: '2026-12-01', values: { wp: 7500 } }])
  })

  it('ältere Einträge mit Gesamtstand werden weiter gelesen', () => {
    expect(gesamtPunkte([{ id: 'x', date: '2026-05-01', pv: 100 }])).toEqual([{ id: 'g-pv-x', date: '2026-05-01', values: { pv: 100 } }])
  })
})

describe('Gesamtrechnung: Energie', () => {
  it('produziert, eingespeist, bezogen, selbst genutzt', () => {
    expect(g.abdeckung).toBe(1)
    expect(g.produziert).toBeCloseTo(9500)
    expect(g.eingespeist).toBeCloseTo(6000)
    expect(g.bezogen).toBeCloseTo(3000)
    expect(g.selbstGenutzt).toBeCloseTo(3500)
  })

  it('Gesamtverbrauch = Bezug + PV − Einspeisung, aufgeteilt nach Zählern', () => {
    expect(g.verbrauch).toBeCloseTo(6500)
    expect(g.haus).toBeCloseTo(2600)
    expect(g.wp).toBeCloseTo(2500)
    expect(g.wb).toBeCloseTo(1200)
    // 6.500 − (2.600 + 2.500 + 1.200) = 200 kWh Speicher- und Messverluste
    expect(g.verluste).toBeCloseTo(200)
  })

  it('Autarkie und Eigenverbrauch', () => {
    expect(g.autarkie).toBeCloseTo(1 - 3000 / 6500)
    expect(g.eigenverbrauch).toBeCloseTo(3500 / 9500)
  })
})

describe('Gesamtrechnung: Geld', () => {
  it('ohne PV hätte der ganze Verbrauch Arbeitspreis + Grundgebühr gekostet', () => {
    expect(g.ohnePv).toBeCloseTo(6500 * 0.3 + b.grund)
  })

  it('tatsächlich: Bezugskosten − Vergütung; gespart = selbst genutzt × Arbeitspreis + Vergütung', () => {
    expect(g.tatsaechlich).toBeCloseTo(3000 * 0.3 + b.grund - 6000 * 0.08)
    expect(g.gespart).toBeCloseTo(3500 * 0.3 + 6000 * 0.08)
    expect(g.gespartSelbst).toBeCloseTo(3500 * 0.3)
  })

  it('ein Tarif-Bonus ändert die PV-Ersparnis nicht', () => {
    const b2 = bilanz(t, { strom: 81, einsp: 0 })
    expect(gesamtrechnung(t, b2)!.gespart).toBeCloseTo(g.gespart)
  })

  it('ohne PV-Daten keine Gesamtrechnung', () => {
    const m2 = model({ readings, tariffs: m.tariffs })
    const t2 = aggregate(computeDaily(m2), toDay('2026-01-01'), toDay('2026-12-01'))
    expect(gesamtrechnung(t2, bilanz(t2))).toBeUndefined()
  })
})

describe('Amortisation mit Vorjahren', () => {
  const vj = [
    { id: 'a', jahr: 2023, pv: 9800, bezug: 3500, einsp: 6200, ap: 40, ct: 8.2 },
    { id: 'b', jahr: 2024, pv: 9600, bezug: 3300, einsp: 6100, ap: 35, ct: 8.2 },
    { id: 'c', jahr: 2026, pv: 9500, bezug: 3000, einsp: 6000, ap: 30, ct: 8 },
  ]

  it('Nutzen eines Vorjahres', () => {
    expect(vorjahrNutzen(vj[0])).toBeCloseTo(3600 * 0.4 + 6200 * 0.082)
  })

  it('zählt Vorjahre vor den gemessenen Daten, überspringt Überschneidungen', () => {
    const a = amortisation(daily, { ...m, vorjahre: vj })!
    expect(a.invest).toBe(21000)
    expect(a.vorjahre).toBeCloseTo(vorjahrNutzen(vj[0]) + vorjahrNutzen(vj[1]))
    expect(a.ignoriert).toEqual([2026])
    expect(a.geschaetzt).toBe(0)
    expect(a.nutzen).toBeCloseTo(a.gemessen + a.vorjahre)
    expect(a.pct).toBeCloseTo(a.nutzen / 21000)
    expect(a.tag).toBeGreaterThan(daily.end)
  })

  it('ohne Vorjahre: Schätzung aus einem älteren PV-Gesamtstand zu Beginn', () => {
    const m3 = model({ ...m, gesamt: [{ id: 'a', date: '2026-01-01', pv: 30500 }, { id: 'b', date: '2026-12-01', pv: 40000 }], s: m.settings })
    const a = amortisation(computeDaily(m3), m3)!
    expect(a.vorjahre).toBe(0)
    // 30.500 kWh vor dem 1.1. × Nutzen pro kWh PV im gemessenen Zeitraum
    expect(a.geschaetzt).toBeCloseTo(30500 * (a.gemessen / 9500))
  })
})

describe('Gesamtrechnung: Prüfliste', () => {
  it('zeigt, woher der Stand am 1.1. kommt und was zum Stichtag fehlt', () => {
    const m2 = model({
      readings: [
        rd('2025-12-20', { bezug: 9900, einsp: 19900 }),
        rd('2026-01-01', { bezug: 10000, einsp: 20000, wp: 5000 }),
        rd('2026-12-19', { bezug: 13000, einsp: 26000 }),
      ],
      gesamt: [{ id: 'g', date: '2026-12-01', pv: 40000, pvJahr: 9500, haus: 20000 }],
    })
    const rows = gesamtCheck(m2, computeDaily(m2), toDay('2026-12-19'))
    const r = (k: string) => rows.find((x) => x.key === k)!
    expect(r('bezug').start).toEqual({ v: 10000, quelle: 'ablesung' })
    expect(r('bezug').amStichtag).toBe(true)
    expect(r('wp').start?.quelle).toBe('ablesung')
    expect(r('wp').amStichtag).toBe(false)
    expect(r('pv').jahreswert).toBe(true)
    expect(r('pv').start?.quelle).toBe('jahreswert')
    expect(r('pv').zuletzt?.day).toBe(toDay('2026-12-01'))
    // Jahreswert seit 1.1. statt durchlaufendem Stand
    expect(r('pv').zuletzt?.jahr).toBeCloseTo(9500)
    expect(r('bezug').zuletzt?.jahr).toBeUndefined()
    expect(r('pv').amStichtag).toBe(false)
    // PV, Haus und Wallbox brauchen keinen Stand am 1.1.
    expect(r('wrHaus').jahreswert).toBe(true)
    expect(r('wb').start?.quelle).toBe('jahreswert')
    expect(r('wb').amStichtag).toBe(false)
    expect(r('bezug').jahreswert).toBe(false)
  })
})
