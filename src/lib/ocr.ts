import { createWorker, OEM, PSM, type Worker } from 'tesseract.js'

/**
 * Texterkennung auf dem Gerät (Tesseract, WebAssembly). Alle Dateien liegen unter /ocr/ in der App
 * und werden beim ersten Gebrauch geladen, danach offline aus dem Cache. Kein Bild verlässt das Gerät.
 *
 * Zwei Modelle: „ssd“ für Sieben-Segment-Displays (LCD), „eng“ für gedruckte Ziffern (Rollenzählwerk).
 */

type Lang = 'eng' | 'ssd'
const workers = new Map<Lang, Promise<Worker>>()

function base() {
  return new URL('ocr/', document.baseURI).href
}

function worker(lang: Lang): Promise<Worker> {
  let w = workers.get(lang)
  if (!w) {
    w = (async () => {
      const wk = await createWorker(lang, OEM.LSTM_ONLY, {
        workerPath: `${base()}worker.min.js`,
        corePath: base(),
        langPath: base().replace(/\/$/, ''),
        gzip: false,
        workerBlobURL: false,
      })
      await wk.setParameters({
        tessedit_char_whitelist: '0123456789.,',
        tessedit_pageseg_mode: PSM.SINGLE_LINE,
        user_defined_dpi: '300',
      })
      return wk
    })()
    w.catch(() => workers.delete(lang))
    workers.set(lang, w)
  }
  return w
}

/** Modelle vorab laden, z. B. beim Öffnen der Kamera. */
export function ocrVorladen() {
  void worker('ssd').catch(() => undefined)
  void worker('eng').catch(() => undefined)
}

/** Graustufen, auf Zielhöhe skaliert, mit weißem Rand. */
function grau(src: HTMLCanvasElement, hoehe = 140): { c: HTMLCanvasElement; px: Uint8ClampedArray } {
  const s = hoehe / src.height
  const w = Math.max(1, Math.round(src.width * s))
  const pad = Math.round(hoehe * 0.2)
  const c = document.createElement('canvas')
  c.width = w + 2 * pad
  c.height = hoehe + 2 * pad
  const x = c.getContext('2d', { willReadFrequently: true })!
  x.imageSmoothingQuality = 'high'
  x.drawImage(src, pad, pad, w, hoehe)
  const img = x.getImageData(0, 0, c.width, c.height)
  const d = img.data
  const px = new Uint8ClampedArray(c.width * c.height)
  for (let i = 0, j = 0; i < d.length; i += 4, j++) px[j] = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]
  // Rand weiß bleibt außerhalb der Statistik
  return { c, px }
}

function schreiben(c: HTMLCanvasElement, px: Uint8ClampedArray) {
  const x = c.getContext('2d')!
  const img = x.createImageData(c.width, c.height)
  for (let j = 0, i = 0; j < px.length; j++, i += 4) {
    img.data[i] = img.data[i + 1] = img.data[i + 2] = px[j]
    img.data[i + 3] = 255
  }
  x.putImageData(img, 0, 0)
  return c
}

/** Kontrast strecken (2.–98. Perzentil des Bildinneren). */
function strecken(px: Uint8ClampedArray, w: number, h: number, pad: number) {
  const hist = new Uint32Array(256)
  let n = 0
  for (let y = pad; y < h - pad; y++) for (let x = pad; x < w - pad; x++) (hist[px[y * w + x]]++, n++)
  let lo = 0, hi = 255, acc = 0
  for (let v = 0; v < 256; v++) if ((acc += hist[v]) >= n * 0.02) { lo = v; break }
  acc = 0
  for (let v = 255; v >= 0; v--) if ((acc += hist[v]) >= n * 0.02) { hi = v; break }
  const r = Math.max(1, hi - lo)
  const out = new Uint8ClampedArray(px.length).fill(255)
  for (let y = pad; y < h - pad; y++) for (let x = pad; x < w - pad; x++) out[y * w + x] = ((px[y * w + x] - lo) / r) * 255
  return { out, hist }
}

