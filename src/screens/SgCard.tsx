import { ArrowRight, SlidersHorizontal, Sun } from 'lucide-react'
import { useMemo } from 'react'
import type { Daily } from '../calc/engine'
import { sgReady } from '../calc/sgready'
import { fmtDay, MONTHS, parts } from '../lib/dates'
import { eur, kwhU, num } from '../lib/format'
import type { Model } from '../types'
import { Info, Num } from '../ui/bits'

/**
 * SG-Ready-Rechner: Was bringt es, WP-Strom per SG-Ready in Stunden mit PV-Überschuss zu verschieben?
 * Immer die letzten 12 Monate, unabhängig vom gewählten Zeitraum.
 */
export function SgCard({ model, daily, openSettings }: { model: Model; daily: Daily; openSettings: () => void }) {
  const r = useMemo(() => sgReady(daily, model), [daily, model])
  const sg = model.settings.sg
  if (!r) {
    return (
      <section className="card ledger-card sg">
        <h2 className="label with-icon">
          <Sun size={16} aria-hidden /> SG-Ready-Rechner
        </h2>
        <p className="muted">Sobald es mindestens einen Monat mit Wärmepumpen- und Einspeisewerten gibt, rechnet WATTZEN hier, was SG-Ready bei dir bringen würde.</p>
      </section>
    )
  }
  const max = Math.max(1, ...r.monate.map((x) => x.wpNetz))
  const entgangen = r.entgangen
  return (
    <section className="card ledger-card sg" aria-label="SG-Ready-Rechner">
      <div className="card-head">
        <h2 className="label with-icon">
          <Sun size={16} aria-hidden /> SG-Ready-Rechner
        </h2>
        <Info label="So wird gerechnet">
          Bei PV-Überschuss hebt die Wärmepumpe über SG-Ready ihren Sollwert an und heizt Warmwasser und Haus vor. Verschiebbar ist
          das Warmwasser, das heute nicht schon tagsüber läuft ({num((1 - sg.wwSchonSonne) * 100, 0)} %), und {num(sg.heizAnteil * 100, 0)} % des
          Heizstroms. Begrenzt durch {num(sg.nutzbar * 100, 0)} % deiner Einspeisung und den WP-Strom, der heute aus dem Netz kommt.
          Höhere Temperaturen kosten {num(sg.verlust * 100, 0)} % mehr Strom. Jede verschobene kWh spart den Arbeitspreis und kostet die
          Einspeisevergütung.
        </Info>
      </div>

      <div className="heat-hero">
        <div>
          <span className="label">
            Ersparnis pro Jahr{r.hochgerechnet ? ' (hochgerechnet)' : ''}
          </span>
          <span className="heat-v">
            <Num v={r.ersparnisJahr} digits={r.ersparnisJahr < 100 ? 2 : 0} />
            <em>€</em>
          </span>
        </div>
        <ul className="chips">
          <li>{kwhU(r.verschoben)} verschoben</li>
          {r.autarkieVorher !== undefined && r.autarkieNachher !== undefined && (
            <li>
              Autarkie {num(r.autarkieVorher * 100, 0)} → {num(r.autarkieNachher * 100, 0)} %
            </li>
          )}
          {r.amortJahre !== undefined && <li>Nachrüstung {eur(sg.kosten)} € in {num(r.amortJahre, 1)} Jahren bezahlt</li>}
        </ul>
      </div>

      <div className="g-block">
        <h3 className="g-title">Je Monat: WP-Netzstrom und davon verschoben (kWh)</h3>
        <ul className="sg-months">
          {r.monate.map((mo) => (
            <li key={mo.start}>
              <span>
                {MONTHS[parts(mo.start).m]} {String(parts(mo.start).y).slice(2)}
              </span>
              <i className="sg-bar" aria-hidden>
                <i className="sg-netz" style={{ width: `${(mo.wpNetz / max) * 100}%` }} />
                <i className="sg-shift" style={{ width: `${(mo.verschoben / max) * 100}%` }} />
              </i>
              <b>{num(mo.verschoben, 0)}</b>
            </li>
          ))}
        </ul>
        <ul className="g-legend sg-legend">
          <li>
            <i className="g-pv" aria-hidden />
            <span>In Sonnenstunden verschoben</span>
            <b>{kwhU(r.verschoben)}</b>
            
          </li>
          <li>
            <i className="g-c2 sg-leg-netz" aria-hidden />
            <span>WP-Strom aus dem Netz heute</span>
            <b>{kwhU(r.monate.reduce((s, x) => s + x.wpNetz, 0))}</b>
            
          </li>
        </ul>
      </div>

      <dl className="rows">
        <div>
          <dt>
            Wert einer verschobenen kWh
            <small>Arbeitspreis − Einspeisevergütung</small>
          </dt>
          <dd>{num(r.ctProKwh, 2)} ct</dd>
        </div>
        <div className="part">
          <dt>
            Gespart am Netzbezug
            <small>{kwhU(r.verschoben)} weniger aus dem Netz</small>
          </dt>
          <dd>{eur(r.ersparnis + entgangen)} €</dd>
        </div>
        <div className="part">
          <dt>
            Entgangene Einspeisevergütung
            <small>inkl. {kwhU(r.mehr)} Mehrverbrauch durch höhere Temperaturen</small>
          </dt>
          <dd>−{eur(entgangen)} €</dd>
        </div>
        <div className="total">
          <dt>
            Ersparnis {fmtDay(r.von).slice(0, 6)}–{fmtDay(r.bis).slice(0, 6)}
          </dt>
          <dd className="hl">{eur(r.ersparnis)} €</dd>
        </div>
      </dl>
      <p className="fineprint">
        Schätzung aus deinen Monatswerten der letzten 12 Monate. Ob und wie deine Weishaupt-Wärmepumpe SG-Ready unterstützt, steht in der
        Anleitung des Reglers oder weiß dein Installateur.
      </p>
      <button type="button" className="btn" onClick={openSettings}>
        <SlidersHorizontal size={14} aria-hidden /> Annahmen anpassen <ArrowRight size={14} aria-hidden />
      </button>
    </section>
  )
}
