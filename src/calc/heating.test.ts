import { describe, expect, it } from 'vitest'
import { daysInMonth } from '../lib/dates'
import { DEFAULT_HEIZ } from '../types'
import { computeDaily } from './engine'
import { DAEMMUNG, heizvergleich, KWH_PRO_LITER_OEL, WARMWASSER_PRO_PERSON } from './heating'
import { GERMANY } from './smart'
import { model, rd, tarif } from './testutil'

// Ein Jahr 2026 mit 3.000 kWh WP-Strom, gleichmäßig verteilt
const m = model({
  readings: [rd('2026-01-01', { bezug: 0, einsp: 0, wp: 0 }), rd('2027-01-01', { bezug: 6000, einsp: 6000, wp: 3000 })],
  tariffs: [tarif('2025-01-01', 22.5, 15)],
  feedins: [{ id: 'f', from: '2025-01-01', ct: 8.11 }],
  s: { house: { flaeche: 145, personen: 3 } },
})
const daily = computeDaily(m)
const v = heizvergleich(daily, m, daily.start, daily.end, new Map(), GERMANY)!
const proTag = 3000 / 365

describe('Heizungsvergleich: Wärmepumpe', () => {
  it('teilt den WP-Strom nach Jahreszeit in Netz und PV', () => {
    const pvErwartet = DEFAULT_HEIZ.pvAnteil.reduce((s, a, m2) => s + a * daysInMonth(2026, m2) * proTag, 0)
    expect(v.wp).toBeCloseTo(3000)
    expect(v.pv).toBeCloseTo(pvErwartet)
    expect(v.netz).toBeCloseTo(3000 - pvErwartet)
    // übers Jahr ungefähr ein Drittel PV
    expect(v.pv / v.wp).toBeGreaterThan(0.25)
    expect(v.pv / v.wp).toBeLessThan(0.4)
    expect(v.pvGemessen).toBe(0)
  })

  it('Netzstrom kostet den Arbeitspreis, PV-Strom die entgangene Vergütung', () => {
    expect(v.wpKosten.netz).toBeCloseTo(v.netz * 0.225)
    expect(v.wpKosten.pv).toBeCloseTo(v.pv * 0.0811)
    expect(v.wpKosten.wartung).toBeCloseTo(DEFAULT_HEIZ.wartung.wp)
    expect(v.wpKosten.gesamt).toBeCloseTo(v.wpKosten.netz + v.wpKosten.pv + v.wpKosten.wartung)
  })

  it('Wärme = WP-Strom × Jahresarbeitszahl', () => {
    expect(v.waerme).toBeCloseTo(3000 * DEFAULT_HEIZ.jaz)
  })
})

describe('Heizungsvergleich: Alternativen', () => {
  const q = 3000 * DEFAULT_HEIZ.jaz
  const alt = (k: string) => v.alternativen.find((a) => a.key === k)!

  it('Gas: Wärme ÷ Nutzungsgrad × Gaspreis + Grundpreis + Wartung', () => {
    const g = alt('gas')
    expect(g.endenergie).toBeCloseTo(q / 0.92)
    expect(g.kosten).toBeCloseTo((q / 0.92) * 0.115 + 180 + 190)
  })

  it('Öl alt braucht mehr Heizöl als Öl neu', () => {
    expect(alt('oelAlt').menge.v).toBeCloseTo(q / 0.78 / KWH_PRO_LITER_OEL)
    expect(alt('oelAlt').kosten).toBeGreaterThan(alt('oelNeu').kosten)
    expect(alt('oelAlt').menge.einheit).toBe('l Heizöl')
  })

  it('sortiert nach Kosten und rechnet den Unterschied zur WP', () => {
    const k = v.alternativen.map((a) => a.kosten)
    expect([...k].sort((x, y) => x - y)).toEqual(k)
    for (const a of v.alternativen) expect(a.mehr).toBeCloseTo(a.kosten - v.wpKosten.gesamt)
    expect(v.alternativen).toHaveLength(5)
  })

  it('CO₂: Öl deutlich über der Wärmepumpe', () => {
    expect(alt('oelAlt').co2).toBeGreaterThan(v.wpCo2 * 2)
  })

  it('Gegenprobe aus Wohnfläche und Dämmung', () => {
    const g = v.gebaeude!
    expect(g.warmwasser).toBeCloseTo(3 * WARMWASSER_PRO_PERSON)
    // ganzes Jahr: Heizwärme ≈ Fläche × spezifischer Bedarf
    expect(g.heizung).toBeCloseTo(145 * DAEMMUNG.gut.kwhM2, -2)
  })

  it('mit eigenem WP-Tarif bekommt die WP keinen PV-Strom', () => {
    const m2 = model({ ...m, tariffs: [...m.tariffs, tarif('2025-01-01', 20, 8, { kind: 'wp' })], s: { ...m.settings, wpTarifAktiv: true } })
    const v2 = heizvergleich(computeDaily(m2), m2, daily.start, daily.end)!
    expect(v2.pv).toBe(0)
    expect(v2.wpKosten.netz).toBeCloseTo(3000 * 0.2)
    expect(v2.wpKosten.grund).toBeCloseTo(8 * 12)
  })
})