/** Schwelle nach Otsu, Schrift dunkel auf hell (Polung automatisch). */
function binaer(px: Uint8ClampedArray, w: number, h: number, pad: number, blur: boolean) {
  let src = px
  if (blur) {
    // kleines Kastenfilter schließt die Lücken zwischen den Segmenten
    src = new Uint8ClampedArray(px.length).fill(255)
    const r = 2
    for (let y = pad; y < h - pad; y++)
      for (let x = pad; x < w - pad; x++) {
        let s = 0, n = 0
        for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) (s += px[(y + dy) * w + x + dx], n++)
        src[y * w + x] = s / n
      }
  }
  const hist = new Uint32Array(256)
  let n = 0
  for (let y = pad; y < h - pad; y++) for (let x = pad; x < w - pad; x++) (hist[src[y * w + x]]++, n++)
  let sum = 0
  for (let v = 0; v < 256; v++) sum += v * hist[v]
  let sB = 0, wB = 0, best = 0, t = 127
  for (let v = 0; v < 256; v++) {
    wB += hist[v]
    if (!wB) continue
    const wF = n - wB
    if (!wF) break
    sB += v * hist[v]
    const mB = sB / wB, mF = (sum - sB) / wF
    const between = wB * wF * (mB - mF) ** 2
    if (between > best) (best = between, t = v)
  }
  let dunkel = 0
  for (let y = pad; y < h - pad; y++) for (let x = pad; x < w - pad; x++) if (src[y * w + x] <= t) dunkel++
  const invert = dunkel > n / 2 // Mehrheit dunkel → Hintergrund dunkel → umdrehen
  const out = new Uint8ClampedArray(px.length).fill(255)
  for (let y = pad; y < h - pad; y++)
    for (let x = pad; x < w - pad; x++) {
      const isDark = src[y * w + x] <= t
      out[y * w + x] = isDark !== invert ? 0 : 255
    }
  return out
}

/**
 * Ziffern freistellen: zusammenhängende dunkle Flächen suchen, Rahmen, Trennstriche und Krümel
 * verwerfen, eng um die übrigen zuschneiden und auf einheitliche Ziffernhöhe bringen.
 */
function freistellen(px: Uint8ClampedArray, w: number, h: number): HTMLCanvasElement | undefined {
  const label = new Int32Array(w * h).fill(-1)
  const boxes: { x0: number; y0: number; x1: number; y1: number; n: number; rand: boolean }[] = []
  const stack: number[] = []
  for (let i = 0; i < px.length; i++) {
    if (px[i] !== 0 || label[i] !== -1) continue
    const id = boxes.length
    const b = { x0: w, y0: h, x1: 0, y1: 0, n: 0, rand: false }
    label[i] = id
    stack.push(i)
    while (stack.length) {
      const j = stack.pop()!
      const x = j % w, y = (j - x) / w
      b.n++
      if (x < b.x0) b.x0 = x
      if (x > b.x1) b.x1 = x
      if (y < b.y0) b.y0 = y
      if (y > b.y1) b.y1 = y
      for (const k of [j - 1, j + 1, j - w, j + w]) {
        if (k < 0 || k >= px.length) continue
        if ((k === j - 1 && x === 0) || (k === j + 1 && x === w - 1)) continue
        if (px[k] === 0 && label[k] === -1) (label[k] = id, stack.push(k))
      }
    }
    boxes.push(b)
  }
  const innerH = h * 0.6
  const kand = boxes.filter((b) => {
    const bw = b.x1 - b.x0 + 1, bh = b.y1 - b.y0 + 1
    if (bh < innerH * 0.2 || bh > innerH * 0.98) return false // Krümel oder Rahmen
    if (bw > bh * 1.3) return false // breiter als eine Ziffer
    if (bw < bh * 0.08) return false // Trennstrich
    if (b.n < bw * bh * 0.12) return false // dünne Umrandung
    return true
  })
  if (kand.length < 3) return undefined
  const hs = kand.map((b) => b.y1 - b.y0 + 1).sort((a, b) => a - b)
  const ref = hs[Math.floor(hs.length * 0.75)]
  const keep = kand.filter((b) => b.y1 - b.y0 + 1 >= ref * 0.6)
  const keepIds = new Set(keep.map((b) => boxes.indexOf(b)))
  const x0 = Math.min(...keep.map((b) => b.x0)), x1 = Math.max(...keep.map((b) => b.x1))
  const y0 = Math.min(...keep.map((b) => b.y0)), y1 = Math.max(...keep.map((b) => b.y1))
  const digitH = 80, s = digitH / (y1 - y0 + 1), pad = 24
  const c = document.createElement('canvas')
  c.width = Math.round((x1 - x0 + 1) * s) + 2 * pad
  c.height = digitH + 2 * pad
  const x = c.getContext('2d')!
  const img = x.createImageData(c.width, c.height)
  for (let yy = 0; yy < c.height; yy++)
    for (let xx = 0; xx < c.width; xx++) {
      const sx = Math.floor((xx - pad) / s) + x0, sy = Math.floor((yy - pad) / s) + y0
      const on = sx >= x0 && sx <= x1 && sy >= y0 && sy <= y1 && keepIds.has(label[sy * w + sx])
      const o = (yy * c.width + xx) * 4
      img.data[o] = img.data[o + 1] = img.data[o + 2] = on ? 0 : 255
      img.data[o + 3] = 255
    }
  x.putImageData(img, 0, 0)
  return c
}

