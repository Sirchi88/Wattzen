import { CalendarPlus, X } from 'lucide-react'
import { useRef, useState, type ReactNode } from 'react'
import { feedInAt, tariffAt, validAt, type Daily } from '../calc/engine'
import { contractHints, type Bilanz, type ContractHint, type CustomBilanz, type Gesamtrechnung } from '../calc/finance'
import { meterName } from '../calc/meters'
import { makeIcs } from '../calc/ics'
import type { SmartForecast } from '../calc/smart'
import { saveFile, saveSettings } from '../db'
import { fmtDay, fromDay, toDay } from '../lib/dates'
import { energy, eur, kwhU, num } from '../lib/format'
import type { ColorKey, IconKey, Model } from '../types'
import { Days, IconChip, Info, Num } from '../ui/bits'
import { useSwipe } from '../ui/hooks'

/* ───────────── Vertragsende-Hinweis (wegwischbar) ───────────── */

export function contractIcs(h: ContractHint) {
  const day = h.frist ?? h.ende
  return makeIcs([
    {
      uid: `wattzen-${h.key}@wattzen`,
      title: h.frist !== undefined ? `${h.title}: Kündigungsfrist endet` : `${h.title} läuft aus`,
      description: `${h.text}. Vertragsende ${fmtDay(h.ende)}.`,
      day,
      time: '09:00',
      alarmMin: 7 * 24 * 60,
    },
  ])
}

function HintCard({ h, today, dismiss }: { h: ContractHint; today: string; dismiss: () => void }) {
  const [gone, setGone] = useState(false)
  const { dx, drag, handlers } = useSwipe(gone, (v) => {
    if (v) {
      setGone(true)
      dismiss()
    }
  }, 160)
  return (
    <div className="hint-wrap">
      <div className={`card hint${drag ? ' drag' : ''}`} style={{ transform: `translateX(${dx}px)`, opacity: gone ? 0 : 1 }} {...handlers}>
        <div className="hint-main">
          <b>{h.text}</b>
          {h.sub && <span>{h.sub}</span>}
        </div>
        <div className="hint-act">
          <button type="button" className="icon-btn" aria-label="Termin in den Kalender" title="In den Kalender" onClick={() => saveFile(`wattzen-${h.title.toLowerCase().replace(/\W+/g, '-')}-${today}.ics`, contractIcs(h), 'text/calendar')}>
            <CalendarPlus size={18} aria-hidden />
          </button>
          <button type="button" className="icon-btn" aria-label="Hinweis für 7 Tage ausblenden" title="Für 7 Tage ausblenden" onClick={dismiss}>
            <X size={18} aria-hidden />
          </button>
        </div>
      </div>
    </div>
  )
}

export function ContractHints({ model, today }: { model: Model; today: number }) {
  const hints = contractHints(model, today)
  if (!hints.length) return null
  const iso = fromDay(today)
  return (
    <div className="hints" aria-label="Hinweise">
      {hints.map((h) => (
        <HintCard key={h.key} h={h} today={iso} dismiss={() => void saveSettings({ dismissed: { ...model.settings.dismissed, [h.key]: iso } })} />
      ))}
    </div>
  )
}

/* ───────────── Kachel mit Icon ───────────── */

export function Tile({
  icon, color, label, value, digits, unit, sub, badge, extra,
}: {
  icon: IconKey
  color: ColorKey
  label: string
  value?: number
  digits: number
  unit: string
  sub?: ReactNode
  badge?: ReactNode
  extra?: ReactNode
}) {
  return (
    <div className="tile">
      <div className="tile-head">
        <IconChip name={icon} color={color} size={28} />
        <span className="tile-label">{label}</span>
        {badge}
      </div>
      <span className={`tile-value t-${color}`}>
        <Num v={value} digits={digits} />
        {value !== undefined && <em>{unit}</em>}
      </span>
      <span className="tile-sub num">{sub ?? ' '}</span>
      {extra}
    </div>
  )
}

/* ───────────── Geld: Plus oder Minus (positiv = gut für dich) ───────────── */

