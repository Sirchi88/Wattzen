/**
 * Auswahl des Zählerstands aus erkanntem Text (Texterkennung auf dem Gerät).
 * Die Erkennung liefert mehrere Texte (verschiedene Bildaufbereitungen und Modelle);
 * hier werden daraus Zahlen gezogen und gegen die letzte Ablesung geprüft.
 */

export interface OcrKontext {
  /** letzter Stand dieses Zählers */
  prev?: number
  /** erwarteter Stand heute (letzter Stand + Tagesmittel × Tage) */
  expected?: number
  /** Nachkommastellen, die der Zähler höchstens zeigt */
  maxDecimals: number
}

export interface OcrKandidat {
  value: number
  score: number
  /** passt zum letzten Stand und zum bisherigen Verbrauch */
  plausibel: boolean
  /** in wie vielen Erkennungen kam der Wert vor */
  treffer: number
}

/** Häufige Verwechslungen der Erkennung auf Ziffern abbilden. */
const MAP: Record<string, string> = { O: '0', o: '0', D: '0', Q: '0', l: '1', I: '1', '|': '1', i: '1', Z: '2', z: '2', S: '5', s: '5', B: '8', G: '6', b: '6', g: '9', q: '9', T: '7' }

/** Ziffernfolgen (mit höchstens einem Trennzeichen) aus einem erkannten Text, ohne OBIS-Kennzahlen. */
export function ziffernfolgen(text: string): string[] {
  const out: string[] = []
  for (let line of text.split(/\n+/)) {
    line = line.replace(/[OoDQlI|iZzSsBGbgqT]/g, (c) => MAP[c] ?? c)
    // OBIS-Kennzahlen wie 1-0:1.8.0 oder 2.8.0 entfernen
    line = line.replace(/(\d+-\d+:)?\b\d{1,2}\.\d{1,2}\.\d{1,2}(\*\d+)?\b/g, ' ')
    // Leerzeichen zwischen Ziffern schließen (Display-Ziffern werden oft einzeln erkannt)
    line = line.replace(/(\d) (?=\d)/g, '$1')
    for (const m of line.matchAll(/\d+(?:[.,]\d+)?/g)) if (m[0].replace(/\D/g, '').length >= 3) out.push(m[0])
  }
  return out
}

/** Mögliche Werte einer Ziffernfolge: mit erkanntem Komma oder mit 0…maxDecimals Nachkommastellen. */
export function deutungen(s: string, maxDecimals: number): { value: number; prior: number }[] {
  const res = deutungenGanz(s, maxDecimals)
  // vorn überzählige Ziffern (mitgelesene Beschriftung, Rahmenkante) weglassen
  const [a, b] = s.split(/[.,]/)
  for (let j = 1; j <= a.length - 3; j++) {
    const rest = a.slice(j) + (b !== undefined ? s[a.length] + b : '')
    for (const d of deutungenGanz(rest, maxDecimals)) res.push({ value: d.value, prior: d.prior - 2 - j * 0.5 })
  }
  return res
}

function deutungenGanz(s: string, maxDecimals: number): { value: number; prior: number }[] {
  const digits = s.replace(/\D/g, '')
  const res: { value: number; prior: number }[] = []
  const sep = s.match(/[.,]/)
  if (sep) {
    const [a, b] = s.split(/[.,]/)
    if (b.length <= Math.max(maxDecimals, 1)) res.push({ value: Number(`${a}.${b}`), prior: 3 })
  }
  for (let k = 0; k <= maxDecimals; k++) {
    if (k >= digits.length) break
    const value = Number(digits) / 10 ** k
    res.push({ value: Math.round(value * 10 ** k) / 10 ** k, prior: sep ? 0 : k === 0 ? 1 : 0.5 })
  }
  return res
}

/**
 * Bewertet alle Deutungen aller Texte und gibt die Kandidaten sortiert zurück (bester zuerst).
 * Mit letzter Ablesung zählt vor allem die Nähe zum erwarteten Stand; ohne zählen erkanntes Komma
 * und die Länge der Ziffernfolge.
 */
export function zaehlerstand(texte: string[], ctx: OcrKontext): OcrKandidat[] {
  const map = new Map<number, OcrKandidat>()
  texte.forEach((text) => {
    const seen = new Set<number>()
    for (const s of ziffernfolgen(text)) {
      const len = s.replace(/\D/g, '').length
      for (const d of deutungen(s, ctx.maxDecimals)) {
        const { score, plausibel } = bewerten(d.value, ctx)
        const total = score + d.prior + Math.min(len, 9) * 0.3
        const old = map.get(d.value)
        if (!old) map.set(d.value, { value: d.value, score: total, plausibel, treffer: 1 })
        else {
          if (!seen.has(d.value)) old.treffer++
          old.score = Math.max(old.score, total)
        }
        seen.add(d.value)
      }
    }
  })
  return [...map.values()]
    .map((k) => ({ ...k, score: k.score + (k.treffer - 1) * 4 }))
    .sort((a, b) => b.score - a.score)
}

function bewerten(v: number, ctx: OcrKontext): { score: number; plausibel: boolean } {
  if (ctx.prev === undefined) return { score: 0, plausibel: true }
  const prev = ctx.prev
  if (v < prev - 1e-9) return { score: -60, plausibel: false }
  const zuwachs = ctx.expected !== undefined ? Math.max(0, ctx.expected - prev) : undefined
  // erlaubter Spielraum: das Fünffache des erwarteten Zuwachses, mindestens 30 Einheiten
  const span = zuwachs !== undefined ? Math.max(30, zuwachs * 5) : Math.max(2000, prev * 0.25)
  const target = ctx.expected ?? prev
  const dist = Math.abs(v - target)
  if (v - prev > span) return { score: -40 - Math.min(20, (v - prev) / span), plausibel: false }
  return { score: 60 - (dist / span) * 40, plausibel: true }
}
