import { describe, expect, it } from 'vitest'
import type { MeterConf } from '../types'
import { toDay } from '../lib/dates'
import { aggregate, computeDaily } from './engine'
import { bilanz, customBilanz, sonderSumme, sonderZeitraum } from './finance'
import { mergeMeters, orderedGroups } from './meters'
import { GERMANY, smartForecast } from './smart'
import { model, rd, tarif } from './testutil'

describe('Bilanz: bezogen, bezahlt, eingespeist, bekommen', () => {
  // Januar 2026: 31 Tage, 310 kWh Bezug, 62 kWh Einspeisung
  const m = model({
    readings: [rd('2026-01-01', { bezug: 1000, einsp: 500, wp: 200 }), rd('2026-02-01', { bezug: 1310, einsp: 562, wp: 340 })],
    tariffs: [tarif('2025-01-01', 30, 12.4)],
    feedins: [{ id: 'f', from: '2025-01-01', ct: 8 }],
    abschlaege: [{ id: 'a', from: '2025-01-01', betrag: 100 }],
    feedinAbschlaege: [{ id: 'fa', from: '2025-01-01', betrag: 10 }],
    sonderzahlungen: [
      { id: 's', date: '2026-01-20', betrag: 88, richtung: 'bekommen', bereich: 'strom', notiz: 'Bonus' },
      { id: 's2', date: '2026-03-01', betrag: 50, richtung: 'bekommen', bereich: 'strom' },
    ],
  })
  const t = aggregate(computeDaily(m), toDay('2026-01-01'), toDay('2026-02-01'))
  const b = bilanz(t)

  it('rechnet Kosten und anteilige Abschläge', () => {
    expect(b.bezug).toBeCloseTo(310)
    expect(b.kosten).toBeCloseTo(310 * 0.3 + 12.4)
    expect(b.arbeit).toBeCloseTo(93)
    expect(b.grund).toBeCloseTo(12.4)
    // voller Monat = voller Abschlag
    expect(b.bezahlt).toBeCloseTo(100)
    // Sonderzahlung im Zeitraum zählt, die im März nicht
    expect(b.sonderStrom).toBe(88)
    expect(b.diffStrom).toBeCloseTo(100 + 88 - (93 + 12.4))
  })

  it('rechnet Vergütung gegen Einspeise-Abschläge', () => {
    expect(b.verguetung).toBeCloseTo(62 * 0.08)
    expect(b.bekommen).toBeCloseTo(10)
    expect(b.diffEinsp).toBeCloseTo(4.96 - 10)
  })

  it('Saldo: im Plus oder im Minus', () => {
    expect(b.saldo).toBeCloseTo(b.diffStrom + b.diffEinsp)
    expect(b.saldo).toBeGreaterThan(0)
    expect(b.netto).toBeCloseTo(b.kosten - b.sonderStrom - b.verguetung)
  })

  it('verteilt Abschläge auf Teilzeiträume nach Tagen', () => {
    const half = bilanz(aggregate(computeDaily(m), toDay('2026-01-01'), toDay('2026-01-16')))
    expect(half.bezahlt).toBeCloseTo((100 * 15) / 31)
    expect(half.sonderStrom).toBe(0)
  })

  it('bezahlte Sonderzahlung verringert das Plus', () => {
    const m2 = model({ ...m, sonderzahlungen: [{ id: 'x', date: '2026-01-10', betrag: 40, richtung: 'bezahlt', bereich: 'einspeisung' }] })
    const b2 = bilanz(aggregate(computeDaily(m2), toDay('2026-01-01'), toDay('2026-02-01')))
    expect(b2.sonderEinsp).toBe(-40)
    expect(b2.diffEinsp).toBeCloseTo(4.96 - 10 + 40)
  })

  it('Hochrechnung zählt die Vergütung auch ohne Einspeise-Abschlag', () => {
    const m2 = { ...m, feedinAbschlaege: [] }
    const f = smartForecast(computeDaily(m2), m2, { wx: new Map(), clim: GERMANY, today: toDay('2026-02-01') })!
    expect(f.einsp!.erhalten).toBe(0)
    expect(f.einsp!.saldo).toBeCloseTo(f.einsp!.verg)
    expect(f.gesamt.differenz).toBeCloseTo(f.strom.differenz - f.einsp!.verg)
  })

  it('Prognose zieht Sonderzahlungen im Jahr ab', () => {
    const daily = computeDaily(m)
    const ctx = { wx: new Map(), clim: GERMANY, today: toDay('2026-02-01') }
    const ohne = smartForecast(daily, { ...m, sonderzahlungen: [] }, ctx)!
    const mit = smartForecast(daily, m, ctx)!
    expect(ohne.strom.differenz - mit.strom.differenz).toBeCloseTo(138)
  })
})