/** „+84 €“ mit Vorzeichen; positiv = Geld für dich. */
export const money = (v: number, digits?: number) => `${v >= 0 ? '+' : '−'}${num(Math.abs(v), digits ?? (Math.abs(v) < 100 ? 2 : 0))} €`

const range = (lo: number, hi: number) => `${money(Math.min(lo, hi), 0)} bis ${money(Math.max(lo, hi), 0)}`

interface Slide {
  key: string
  /** Kurzname für die Punkte */
  name: string
  v: number
  digits: number
  unit: string
  /** Zahl in Gelb */
  gelb: boolean
  /** zweite Zeile in großer Schrift, z. B. „im Plus“ */
  wort: string
  sub?: ReactNode
}

/**
 * Großer Kopfbereich zum seitlichen Wischen: Bilanz (im Plus / im Minus), tatsächliche Stromkosten,
 * Bezug, Einspeisung und Wärmepumpe – alle im selben Stil.
 */
export function SaldoHero({
  v, eyebrow, sub, b, days, wp, g,
}: {
  v: number
  eyebrow: ReactNode
  sub?: ReactNode
  b: Bilanz
  days: number
  /** Wärmepumpe kWh im Zeitraum, wenn erfasst */
  wp?: number
  /** Gesamtrechnung, wenn PV-Werte da sind */
  g?: Gesamtrechnung
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [cur, setCur] = useState(0)
  const proMonat = days > 0 ? (b.netto / days) * 30.44 : undefined
  const ctNetto = b.bezug > 0 ? (b.netto / b.bezug) * 100 : undefined
  const perDay = (x: number) => (days > 0 ? `${num(x / days, 2)} kWh pro Tag` : '')
  const E = (x: number) => energy(x)
  const slides: Slide[] = [
    {
      key: 'kosten', name: 'Stromkosten', v: b.netto, digits: Math.abs(b.netto) < 100 ? 2 : 0, unit: '€', gelb: true,
      wort: 'Stromkosten',
      sub: (
        <span className="hero-eq">
          <span>
            <b>{eur(b.kosten)} €</b> Bezugskosten
          </span>
          {Math.abs(b.sonderStrom) > 0.005 && (
            <>
              <i aria-hidden>{b.sonderStrom >= 0 ? '−' : '+'}</i>
              <span>
                <b>{eur(Math.abs(b.sonderStrom))} €</b> {b.sonderStrom >= 0 ? 'Bonus' : 'Nachzahlung'}
              </span>
            </>
          )}
          <i aria-hidden>−</i>
          <span>
            <b>{eur(b.verguetung)} €</b> Vergütung
          </span>
          {proMonat !== undefined && (
            <span className="hero-eq-more">
              <b>{eur(proMonat)} €</b> pro Monat{ctNetto !== undefined ? <> · <b>{num(ctNetto, 2)} ct</b> pro kWh</> : null}
            </span>
          )}
        </span>
      ),
    },
    {
      key: 'saldo', name: 'Bilanz', v, digits: Math.abs(v) < 100 ? 2 : 0, unit: '€', gelb: v >= 0,
      wort: v >= 0 ? 'im Plus' : 'im Minus', sub,
    },
    {
      key: 'bezug', name: 'Bezogen', v: E(b.bezug).v, digits: E(b.bezug).digits, unit: E(b.bezug).unit, gelb: true,
      wort: 'bezogen', sub: `${perDay(b.bezug)} · ${eur(b.kosten)} € Bezugskosten`,
    },
    {
      key: 'einsp', name: 'Eingespeist', v: E(b.einsp).v, digits: E(b.einsp).digits, unit: E(b.einsp).unit, gelb: true,
      wort: 'eingespeist', sub: `${perDay(b.einsp)} · ${eur(b.verguetung)} € Vergütung`,
    },
    ...(g
      ? [{
          key: 'gespart', name: 'PV gespart', v: g.gespart, digits: Math.abs(g.gespart) < 100 ? 2 : 0, unit: '€', gelb: true,
          wort: 'PV gespart',
          sub: (
            <span className="hero-eq">
              <span>
                <b>{eur(g.ohnePv)} €</b> ohne PV
              </span>
              <i aria-hidden>−</i>
              <span>
                <b>{eur(g.tatsaechlich)} €</b> mit PV
              </span>
              <span className="hero-eq-more">
                <b>{kwhU(g.produziert)}</b> produziert · <b>{num(g.autarkie * 100, 0)} %</b> Autarkie
              </span>
            </span>
          ),
        } as Slide]
      : []),
    ...(wp !== undefined
      ? [{
          key: 'wp', name: 'Wärmepumpe', v: E(wp).v, digits: E(wp).digits, unit: E(wp).unit, gelb: true,
          wort: 'Wärmepumpe', sub: `${perDay(wp)} · ${b.bezug > 0 ? num((wp / b.bezug) * 100, 0) : '–'} % vom Bezug`,
        }]
      : []),
  ]
  const go = (i: number) => {
    const el = ref.current
    if (el) el.scrollTo({ left: i * el.clientWidth, behavior: 'smooth' })
  }
  return (
    <section className="saldo-hero" aria-roledescription="Karussell" aria-label="Kennzahlen im Zeitraum">
      <span className="eyebrow">{eyebrow}</span>
      <div
        className="hero-slides"
        ref={ref}
        onScroll={(e) => {
          const el = e.currentTarget
          const i = Math.round(el.scrollLeft / Math.max(1, el.clientWidth))
          if (i !== cur) setCur(i)
        }}
      >
        {slides.map((sl, i) => (
          <div className="hero-slide" key={sl.key} aria-roledescription="Ansicht" aria-label={`${i + 1} von ${slides.length}: ${sl.name}`}>
            <h2 className="display">
              <span className={sl.gelb ? 'hl' : ''}>
                <Num v={sl.v} digits={sl.digits} sign={sl.key === 'saldo'} />
                <span className="unit">{sl.unit}</span>
              </span>
              <span className="display-2">{sl.wort}</span>
            </h2>
            {sl.sub && <div className="hero-sub">{sl.sub}</div>}
          </div>
        ))}
      </div>
      <div className="hero-dots" role="tablist" aria-label="Ansicht wählen">
        {slides.map((sl, i) => (
          <button
            key={sl.key}
            type="button"
            role="tab"
            aria-selected={i === cur}
            className={i === cur ? 'on' : ''}
            onClick={() => go(i)}
          >
            <i aria-hidden />
            <span>{sl.name}</span>
          </button>
        ))}
      </div>
    </section>
  )
}

/** Aktuelle Preise und Beträge, die auf der Startseite neben der Bilanz stehen. */
export interface TarifInfo {
  /** Arbeitspreis ct/kWh */
  ap?: number
  /** Grundgebühr €/Monat */
  grundMonat?: number
  /** Abschlag Strom €/Monat */
  abschlag?: number
  /** Einspeisevergütung ct/kWh */
  ct?: number
  /** Abschlag Einspeisung €/Monat */
  abEinsp?: number
}

const monate = (days: number) => num(days / 30.44, 1)

/** Preise und Abschläge, die am Tag `day` gelten (sonst die zuletzt gültigen). */
export function tarifInfo(model: Model, day: number): TarifInfo {
  const last = <T extends { from: string }>(xs: T[]) => [...xs].sort((a, b) => (a.from < b.from ? 1 : -1))[0]
  const t = tariffAt(model.tariffs, day) ?? last(model.tariffs.filter((x) => x.kind === 'haushalt'))
  const a = validAt(model.abschlaege, day) ?? last(model.abschlaege)
  const f = feedInAt(model.feedins, day) ?? last(model.feedins)
  const fa = validAt(model.feedinAbschlaege, day) ?? last(model.feedinAbschlaege)
  return { ap: t?.arbeitspreis, grundMonat: t?.grundgebuehr, abschlag: a?.betrag, ct: f?.ct, abEinsp: fa?.betrag }
}

/** Kleine Kennzeichen „31,40 ct/kWh · 14,50 €/Monat“ wie die Preisschilder der Vorlage. */
function Chips({ items }: { items: (string | false | undefined)[] }) {
  const list = items.filter(Boolean) as string[]
  if (!list.length) return null
  return (
    <ul className="chips">
      {list.map((c) => (
        <li key={c}>{c}</li>
      ))}
    </ul>
  )
}

/** Strom und Einspeisung: wie sich die Kosten zusammensetzen, was schon geflossen ist, Differenz. */
export function BilanzDetails({ b, info, days }: { b: Bilanz; info: TarifInfo; days: number }) {
  const apSchnitt = b.bezug > 0 ? (b.arbeit / b.bezug) * 100 : undefined
  const ctSchnitt = b.einsp > 0 ? (b.verguetung / b.einsp) * 100 : undefined
  return (
    <div className="ledger">
      <section className="card ledger-card">
        <div className="ledger-head">
          <h3 className="label">Strombezug</h3>
          <Chips
            items={[
              info.ap !== undefined && `${num(info.ap, 2)} ct/kWh`,
              info.grundMonat !== undefined && `Grundgebühr ${num(info.grundMonat, 2)} €/Monat`,
              info.abschlag !== undefined && `Abschlag ${num(info.abschlag, 2)} €/Monat`,
            ]}
          />
        </div>
        <dl className="rows">
          <div>
            <dt>Bezogen</dt>
            <dd>{kwhU(b.bezug)}</dd>
          </div>
          <div className="part">
            <dt>
              Arbeitspreis
              {apSchnitt !== undefined && <small>{num(apSchnitt, 2)} ct × {kwhU(b.bezug)}</small>}
            </dt>
            <dd>{eur(b.arbeit)} €</dd>
          </div>
          <div className="part">
            <dt>
              Grundgebühr
              <small>
                {info.grundMonat !== undefined ? `${num(info.grundMonat, 2)} € × ` : ''}
                {monate(days)} Monate
              </small>
            </dt>
            <dd>{eur(b.grund)} €</dd>
          </div>
          <div className="sum">
            <dt>Kosten</dt>
            <dd>{eur(b.kosten)} €</dd>
          </div>
          <div>
            <dt>
              Bezahlt
              <small>
                {info.abschlag !== undefined ? `Abschlag ${num(info.abschlag, 2)} € × ` : 'Abschläge, '}
                {monate(days)} Monate (anteilig)
              </small>
            </dt>
            <dd>{eur(b.bezahlt)} €</dd>
          </div>
          {Math.abs(b.sonderStrom) > 0.005 && (
            <div>
              <dt>Sonderzahlungen</dt>
              <dd>{money(b.sonderStrom)}</dd>
            </div>
          )}
          <div className="total">
            <dt>{b.diffStrom >= 0 ? 'Guthaben' : 'Noch offen'}</dt>
            <dd className={b.diffStrom >= 0 ? 'hl' : ''}>{money(b.diffStrom)}</dd>
          </div>
        </dl>
      </section>
      <section className="card ledger-card">
        <div className="ledger-head">
          <h3 className="label">Einspeisung</h3>
          <Chips
            items={[
              info.ct !== undefined && `${num(info.ct, 2)} ct/kWh`,
              info.abEinsp !== undefined && `Abschlag ${num(info.abEinsp, 2)} €/Monat`,
            ]}
          />
        </div>
        <dl className="rows">
          <div>
            <dt>Eingespeist</dt>
            <dd>{kwhU(b.einsp)}</dd>
          </div>
          <div className="sum">
            <dt>
              Vergütung
              {ctSchnitt !== undefined && <small>{num(ctSchnitt, 2)} ct × {kwhU(b.einsp)}</small>}
            </dt>
            <dd>{eur(b.verguetung)} €</dd>
          </div>
          <div>
            <dt>
              Bekommen
              <small>
                {info.abEinsp !== undefined ? `Abschlag ${num(info.abEinsp, 2)} € × ${monate(days)} Monate (anteilig)` : 'Abschläge, anteilig'}
              </small>
            </dt>
            <dd>{eur(b.bekommen - b.sonderEinsp)} €</dd>
          </div>
          {Math.abs(b.sonderEinsp) > 0.005 && (
            <div>
              <dt>Sonderzahlungen</dt>
              <dd>{money(b.sonderEinsp)}</dd>
            </div>
          )}
          <div className="total">
            <dt>{b.diffEinsp >= 0 ? 'Bekommst du noch' : 'Zu viel bekommen'}</dt>
            <dd className={b.diffEinsp >= 0 ? 'hl' : ''}>{money(b.diffEinsp)}</dd>
          </div>
        </dl>
      </section>
    </div>
  )
}

/** Eigener Zähler auf der Startseite – erscheint automatisch, sobald er angelegt ist. */
export function CustomLedger({ c, days, daily, model }: { c: CustomBilanz; days: number; daily: Daily; model: Model }) {
  const m = c.meter
  const dd = Math.max(1, Math.min(m.decimals, 2))
  const ab = c.meter.costs?.abschlaege.length ? c.meter.costs.abschlaege[c.meter.costs.abschlaege.length - 1] : undefined
  const g = c.meter.costs?.grund.length ? c.meter.costs.grund[c.meter.costs.grund.length - 1] : undefined
  const readings = (daily.series[m.id] ?? []).length
  return (
    <section className="card ledger-card">
      <div className="ledger-head">
        <h3 className="label with-icon">
          <IconChip name={m.icon} color={m.color} size={26} />
          {meterName(m)}
        </h3>
        <Chips
          items={[
            ...(c.meter.costs?.parts ?? []).map((p) => `${p.name} ${num(p.preis, 2)} €/${m.unit}`),
            g && `Grundgebühr ${num(g.eurMonat, 2)} €/Monat`,
            ab && `Abschlag ${num(ab.betrag, 2)} €/Monat`,
          ]}
        />
      </div>
      {c.n === 0 ? (
        <p className="muted">
          {readings === 0
            ? `Noch kein Stand erfasst. Beim nächsten Ablesen erscheint ${meterName(m)} unter „Erfassen“.`
            : 'Ab der zweiten Ablesung steht hier der Verbrauch.'}
        </p>
      ) : (
        <dl className="rows">
          <div>
            <dt>
              Verbrauch
              <small>
                {num(c.qty / c.n, dd)} {m.unit}/Tag
              </small>
            </dt>
            <dd>
              {num(c.qty, dd)} {m.unit}
            </dd>
          </div>
          {c.parts.map((p) => (
            <div className="part" key={p.name + p.preis}>
              <dt>
                {p.name}
                <small>
                  {num(p.preis, 2)} € × {num(p.menge, dd)} {m.unit}
                  {p.minus ? ` (ohne ${meterName(model.meters.find((x) => x.id === p.minus) ?? { id: p.minus, name: p.minus, builtin: false })})` : ''}
                </small>
              </dt>
              <dd>{eur(p.kosten)} €</dd>
            </div>
          ))}
          {c.grund > 0 && (
            <div className="part">
              <dt>
                Grundgebühr
                <small>
                  {g ? `${num(g.eurMonat, 2)} € × ` : ''}
                  {monate(days)} Monate
                </small>
              </dt>
              <dd>{eur(c.grund)} €</dd>
            </div>
          )}
          {c.kosten > 0 && (
            <div className="sum">
              <dt>Kosten</dt>
              <dd>{eur(c.kosten)} €</dd>
            </div>
          )}
          {c.hatAbschlag && (
            <>
              <div>
                <dt>
                  Bezahlt
                  <small>Abschläge, anteilig</small>
                </dt>
                <dd>{eur(c.bezahlt)} €</dd>
              </div>
              <div className="total">
                <dt>{c.diff >= 0 ? 'Guthaben' : 'Noch offen'}</dt>
                <dd className={c.diff >= 0 ? 'hl' : ''}>{money(c.diff)}</dd>
              </div>
            </>
          )}
        </dl>
      )}
    </section>
  )
}

/** Kennzahl im Stil „3,4 s / 0–100 KM/H“. */
export function Stat({ v, digits, unit, label, sub }: { v: number | undefined; digits: number; unit: string; label: string; sub?: ReactNode }) {
  return (
    <div className="stat">
      <span className="stat-v">
        <Num v={v} digits={digits} />
        {v !== undefined && <em>{unit}</em>}
      </span>
      <span className="label">{label}</span>
      {sub && <span className="stat-sub">{sub}</span>}
    </div>
  )
}

/* ───────────── Hochrechnung bis 31.12. ───────────── */

export function ForecastSaldo({ fc, model, compact }: { fc: SmartForecast; model: Model; compact?: boolean }) {
  const hatSonder = (bereich: string) => model.sonderzahlungen.some((z) => z.bereich === bereich)
  // Vorzeichen: positiv = Geld für dich
  const rows: { name: string; v: number; plus: string; minus: string; sub: string }[] = []
  if (model.abschlaege.length || hatSonder('strom'))
    rows.push({
      name: 'Strom', v: -fc.strom.differenz, plus: 'Guthaben', minus: 'Nachzahlung',
      sub: `Kosten ${eur(fc.strom.kosten)} € · bezahlt ${eur(fc.strom.gezahlt + fc.strom.kommend)} €`,
    })
  if (fc.einsp)
    rows.push({
      name: 'Einspeisung', v: fc.einsp.saldo, plus: 'bekommst du noch', minus: 'Rückforderung',
      sub: `Vergütung ${eur(fc.einsp.verg)} € · bekommen ${eur(fc.einsp.erhalten + fc.einsp.kommend)} €`,
    })
  for (const e of fc.eigene)
    if (e.gezahlt + e.kommend > 0)
      rows.push({
        name: e.name, v: -e.differenz, plus: 'Guthaben', minus: 'Nachzahlung',
        sub: `Kosten ${eur(e.kosten)} € · Abschläge ${eur(e.gezahlt + e.kommend)} €`,
      })
  if (!rows.length)
    return <p className="muted">Trag unter Meister → Tarife deine Abschläge ein, dann steht hier, ob du zum Jahresende im Plus oder im Minus landest.</p>
  const v = -fc.gesamt.differenz
  return (
    <div className="saldo">
      <p className="saldo-main">
        voraussichtlich <b className={`saldo-num${v >= 0 ? ' hl' : ''}`}>{money(v, 0)}</b> {v >= 0 ? 'im Plus' : 'im Minus'}
      </p>
      <p className="fineprint">
        Spanne {range(-fc.gesamt.hi, -fc.gesamt.lo)} · Abrechnung bis 31.12.{fc.year}
      </p>
      {!compact && (
        <ul className="saldo-rows">
          {rows.map((r) => (
            <li key={r.name}>
              <div>
                <span>{r.name}</span>
                <small>{r.sub}</small>
              </div>
              <b className={r.v >= 0 ? 'hl' : ''}>
                {money(r.v, 0)}
                <small>{r.v >= 0 ? r.plus : r.minus}</small>
              </b>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

export function ForecastBasis({ fc }: { fc: SmartForecast }) {
  return (
    <Info label="Worauf die Prognose beruht">
      {fc.basis} Spanne ±{Math.round(fc.spanne * 100)} % auf den prognostizierten Teil.
    </Info>
  )
}

/** Tage seit der letzten Ablesung. */
export function LastReading({ model, today }: { model: Model; today: number }) {
  const last = model.readings[model.readings.length - 1]
  if (!last) return null
  const d = toDay(last.date)
  return (
    <span>
      Letzte Ablesung {fmtDay(d)} ·{' '}
      {today - d <= 0 ? <b className="days">heute</b> : <>vor <Days n={today - d} dativ /></>}
    </span>
  )
}
