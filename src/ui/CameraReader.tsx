import { Camera, Flashlight, RotateCcw, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { zaehlerstand, type OcrKandidat, type OcrKontext } from '../calc/ocrPick'
import { stand } from '../lib/format'
import { haptic } from './bits'

type Phase = 'start' | 'live' | 'busy' | 'result' | 'nocam'

/** Rahmen im Livebild: Breite in Anteil der Breite, Seitenverhältnis */
const FRAME_W = 0.86
const FRAME_RATIO = 3.4

/**
 * Zählerstand per Kamera: Zahl in den Rahmen halten, auslösen, die Erkennung auf dem Gerät liest
 * sie ab. Der Wert wird erst mit „Übernehmen“ ins Feld geschrieben; gespeichert wird wie gewohnt.
 */
export function CameraReader({
  name, unit, ctx, onResult, onClose,
}: {
  name: string
  unit: string
  ctx: OcrKontext
  onResult: (v: number) => void
  onClose: () => void
}) {
  const video = useRef<HTMLVideoElement>(null)
  const stream = useRef<MediaStream | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const [phase, setPhase] = useState<Phase>('start')
  const [torch, setTorch] = useState<boolean | undefined>(undefined)
  const [shot, setShot] = useState<string>()
  const [cands, setCands] = useState<OcrKandidat[]>([])
  const [pick, setPick] = useState(0)
  const [msg, setMsg] = useState('')

  useEffect(() => {
    void import('../lib/ocr').then((m) => m.ocrVorladen())
    let off = false
    ;(async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error('keine Kamera')
        const s = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
        })
        if (off) return s.getTracks().forEach((t) => t.stop())
        stream.current = s
        const v = video.current!
        v.srcObject = s
        await v.play().catch(() => undefined)
        const track = s.getVideoTracks()[0]
        const caps = (track.getCapabilities?.() ?? {}) as { torch?: boolean }
        if (caps.torch) setTorch(false)
        setPhase('live')
      } catch {
        if (!off) setPhase('nocam')
      }
    })()
    return () => {
      off = true
      stream.current?.getTracks().forEach((t) => t.stop())
    }
  }, [])

  async function toggleTorch() {
    const track = stream.current?.getVideoTracks()[0]
    if (!track || torch === undefined) return
    try {
      await track.applyConstraints({ advanced: [{ torch: !torch } as MediaTrackConstraintSet] })
      setTorch(!torch)
    } catch {
      setTorch(undefined)
    }
  }

  async function auswerten(c: HTMLCanvasElement, zeile: boolean) {
    setShot(c.toDataURL('image/jpeg', 0.85))
    setPhase('busy')
    setMsg('')
    try {
      const { erkennen } = await import('../lib/ocr')
      const texte = await erkennen(c, zeile)
      const k = zaehlerstand(texte, ctx)
      setCands(k.slice(0, 4))
      setPick(0)
      setMsg(k.length ? '' : 'Keine Zahl erkannt. Rahmen enger um die Ziffern, gerade halten, Spiegelungen vermeiden.')
      haptic(12)
    } catch {
      setCands([])
      setMsg('Die Texterkennung konnte nicht geladen werden. Beim ersten Mal braucht sie Internet.')
    }
    setPhase('result')
  }

  function ausloesen() {
    const v = video.current
    if (!v || !v.videoWidth) return
    const r = v.getBoundingClientRect()
    // object-fit: cover → sichtbarer Ausschnitt des Videos
    const s = Math.max(r.width / v.videoWidth, r.height / v.videoHeight)
    const ox = (r.width - v.videoWidth * s) / 2
    const oy = (r.height - v.videoHeight * s) / 2
    const fw = r.width * FRAME_W
    const fh = fw / FRAME_RATIO
    const fx = (r.width - fw) / 2
    const fy = (r.height - fh) / 2
    const c = document.createElement('canvas')
    c.width = Math.round(fw / s)
    c.height = Math.round(fh / s)
    c.getContext('2d')!.drawImage(v, (fx - ox) / s, (fy - oy) / s, fw / s, fh / s, 0, 0, c.width, c.height)
    v.pause()
    void auswerten(c, true)
  }

  function nochmal() {
    setCands([])
    setShot(undefined)
    if (stream.current) {
      void video.current?.play()
      setPhase('live')
    } else setPhase('nocam')
  }

  async function datei(f: File | undefined) {
    if (!f) return
    const url = URL.createObjectURL(f)
    const img = new Image()
    img.src = url
    await img.decode().catch(() => undefined)
    // mittleres Band des Fotos (Zahl in der Bildmitte), auf handliche Größe
    const bw = img.naturalWidth, bh = img.naturalHeight
    const cw = bw * 0.9, ch = Math.min(bh * 0.4, cw / 2)
    const c = document.createElement('canvas')
    const sc = Math.min(1, 1600 / cw)
    c.width = Math.round(cw * sc)
    c.height = Math.round(ch * sc)
    c.getContext('2d')!.drawImage(img, (bw - cw) / 2, (bh - ch) / 2, cw, ch, 0, 0, c.width, c.height)
    URL.revokeObjectURL(url)
    void auswerten(c, false)
  }

  const best = cands[pick]
  const delta = best && ctx.prev !== undefined ? best.value - ctx.prev : undefined

  return createPortal(
    <div className="cam" role="dialog" aria-modal="true" aria-label={`${name} per Kamera ablesen`}>
      <div className="cam-top">
        <button type="button" className="cam-icon" onClick={onClose} aria-label="Schließen">
          <X size={20} />
        </button>
        <span className="cam-title">{name}</span>
        {torch !== undefined && phase === 'live' ? (
          <button type="button" className={`cam-icon${torch ? ' on' : ''}`} onClick={() => void toggleTorch()} aria-label="Licht" aria-pressed={torch}>
            <Flashlight size={18} />
          </button>
        ) : (
          <span className="cam-icon ghost" />
        )}
      </div>

      <div className="cam-stage">
        <video ref={video} playsInline muted autoPlay className={phase === 'live' || phase === 'start' ? '' : 'dim'} />
        {(phase === 'live' || phase === 'start') && (
          <div className="cam-frame" style={{ width: `${FRAME_W * 100}%`, aspectRatio: String(FRAME_RATIO) }}>
            <i />
            <i />
            <i />
            <i />
          </div>
        )}
        {phase === 'start' && <p className="cam-hint">Kamera wird gestartet …</p>}
        {phase === 'live' && <p className="cam-hint">Nur die Ziffern des Zählerstands in den Rahmen</p>}
        {phase === 'nocam' && (
          <div className="cam-nocam">
            <p>Die Live-Kamera ist hier nicht verfügbar. Mach ein Foto, die Zahl möglichst groß in der Bildmitte.</p>
          </div>
        )}
        {(phase === 'busy' || phase === 'result') && shot && (
          <div className="cam-result">
            <img src={shot} alt="Ausschnitt" />
            {phase === 'busy' ? (
              <p className="cam-busy">
                <span className="spin" aria-hidden /> Erkenne Zahl …
              </p>
            ) : best ? (
              <>
                <span className="label">Erkannt</span>
                <output className="cam-value">
                  {stand(best.value)} <em>{unit}</em>
                </output>
                <p className={`cam-check${best.plausibel ? '' : ' warn'}`}>
                  {ctx.prev === undefined
                    ? 'Noch keine frühere Ablesung zum Vergleich.'
                    : best.plausibel
                      ? `Passt: +${stand(Math.round(delta! * 100) / 100)} ${unit} seit der letzten Ablesung.`
                      : delta! < 0
                        ? 'Kleiner als der letzte Stand – bitte prüfen.'
                        : 'Deutlich mehr als üblich – bitte prüfen.'}
                </p>
                {cands.length > 1 && (
                  <div className="cam-alts" role="radiogroup" aria-label="Andere Deutungen">
                    {cands.map((c, i) => (
                      <button key={c.value} type="button" role="radio" aria-checked={i === pick} className={i === pick ? 'on' : ''} onClick={() => setPick(i)}>
                        {stand(c.value)}
                      </button>
                    ))}
                  </div>
                )}
              </>
            ) : (
              <p className="cam-check warn">{msg}</p>
            )}
          </div>
        )}
      </div>

      <div className="cam-bottom">
        {phase === 'live' && (
          <button type="button" className="cam-shutter" onClick={ausloesen} aria-label="Auslösen und erkennen">
            <Camera size={26} />
          </button>
        )}
        {phase === 'nocam' && (
          <button type="button" className="btn primary big" onClick={() => fileRef.current?.click()}>
            <Camera size={18} aria-hidden /> Foto aufnehmen
          </button>
        )}
        {phase === 'result' && (
          <div className="cam-actions">
            <button type="button" className="btn ghost" onClick={nochmal}>
              <RotateCcw size={16} aria-hidden /> Nochmal
            </button>
            {best && (
              <button
                type="button"
                className="btn primary big"
                onClick={() => {
                  haptic(10)
                  onResult(best.value)
                }}
              >
                Übernehmen
              </button>
            )}
          </div>
        )}
        <input ref={fileRef} type="file" accept="image/*" capture="environment" hidden onChange={(e) => void datei(e.target.files?.[0])} />
      </div>
    </div>,
    document.body,
  )
}
