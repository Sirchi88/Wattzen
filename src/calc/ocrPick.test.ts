import { describe, expect, it } from 'vitest'
import { deutungen, zaehlerstand, ziffernfolgen } from './ocrPick'

describe('ziffernfolgen', () => {
  it('entfernt OBIS-Kennzahlen und schließt Lücken zwischen Ziffern', () => {
    expect(ziffernfolgen('1.8.0 0012 345,67 kWh')).toEqual(['0012345,67'])
    expect(ziffernfolgen('1-0:2.8.0*255 26165.3')).toEqual(['26165.3'])
  })
  it('bildet Verwechslungen auf Ziffern ab', () => {
    expect(ziffernfolgen('OO1Z3S')).toEqual(['001235'])
  })
  it('ignoriert kurze Schnipsel', () => {
    expect(ziffernfolgen('kWh 12 x')).toEqual([])
  })
})

describe('deutungen', () => {
  it('mit Komma zuerst als Dezimalzahl', () => {
    const d = deutungen('12345,6', 2)
    expect(d[0]).toEqual({ value: 12345.6, prior: 3 })
  })
  it('ohne Komma mit 0 bis 2 Nachkommastellen', () => {
    expect(deutungen('1234567', 2).slice(0, 3).map((x) => x.value)).toEqual([1234567, 123456.7, 12345.67])
  })
})

describe('zaehlerstand', () => {
  const ctx = { prev: 12300, expected: 12340, maxDecimals: 2 }
  it('nimmt den Wert, der zum erwarteten Stand passt', () => {
    const k = zaehlerstand(['1.8.0 0012345.67 kWh'], ctx)
    expect(k[0].value).toBe(12345.67)
    expect(k[0].plausibel).toBe(true)
  })
  it('setzt ein verlorenes Komma richtig', () => {
    expect(zaehlerstand(['001234567'], ctx)[0].value).toBe(12345.67)
  })
  it('lässt Seriennummern links liegen', () => {
    expect(zaehlerstand(['Nr 4711081509\n0012345,6'], ctx)[0].value).toBe(12345.6)
  })
  it('überzählige Ziffern vorn (mitgelesene Beschriftung) fallen weg', () => {
    expect(zaehlerstand(['1 11 139 3 3.42'], { prev: 13900, expected: 13930, maxDecimals: 2 })[0].value).toBe(13933.42)
  })
  it('kleiner als der letzte Stand ist nicht plausibel', () => {
    const k = zaehlerstand(['12111'], { prev: 12300, maxDecimals: 0 })
    expect(k[0].plausibel).toBe(false)
  })
  it('mehrere Erkennungen mit gleichem Wert gewinnen', () => {
    const k = zaehlerstand(['12350', '12350', '12330'], { prev: 12300, expected: 12340, maxDecimals: 0 })
    expect(k[0].value).toBe(12350)
    expect(k[0].treffer).toBe(2)
  })
  it('ohne letzte Ablesung zählt das erkannte Komma', () => {
    const k = zaehlerstand(['7600,25'], { maxDecimals: 2 })
    expect(k[0].value).toBe(7600.25)
  })
})
