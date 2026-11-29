import { describe, expect, it } from 'vitest'
import { toDay } from '../lib/dates'
import { aggregate, computeDaily } from './engine'
import { bilanz } from './finance'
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
    expect(b.netto).toBeCloseTo(b.kosten - b.verguetung)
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
