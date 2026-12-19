import { ArrowRight, PenLine } from 'lucide-react'
import type { Gesamtrechnung } from '../calc/finance'
import { energy, eur, kwhU, num } from '../lib/format'
import { Num } from '../ui/bits'

function Bar({ parts, total }: { parts: { label: string; v: number; cls: string }[]; total: number }) {
  const vis = parts.filter((p) => p.v > total * 0.003)
  return (
    <>
      <div className="g-bar" aria-hidden>
        {vis.map((p) => (
          <i key={p.label} className={p.cls} style={{ flexGrow: p.v }} />
        ))}
      </div>
      <ul className="g-legend">
        {vis.map((p) => (
          <li key={p.label}>
            <i className={p.cls} aria-hidden />
            <span>{p.label}</span>
            <b>{kwhU(p.v)}</b>
            <small>{num((p.v / total) * 100, 0)} %</small>
          </li>
        ))}
      </ul>
    </>
  )
}

/**
 * Gesamtrechnung: Was die PV-Anlage produziert hat, was im Haus verbraucht, bezogen und eingespeist wurde –
 * und was der Strom ohne PV gekostet hätte.
 */
export function GesamtCard({ g, onEdit, title = 'Gesamtrechnung' }: { g: Gesamtrechnung | undefined; onEdit: () => void; title?: string }) {
  if (!g) {
    return (
      <section className="card ledger-card gesamt">
        <h2 className="label">{title}</h2>
        <p className="muted">
          Trag einmal alle Werte ein – Netzbezug, Einspeisung, Wärmepumpe, PV-Ertrag, Hausverbrauch und Wallbox. Die Seite zeigt dir,
          was vom 1.1. schon da ist. Dann siehst du hier, was du produziert, verbraucht, bezogen und eingespeist hast – und was
          dich der Strom ohne PV gekostet hätte.
        </p>
        <button type="button" className="btn primary" onClick={onEdit}>
          <PenLine size={14} aria-hidden /> Werte eintragen <ArrowRight size={14} aria-hidden />
        </button>
      </section>
    )
  }
  const E = (v: number) => energy(v)
  const verbrauchTeile = [
    ...(g.haus !== undefined ? [{ label: 'Haus', v: g.haus, cls: 'g-c1' }] : []),
    ...(g.wp !== undefined ? [{ label: 'Wärmepumpe', v: g.wp, cls: 'g-c2' }] : []),
    ...(g.wb !== undefined ? [{ label: 'Wallbox', v: g.wb, cls: 'g-c3' }] : []),
    ...(g.verluste !== undefined && g.verluste > 0 ? [{ label: 'Speicher- und Messverluste', v: g.verluste, cls: 'g-c4' }] : []),
  ]
  return (
    <section className="card ledger-card gesamt" aria-label="Gesamtrechnung">
      <div className="ledger-head">
        <h2 className="label">{title}</h2>
        <ul className="chips">
          <li>{num(g.autarkie * 100, 0)} % Autarkie</li>
          <li>{num(g.eigenverbrauch * 100, 0)} % Eigenverbrauch</li>
        </ul>
      </div>
      {g.abdeckung < 0.999 && (
        <p className="fineprint">PV-Werte liegen für {num(g.abdeckung * 100, 0)} % des Zeitraums vor – die Gesamtrechnung bezieht sich auf diese Tage.</p>
      )}

      <div className="g-stats">
        <div className="stat">
          <span className="stat-v hl">
            <Num v={E(g.produziert).v} digits={E(g.produziert).digits} />
            <em>{E(g.produziert).unit}</em>
          </span>
          <span className="label">Produziert</span>
        </div>
        <div className="stat">
          <span className="stat-v">
            <Num v={E(g.verbrauch).v} digits={E(g.verbrauch).digits} />
            <em>{E(g.verbrauch).unit}</em>
          </span>
          <span className="label">Verbraucht</span>
        </div>
        <div className="stat">
          <span className="stat-v">
            <Num v={E(g.bezogen).v} digits={E(g.bezogen).digits} />
            <em>{E(g.bezogen).unit}</em>
          </span>
          <span className="label">Bezogen</span>
        </div>
        <div className="stat">
          <span className="stat-v">
            <Num v={E(g.eingespeist).v} digits={E(g.eingespeist).digits} />
            <em>{E(g.eingespeist).unit}</em>
          </span>
          <span className="label">Eingespeist</span>
        </div>
      </div>

      <div className="g-block">
        <h3 className="g-title">Woher dein Strom kam</h3>
        <Bar
          total={g.verbrauch}
          parts={[
            { label: 'Eigener PV-Strom', v: g.selbstGenutzt, cls: 'g-pv' },
            { label: 'Aus dem Netz', v: g.bezogen, cls: 'g-netz' },
          ]}
        />
      </div>
      <div className="g-block">
        <h3 className="g-title">Wohin dein PV-Strom ging</h3>
        <Bar
          total={g.produziert}
          parts={[
            { label: 'Selbst genutzt', v: g.selbstGenutzt, cls: 'g-pv' },
            { label: 'Ins Netz', v: g.eingespeist, cls: 'g-einsp' },
          ]}
        />
      </div>
      {verbrauchTeile.length > 0 && (
        <div className="g-block">
          <h3 className="g-title">Wofür</h3>
          <Bar total={g.verbrauch} parts={verbrauchTeile} />
          {g.verluste === undefined && <p className="fineprint">Für die volle Aufteilung fehlen Haus, Wärmepumpe oder Wallbox im Zeitraum.</p>}
        </div>
      )}

      <dl className="rows">
        <div>
          <dt>
            Ohne PV hättest du bezahlt
            <small>{kwhU(g.verbrauch)} Verbrauch zum Arbeitspreis + Grundgebühr</small>
          </dt>
          <dd>{eur(g.ohnePv)} €</dd>
        </div>
        <div className="part">
          <dt>
            Selbst genutzter PV-Strom
            <small>{kwhU(g.selbstGenutzt)} nicht gekauft</small>
          </dt>
          <dd>−{eur(g.gespartSelbst)} €</dd>
        </div>
        <div className="part">
          <dt>
            Einspeisevergütung
            <small>{kwhU(g.eingespeist)} ins Netz</small>
          </dt>
          <dd>−{eur(g.gespart - g.gespartSelbst)} €</dd>
        </div>
        <div className="sum">
          <dt>
            Mit PV tatsächlich
            <small>Bezugskosten − Vergütung</small>
          </dt>
          <dd>{eur(g.tatsaechlich)} €</dd>
        </div>
        <div className="total">
          <dt>Durch PV gespart</dt>
          <dd className="hl">{eur(g.gespart)} €</dd>
        </div>
      </dl>

      <button type="button" className="btn" onClick={onEdit}>
        <PenLine size={14} aria-hidden /> Werte eintragen <ArrowRight size={14} aria-hidden />
      </button>
    </section>
  )
}
