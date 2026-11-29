import { useState } from 'react'
import type { Daily } from '../calc/engine'
import { dayOf, daysInMonth, fmtDay, MONTHS_LONG, parts } from '../lib/dates'

/** Erster Tipp = Start, zweiter Tipp = Ende; ein weiterer Tipp beginnt neu. */
export function pickRange(c: { from?: number; to?: number }, day: number): { from?: number; to?: number } {
  if (c.from === undefined || c.to !== undefined) return { from: day }
  if (day === c.from) return c
  return day < c.from ? { from: day, to: c.from } : { from: c.from, to: day }
}

/** Monatskalender; Tage mit Ablesung sind hervorgehoben. */
export function Calendar({ daily, from, to, onPick }: { daily: Daily; from?: number; to?: number; onPick: (day: number) => void }) {
  const init = parts(to ?? from ?? daily.end)
  const [ym, setYm] = useState(init.y * 12 + init.m)
  const y = Math.floor(ym / 12)
  const m = ym - y * 12
  const first = dayOf(y, m, 1)
  const lead = (new Date(first * 864e5).getUTCDay() + 6) % 7
  const n = daysInMonth(y, m)
  const minYm = parts(daily.start).y * 12 + parts(daily.start).m
  const maxYm = parts(daily.end).y * 12 + parts(daily.end).m
  return (
    <div className="card cal">
      <div className="cal-head">
        <button type="button" className="icon-btn" disabled={ym <= minYm} onClick={() => setYm(ym - 1)} aria-label="Vorheriger Monat">
          ←
        </button>
        <span>
          {MONTHS_LONG[m]} <span className="num">{y}</span>
        </span>
        <button type="button" className="icon-btn" disabled={ym >= maxYm} onClick={() => setYm(ym + 1)} aria-label="Nächster Monat">
          →
        </button>
      </div>
      <div className="cal-grid num">
        {['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'].map((d) => (
          <span key={d} className="cal-wd">
            {d}
          </span>
        ))}
        {Array.from({ length: lead }, (_, i) => (
          <span key={`l${i}`} />
        ))}
        {Array.from({ length: n }, (_, i) => {
          const day = first + i
          const out = day < daily.start || day > daily.end
          const sel = day === from || day === to
          const between = from !== undefined && to !== undefined && day > from && day < to
          const reading = daily.readingDays.has(day)
          return (
            <button
              key={day}
              type="button"
              disabled={out}
              className={`cal-day${sel ? ' sel' : ''}${between ? ' in' : ''}${reading ? ' rd' : ''}`}
              aria-label={`${fmtDay(day)}${reading ? ', Ablesung' : ''}`}
              aria-pressed={sel}
              onClick={() => onPick(day)}
            >
              {i + 1}
            </button>
          )
        })}
      </div>
      <p className="fineprint">
        <i className="cal-dot" /> Tag mit Ablesung – rastet genau ein. Andere Tage werden linear interpoliert.
        {from !== undefined && to === undefined ? ' Jetzt das Ende wählen.' : ''}
      </p>
    </div>
  )
}