/** Aufbereitete Varianten eines Bildausschnitts. */
export function varianten(src: HTMLCanvasElement, hoehe = 140): HTMLCanvasElement[] {
  const { c, px } = grau(src, hoehe)
  const w = c.width, h = c.height, pad = Math.round(hoehe * 0.2)
  const { out: kontrast } = strecken(px, w, h, pad)
  const mk = (p: Uint8ClampedArray) => {
    const k = document.createElement('canvas')
    k.width = w
    k.height = h
    return schreiben(k, p)
  }
  return [mk(binaer(kontrast, w, h, pad, false)), mk(kontrast), mk(binaer(kontrast, w, h, pad, true))]
}

/** Freigestellte Ziffern: scharf (gedruckte Ziffern) und weich (Segmente verschmolzen). */
export function freigestellt(src: HTMLCanvasElement): HTMLCanvasElement[] {
  const hoehe = 160
  const { c, px } = grau(src, hoehe)
  const w = c.width, h = c.height, pad = Math.round(hoehe * 0.2)
  const { out: kontrast } = strecken(px, w, h, pad)
  return [binaer(kontrast, w, h, pad, false), binaer(kontrast, w, h, pad, true)]
    .map((b) => freistellen(b, w, h))
    .filter((x): x is HTMLCanvasElement => !!x)
}

/**
 * Erkennt Text in einem Bildausschnitt mit mehreren Aufbereitungen und beiden Modellen.
 * Gibt alle erkannten Texte zurück; die Auswahl des Zählerstands macht `zaehlerstand()`.
 */
export async function erkennen(src: HTMLCanvasElement, zeile = true): Promise<string[]> {
  const [bin, kontrast, weich] = varianten(src)
  const [ssd, eng] = await Promise.all([worker('ssd'), worker('eng')])
  const psm = zeile ? PSM.SINGLE_LINE : PSM.SPARSE_TEXT
  await Promise.all([ssd.setParameters({ tessedit_pageseg_mode: psm }), eng.setParameters({ tessedit_pageseg_mode: psm })])
  const [bin2, kontrast2] = varianten(src, 90)
  const frei = freigestellt(src)
  const jobs: [Worker, HTMLCanvasElement][] = [
    ...frei.flatMap((c): [Worker, HTMLCanvasElement][] => [[eng, c], [ssd, c]]),
    [ssd, bin],
    [ssd, weich],
    [ssd, kontrast],
    [ssd, bin2],
    [eng, kontrast],
    [eng, bin],
    [eng, weich],
    [eng, kontrast2],
  ]
  const texte: string[] = []
  for (const [w, c] of jobs) {
    try {
      const r = await w.recognize(c)
      texte.push(r.data.text)
    } catch {
      /* eine Variante darf scheitern */
    }
  }
  return texte
}
