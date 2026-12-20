import { describe, expect, it } from 'vitest'
import { toDay } from '../lib/dates'
import { DEFAULT_SG } from '../types'
import { computeDaily } from './engine'
import { sgReady } from './sgready'
import { model, rd, tarif } from './testutil'

// Januar: wenig Einspeisung, viel WP. Juni: viel Einspeisung, wenig WP.
const m = model({
  readings: [
    rd('2026-01-01', { bezug: 0, einsp: 0, wp: 0 }),
    rd('2026-02-01', { bezug: 900, einsp: 20, wp: 600 }),
    rd('2026-06-01', { bezug: 2000, einsp: 2000, wp: 1200 }),
    rd('2026-07-01', { bezug: 2200, einsp: 2900, wp: 1350 }),
  ],
  tariffs: [tarif('2025-01-01', 30, 15)],
  feedins: [{ id: 'f', from: '2025-01-01', ct: 8 }],
  s: { house: { personen: 3 } },
})
const r = sgReady(computeDaily(m), m)!
const monat = (iso: string) => r.monate.find((x) => x.start === toDay(iso))!

describe('SG-Ready-Rechner', () => {
  it('Juni: begrenzt durch den WP-Netzstrom', () => {
    const j = monat('2026-06-01')
    const ww = ((3 * 700) / 365) * 30 / DEFAULT_SG.jazWW
    const verschiebbar = ww * 0.7 + (150 - ww) * 0.3
    // PV-Anteil Juni geschätzt 60 % → 40 % von 150 kWh aus dem Netz
    expect(j.wpNetz).toBeCloseTo(60)
    expect(verschiebbar).toBeGreaterThan(60)
    expect(j.verschoben).toBeCloseTo(60)
    expect(j.mehr).toBeCloseTo(9)
    expect(j.ersparnis).toBeCloseTo(60 * 0.3 - 69 * 0.08)
  })

  it('Januar: begrenzt durch den nutzbaren PV-Überschuss', () => {
    const j = monat('2026-01-01')
    expect(j.verschoben).toBeCloseTo((20 * 0.6) / 1.15)
  })

  it('Summen, Wert pro kWh und Hochrechnung aufs Jahr', () => {
    expect(r.verschoben).toBeCloseTo(r.monate.reduce((s, x) => s + x.verschoben, 0))
    expect(r.ctProKwh).toBeCloseTo(22)
    expect(r.hochgerechnet).toBe(true)
    expect(r.ersparnisJahr).toBeCloseTo((r.ersparnis / 181) * 365)
    expect(r.amortJahre).toBeCloseTo(DEFAULT_SG.kosten / r.ersparnisJahr)
  })

  it('ohne WP-Daten kein Ergebnis', () => {
    const m2 = model({ readings: [rd('2026-01-01', { bezug: 0, einsp: 0 }), rd('2026-03-01', { bezug: 500, einsp: 100 })] })
    expect(sgReady(computeDaily(m2), m2)).toBeUndefined()
  })
})
