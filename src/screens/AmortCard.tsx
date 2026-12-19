import { ArrowRight } from 'lucide-react'
import type { Amortisation } from '../calc/finance'
import { MONTHS_LONG, parts } from '../lib/dates'
import { eur, num } from '../lib/format'
import { Badge, Ring } from '../ui/bits'

/** Amortisation PV + Speicher: Investition gegen bisherigen Nutzen, voraussichtliches Datum. */
export function AmortCard({ a, onEdit, onSetup }: { a: Amortisation | undefined; onEdit: () => void; onSetup: () => void }) {
  if (!a) {
    return (
      <section className="card ledger-card">
        <h2 className="label">Amortisation PV + Speicher</h2>
        <p className="muted">Trag unter Haus und Anlage die Investitionskosten ein, dann rechnet WATTZEN, wann sich deine Anlage bezahlt gemacht hat.</p>
        <button type="button" className="btn" onClick={onSetup}>
          Investition eintragen <ArrowRight size={14} aria-hidden />
        </button>
      </section>
    )
  }
  const fertig = a.pct >= 1
  return (
    <section className="card ledger-card amort-card" aria-label="Amortisation PV und Speicher">
      <h2 className="label">Amortisation PV + Speicher</h2>
      <div className="amort">
        <Ring value={Math.min(1, a.pct)} label="amortisiert" color="acc" size={104} />
        <div className="amort-main">
          <span className="amort-when">
            {fertig ? 'Amortisiert' : a.tag !== undefined ? `${MONTHS_LONG[parts(a.tag).m]} ${parts(a.tag).y}` : '–'}
          </span>
          <span className="label">{fertig ? 'Anlage hat sich bezahlt gemacht' : 'voraussichtlich amortisiert'}</span>
        </div>
      </div>
      <dl className="rows">
        <div>
          <dt>Investition</dt>
          <dd>{eur(a.invest)} €</dd>
        </div>
        {a.vorjahre > 0 && (
          <div className="part">
            <dt>Vorjahre (eingetragen)</dt>
            <dd>{eur(a.vorjahre)} €</dd>
          </div>
        )}
        {a.geschaetzt > 0 && (
          <div className="part">
            <dt>
              Vor der ersten Ablesung <Badge kind="geschätzt" />
            </dt>
            <dd>{eur(a.geschaetzt)} €</dd>
          </div>
        )}
        <div className="part">
          <dt>Gemessen</dt>
          <dd>{eur(a.gemessen)} €</dd>
        </div>
        <div className="sum">
          <dt>Nutzen bisher</dt>
          <dd>{eur(a.nutzen)} €</dd>
        </div>
        <div>
          <dt>
            Noch offen
            <small>Nutzen pro Jahr {eur(a.proJahr)} €</small>
          </dt>
          <dd>{fertig ? '0 €' : `${eur(a.invest - a.nutzen)} €`}</dd>
        </div>
        <div className="total">
          <dt>Amortisiert</dt>
          <dd className="hl">{num(Math.min(100, a.pct * 100), 0)} %</dd>
        </div>
      </dl>
      <p className="fineprint">
        Nutzen = selbst genutzter PV-Strom × Arbeitspreis + Einspeisevergütung.
        {a.ignoriert.length > 0 && ` Vorjahr ${a.ignoriert.join(', ')} überschneidet sich mit gemessenen Daten und zählt nicht doppelt.`}
      </p>
      <button type="button" className="btn" onClick={onEdit}>
        Vorjahre eintragen <ArrowRight size={14} aria-hidden />
      </button>
    </section>
  )
}
