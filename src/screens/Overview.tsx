import { ArrowRight } from 'lucide-react'
import { useMemo, useState } from 'react'
import { aggregate, aggregateCustom, kpis, type Daily } from '../calc/engine'
import { bilanz } from '../calc/finance'
import { customMeters, meterName } from '../calc/meters'
import { addMonths, dayOf, fmtDay, parts } from '../lib/dates'
import { energy, num } from '../lib/format'
import type { Model, View } from '../types'
import { Days, Seg } from '../ui/bits'
import type { WeatherState } from '../weather'
import { useAnalysis } from './analysis'
import { BilanzDetails, ContractHints, ForecastBasis, ForecastSaldo, LastReading, SaldoHero, Stat } from './cards'

export type OvRange = 'last' | 'halb' | 'jahr'

export function Overview({
  model, daily, weather, go, initialRange = 'jahr',
}: {
  model: Model
  daily: Daily
  weather?: WeatherState
  go: (v: View) => void
  initialRange?: OvRange
}) {
  const an = useAnalysis(model, daily, weather)
  const today = an.today
  const [rng, setRng] = useState<OvRange>(initialRange)

  const range = useMemo(() => {
    if (!daily.days.length) return { from: 0, to: 0 }
    const end = daily.end
    const pts = daily.series.bezug.filter((p) => p.day <= end)
    let from = dayOf(parts(end - 1).y, 0, 1)
    if (rng === 'last') from = pts.length > 1 ? pts[pts.length - 2].day : daily.start
    if (rng === 'halb') from = addMonths(end, -6)
    return { from: Math.max(from, daily.start), to: end }
  }, [daily, rng])
  const t = useMemo(() => aggregate(daily, range.from, range.to), [daily, range])
  const k = kpis(t)
  const b = bilanz(t)

  if (!daily.days.length) {
    return (
      <section className="screen narrow empty">
        <ContractHints model={model} today={today} />
        <span className="label">{model.readings.length ? 'Erste Ablesung gespeichert' : 'Willkommen'}</span>
        <h2 className="display">
          {model.readings.length ? (
            <>
              Noch <span className="hl">eine</span> Ablesung.
            </>
          ) : (
            <>
              Leg <span className="hl">los.</span>
            </>
          )}
        </h2>
        <p>
          WATTZEN rechnet mit den Unterschieden zwischen zwei Zählerständen. {model.readings.length ? <LastReading model={model} today={today} /> : null}
        </p>
        <button type="button" className="btn primary" onClick={() => go('entry')}>
          Ablesung erfassen <ArrowRight size={14} aria-hidden />
        </button>
      </section>
    )
  }

  const E = (v: number) => energy(v)
  const perDay = (v: number, n = t.days) => (n ? `${num(v / n, 2)} kWh/Tag` : undefined)
  const haus = t.nWp ? Math.max(0, t.bezug - t.wp) : undefined
  const customs = customMeters(model).filter((c) => c.active)
  const label = rng === 'last' ? 'Seit letzter Ablesung' : rng === 'halb' ? 'Letzte 6 Monate' : `Seit 1.1.${parts(range.to - 1).y}`

  return (
    <section className="screen overview">
      <ContractHints model={model} today={today} />

      <Seg<OvRange>
        label="Zeitraum"
        value={rng}
        onChange={setRng}
        options={[
          { value: 'last', label: 'Letzte Ablesung' },
          { value: 'halb', label: 'Halbjahr' },
          { value: 'jahr', label: 'Seit 1.1.' },
        ]}
      />

      <SaldoHero
        v={b.saldo}
        eyebrow={
          <>
            {label} · {fmtDay(range.from)} – {fmtDay(range.to)} · <Days n={t.days} />
          </>
        }
        sub="Bezahlte und bekommene Abschläge gegen deine tatsächlichen Kosten und deine Vergütung."
      />

      <div className="stats">
        <Stat v={E(t.bezug).v} digits={E(t.bezug).digits} unit={E(t.bezug).unit} label="Bezogen" sub={perDay(t.bezug)} />
        <Stat v={E(t.ze).v} digits={E(t.ze).digits} unit={E(t.ze).unit} label="Eingespeist" sub={perDay(t.ze)} />
        {t.nWp > 0 && <Stat v={E(t.wp).v} digits={E(t.wp).digits} unit={E(t.wp).unit} label="Wärmepumpe" sub={perDay(t.wp, t.nWp)} />}
        {haus !== undefined && <Stat v={E(haus).v} digits={E(haus).digits} unit={E(haus).unit} label="Haus ohne WP" sub={perDay(haus)} />}
      </div>

      <BilanzDetails b={b} />

      {customs.map((c) => {
        const ct = aggregateCustom(daily, c.id, range.from, range.to)
        if (!ct.n) return null
        return (
          <div className="card row-card" key={c.id}>
            <span className="label">{meterName(c)}</span>
            <b>
              {num(ct.qty, Math.min(c.decimals, 2))} {c.unit}
            </b>
            {ct.kosten > 0 && <span className="muted">{num(ct.kosten, 2)} €</span>}
          </div>
        )
      })}

      {an.fc && (
        <div className="card">
          <div className="card-head">
            <h2 className="label">Hochrechnung bis 31.12.{an.fc.year}</h2>
            <ForecastBasis fc={an.fc} />
          </div>
          <ForecastSaldo fc={an.fc} model={model} />
        </div>
      )}

      {k.ev !== undefined && (
        <div className="card row-card">
          <span className="label">PV ins Haus statt ins Netz</span>
          <b className="hl">{num(k.ev, 0)} kWh</b>
          <span className="muted">{k.evQuote !== undefined ? `${num(k.evQuote * 100, 0)} % Eigenverbrauch` : ''}</span>
        </div>
      )}

      <p className="lead">
        <LastReading model={model} today={today} />
      </p>
      <div className="btn-row">
        <button type="button" className="btn primary" onClick={() => go('entry')}>
          Ablesung erfassen <ArrowRight size={14} aria-hidden />
        </button>
        <button type="button" className="btn" onClick={() => go('dash')}>
          Auswertung <ArrowRight size={14} aria-hidden />
        </button>
      </div>
    </section>
  )
}
