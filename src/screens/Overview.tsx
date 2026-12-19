import { ArrowRight, CalendarDays } from 'lucide-react'
import { useMemo, useState } from 'react'
import { aggregate, kpis, type Daily } from '../calc/engine'
import { bilanz, customBilanz, gesamtrechnung, sonderSumme, sonderZeitraum } from '../calc/finance'
import { customMeters, meterName } from '../calc/meters'
import { addMonths, dayOf, fmtDay, parts } from '../lib/dates'
import { energy, num } from '../lib/format'
import type { Model, View } from '../types'
import { Days, Seg } from '../ui/bits'
import { Calendar, pickRange } from '../ui/Calendar'
import type { WeatherState } from '../weather'
import { AmortCard } from './AmortCard'
import { useAnalysis } from './analysis'
import { GesamtCard } from './GesamtCard'
import { BilanzDetails, CustomLedger, tarifInfo, ContractHints, ForecastBasis, ForecastSaldo, LastReading, SaldoHero, Stat } from './cards'

export type OvRange = 'last' | 'halb' | 'jahr' | 'custom'

export function Overview({
  model, daily, weather, go, initialRange = 'jahr', openSettings,
}: {
  model: Model
  daily: Daily
  weather?: WeatherState
  go: (v: View) => void
  openSettings: (page: string) => void
  initialRange?: OvRange
}) {
  const an = useAnalysis(model, daily, weather)
  const today = an.today
  const [rng, setRng] = useState<OvRange>(initialRange)
  const [custom, setCustom] = useState<{ from?: number; to?: number }>({})
  const [calOpen, setCalOpen] = useState(false)

  const range = useMemo(() => {
    if (!daily.days.length) return { from: 0, to: 0, nominal: 0 }
    const end = daily.end
    const pts = daily.series.bezug.filter((p) => p.day <= end)
    let from = dayOf(parts(end - 1).y, 0, 1)
    let to = end
    if (rng === 'last') from = pts.length > 1 ? pts[pts.length - 2].day : daily.start
    if (rng === 'halb') from = addMonths(end, -6)
    if (rng === 'custom' && custom.from !== undefined && custom.to !== undefined) {
      from = custom.from
      to = Math.min(custom.to, end)
    }
    return { from: Math.max(from, daily.start), to: Math.max(Math.max(from, daily.start), to), nominal: from }
  }, [daily, rng, custom])
  const t = useMemo(() => aggregate(daily, range.from, range.to), [daily, range])
  const k = kpis(t)
  const sz = sonderZeitraum(daily, range.nominal, range.to, today)
  const b = bilanz(t, sonderSumme(model, sz.from, sz.to))
  const customs = customMeters(model).filter((c) => c.active)
  const cb = useMemo(
    () => customs.map((c) => customBilanz(daily, c, range.from, range.to)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [daily, range, model.meters],
  )
  const custDiff = cb.filter((c) => c.hatAbschlag && c.n > 0)
  const saldo = b.saldo + custDiff.reduce((s, c) => s + c.diff, 0)
  // Gesamtjahresbilanz: immer vom 1.1. bis zur letzten Ablesung, unabhängig vom gewählten Zeitraum
  const gJahr = useMemo(() => {
    if (!daily.days.length) return undefined
    const y0 = dayOf(parts(daily.end - 1).y, 0, 1)
    const tj = aggregate(daily, y0, daily.end)
    const sz = sonderZeitraum(daily, y0, daily.end, today)
    return gesamtrechnung(tj, bilanz(tj, sonderSumme(model, sz.from, sz.to)))
  }, [daily, model, today])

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
  const label =
    rng === 'last' ? 'Seit letzter Ablesung' : rng === 'halb' ? 'Letzte 6 Monate' : rng === 'custom' ? 'Individuell' : `Seit 1.1.${parts(range.to - 1).y}`
  const waiting = rng === 'custom' && (custom.from === undefined || custom.to === undefined)
  const on = (id: string) => model.meters.find((x) => x.id === id)?.active

  return (
    <section className="screen overview">
      <ContractHints model={model} today={today} />

      <Seg<OvRange>
        label="Zeitraum"
        value={rng}
        onChange={(v) => {
          setRng(v)
          if (v === 'custom') setCalOpen(true)
        }}
        options={[
          { value: 'last', label: 'Letzte Ablesung' },
          { value: 'halb', label: 'Halbjahr' },
          { value: 'jahr', label: 'Seit 1.1.' },
          { value: 'custom', label: 'Individuell' },
        ]}
      />

      {rng === 'custom' && (calOpen || waiting) && (
        <Calendar
          daily={daily}
          from={custom.from}
          to={custom.to}
          onPick={(day) => {
            const next = pickRange(custom, day)
            setCustom(next)
            if (next.from !== undefined && next.to !== undefined) setCalOpen(false)
          }}
        />
      )}
      {rng === 'custom' && !calOpen && !waiting && (
        <button type="button" className="btn" onClick={() => setCalOpen(true)}>
          <CalendarDays size={14} aria-hidden /> Zeitraum ändern
        </button>
      )}

      {waiting ? (
        <p className="lead">Tippe im Kalender auf den ersten und dann auf den letzten Tag. Hervorgehobene Tage haben eine Ablesung.</p>
      ) : (
      <>
      <SaldoHero
        v={saldo}
        eyebrow={
          <>
            {label} · {fmtDay(range.from)} – {fmtDay(range.to)} · <Days n={t.days} />
          </>
        }
        sub={`Bezahlte und bekommene Abschläge gegen deine tatsächlichen Kosten und deine Vergütung${custDiff.length ? ` – inklusive ${custDiff.map((c) => meterName(c.meter)).join(', ')}` : ''}.`}
      
        b={b}
        days={t.days}
        wp={t.nWp ? t.wp : undefined}
        g={gesamtrechnung(t, b)}
      />

      <div className="stats">
        {haus !== undefined && <Stat v={E(haus).v} digits={E(haus).digits} unit={E(haus).unit} label="Haus ohne WP" sub={perDay(haus)} />}
        {on('pv') && t.nPv > 0 && <Stat v={E(t.pv).v} digits={E(t.pv).digits} unit={E(t.pv).unit} label="PV-Ertrag" sub={perDay(t.pv, t.nPv)} />}
        {on('wb') && t.nWb > 0 && <Stat v={E(t.wb).v} digits={E(t.wb).digits} unit={E(t.wb).unit} label="Wallbox" sub={perDay(t.wb, t.nWb)} />}
        {on('wpWaerme') && k.jaz !== undefined && <Stat v={k.jaz} digits={2} unit="JAZ" label="WP-Effizienz" />}
        {on('km') && t.nKm > 0 && <Stat v={t.km} digits={0} unit="km" label="Gefahren" sub={k.kwh100km !== undefined ? `${num(k.kwh100km, 1)} kWh/100 km` : undefined} />}
      </div>

      <BilanzDetails b={b} info={tarifInfo(model, range.to - 1)} days={t.days} />

      <GesamtCard g={gJahr} title={`Gesamtjahresbilanz ${parts(daily.end - 1).y}`} onEdit={() => openSettings('gesamt')} />
      <AmortCard a={an.amort} onEdit={() => openSettings('gesamt')} onSetup={() => openSettings('haus')} />

      {cb.length > 0 && (
        <div className="ledger">
          {cb.map((c) => (
            <CustomLedger key={c.meter.id} c={c} days={t.days} daily={daily} model={model} />
          ))}
        </div>
      )}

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

      </>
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