describe('Standard-Zähler', () => {
  it('erfasst nur Netzbezug, Einspeisung und Wärmepumpe mit 2 Nachkommastellen', () => {
    const fields = orderedGroups(mergeMeters([])).flatMap((g) => g.meters)
    expect(fields.map((f) => f.id)).toEqual(['bezug', 'einsp', 'wp'])
    expect(fields.every((f) => f.decimals === 2)).toBe(true)
  })
})

describe('Eigene Zähler: Bilanz auf der Startseite', () => {
  const wasser: MeterConf = {
    id: 'c_w', builtin: false, group: 'eigene', name: 'Wasser', icon: 'droplet', color: 'wasser', unit: 'm³', decimals: 3,
    active: true, order: 0,
    costs: {
      grund: [{ id: 'g', from: '2026-01-01', eurMonat: 3.1 }],
      parts: [
        { id: 'p1', from: '2026-01-01', name: 'Frischwasser', preis: 2 },
        { id: 'p2', from: '2026-01-01', name: 'Abwasser', preis: 3, minus: 'c_g' },
      ],
      abschlaege: [{ id: 'a', from: '2026-01-01', betrag: 40 }],
    },
  }
  const garten: MeterConf = { ...wasser, id: 'c_g', name: 'Garten', costs: { grund: [], parts: [], abschlaege: [] } }
  const m = model({
    meters: [wasser, garten],
    readings: [
      rd('2026-02-01', { bezug: 0, einsp: 0, c_w: 100, c_g: 10 }),
      rd('2026-03-01', { bezug: 200, einsp: 0, c_w: 114, c_g: 12 }),
    ],
  })
  const b = customBilanz(computeDaily(m), m.meters.find((x) => x.id === 'c_w')!, toDay('2026-02-01'), toDay('2026-03-01'))

  it('rechnet Menge, Preisbestandteile mit Abzug und Grundgebühr', () => {
    expect(b.qty).toBeCloseTo(14)
    expect(b.n).toBe(28)
    expect(b.grund).toBeCloseTo(3.1)
    const fw = b.parts.find((p) => p.name === 'Frischwasser')!
    const aw = b.parts.find((p) => p.name === 'Abwasser')!
    expect(fw.menge).toBeCloseTo(14)
    expect(fw.kosten).toBeCloseTo(28)
    expect(aw.menge).toBeCloseTo(12)
    expect(aw.kosten).toBeCloseTo(36)
    expect(b.kosten).toBeCloseTo(3.1 + 28 + 36)
  })

  it('stellt anteilige Abschläge dagegen', () => {
    expect(b.bezahlt).toBeCloseTo(40)
    expect(b.diff).toBeCloseTo(40 - 67.1)
    expect(b.hatAbschlag).toBe(true)
  })
})

describe('Bonus und Sonderzahlungen unabhängig von den Ablesungen', () => {
  const m = model({
    readings: [rd('2026-01-10', { bezug: 0, einsp: 0 }), rd('2026-11-28', { bezug: 3000, einsp: 5000 })],
    tariffs: [tarif('2026-01-01', 30, 15)],
    feedins: [{ id: 'f', from: '2026-01-01', ct: 8 }],
    sonderzahlungen: [
      { id: 'b1', date: '2026-01-05', betrag: 30, richtung: 'bekommen', bereich: 'strom', notiz: 'vor der ersten Ablesung' },
      { id: 'b2', date: '2026-12-05', betrag: 51, richtung: 'bekommen', bereich: 'strom', notiz: 'nach der letzten Ablesung' },
      { id: 'b3', date: '2025-12-20', betrag: 99, richtung: 'bekommen', bereich: 'strom', notiz: 'Vorjahr' },
    ],
  })
  const daily = computeDaily(m)
  const t = aggregate(daily, daily.start, daily.end)
  const today = toDay('2026-12-13')

  it('ohne Zeitraum-Logik fehlen beide Zahlungen', () => {
    expect(bilanz(t).sonderStrom).toBe(0)
  })

  it('seit 1.1.: zählt die Zahlung vor der ersten und nach der letzten Ablesung, nicht die vom Vorjahr', () => {
    const sz = sonderZeitraum(daily, toDay('2026-01-01'), daily.end, today)
    const s = sonderSumme(m, sz.from, sz.to)
    expect(s.strom).toBe(81)
    const b = bilanz(t, s)
    expect(b.sonderStrom).toBe(81)
    // Stromkosten = Bezugskosten − Bonus − Vergütung
    expect(b.netto).toBeCloseTo(b.kosten - 81 - b.verguetung)
    expect(b.diffStrom).toBeCloseTo(b.bezahlt + 81 - b.kosten)
  })

  it('ein abgeschlossener individueller Zeitraum zählt nur Zahlungen darin', () => {
    const to = toDay('2026-06-01')
    const sz = sonderZeitraum(daily, toDay('2026-01-01'), to, today)
    expect(sonderSumme(m, sz.from, sz.to).strom).toBe(30)
  })
})
