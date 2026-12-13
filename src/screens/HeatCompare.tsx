import { ArrowRight, Flame, SlidersHorizontal } from 'lucide-react'
import { useMemo } from 'react'
import type { Daily } from '../calc/engine'
import { DAEMMUNG, heizvergleich } from '../calc/heating'
import type { Climate, WxMap } from '../calc/smart'
import { eur, kwhU, num } from '../lib/format'
import type { Model } from '../types'
import { Info, Num } from '../ui/bits'

/**
 * Vergleich mit anderen Heizungen: Was Heizen und Warmwasser im Zeitraum mit der Wärmepumpe
 * gekostet hat, und was dieselbe Wärme mit Öl, Gas, Pellets oder Fernwärme gekostet hätte.
 */
export function HeatCompare({
  model, daily, from, to, wx, clim, openSettings,
}: {
  model: Model
  daily: Daily
  from: number
  to: number
  wx: WxMap
  clim: Climate
  openSettings: () => void
}) {
  const v = useMemo(() => heizvergleich(daily, model, from, to, wx, clim), [daily, model, from, to, wx, clim])
  const h = model.settings.heiz
  const house = model.settings.house

  if (!v) {
    return (
      <section className="card heat">
        <h2 className="label hl with-icon">
          <Flame size={16} aria-hidden /> Vergleich mit anderen Heizungen
        </h2>
        <p className="muted">Sobald zwei Ablesungen den Wärmepumpen-Zähler enthalten, steht hier, was dich dieselbe Wärme mit Öl, Gas, Pellets oder Fernwärme gekostet hätte.</p>
      </section>
    )
  }

  const max = Math.max(v.wpKosten.gesamt, ...v.alternativen.map((a) => a.kosten))
  const teuerste = v.alternativen[v.alternativen.length - 1]
  const guenstigste = v.alternativen[0]
  const pvPct = v.wp > 0 ? (v.pv / v.wp) * 100 : 0
  const rows = [
    { key: 'wp', name: 'Deine Wärmepumpe', kosten: v.wpKosten.gesamt, wp: true, sub: `${kwhU(v.wp)} Strom · ${num(v.wpCo2, 0)} kg CO₂` },
    ...v.alternativen.map((a) => ({
      key: a.key, name: a.name, kosten: a.kosten, wp: false,
      sub: `${num(a.menge.v, a.menge.einheit.startsWith('t') ? 1 : 0)} ${a.menge.einheit} · ${num(a.co2, 0)} kg CO₂`,
      mehr: a.mehr,
    })),
  ].sort((x, y) => x.kosten - y.kosten)

  return (
    <section className="card heat" aria-label="Vergleich mit anderen Heizungen">
      <div className="card-head">
        <h2 className="label hl with-icon">
          <Flame size={16} aria-hidden /> Vergleich mit anderen Heizungen
        </h2>
        <Info label="So wird verglichen">
          Wärme für Heizung und Warmwasser = WP-Strom × Jahresarbeitszahl {num(h.jaz, 1)}
          {v.waermeGemessen > 0 ? ' (wo der Wärmemengenzähler misst, dessen Wert)' : ''}. Für jede andere Heizung: dieselbe Wärme ÷
          Nutzungsgrad × Brennstoffpreis, dazu Grundpreis, Wartung und Schornsteinfeger. PV-Strom in der WP kostet die
          Einspeisevergütung, die dir dafür entgeht. Nur laufende Kosten, keine Anschaffung – ein Anhaltspunkt, keine Abrechnung.
        </Info>
      </div>

      <div className="heat-hero">
        <div>
          <span className="label">Heizen + Warmwasser mit WP</span>
          <span className="heat-v">
            <Num v={v.wpKosten.gesamt} digits={v.wpKosten.gesamt < 100 ? 2 : 0} />
            <em>€</em>
          </span>
        </div>
        {teuerste.mehr > 0 && (
          <p className="heat-claim">
            <b className="hl">{eur(teuerste.mehr)} €</b> günstiger als {teuerste.name.replace(', 20 Jahre alt', ' (20 Jahre)')}
            {guenstigste.mehr > 0 ? (
              <>
                {' '}· <b className="hl">{eur(guenstigste.mehr)} €</b> günstiger als {guenstigste.name}
              </>
            ) : (
              <> · {guenstigste.name} wäre {eur(-guenstigste.mehr)} € günstiger</>
            )}
          </p>
        )}
      </div>

      <dl className="rows">
        <div className="part">
          <dt>
            Netzstrom
            <small>
              {kwhU(v.netz)} × {num(v.ctNetz, 2)} ct
            </small>
          </dt>
          <dd>{eur(v.wpKosten.netz)} €</dd>
        </div>
        <div className="part">
          <dt>
            PV-Strom ({num(pvPct, 0)} %{v.pvGemessen > 0.99 ? ', gemessen' : ', geschätzt'})
            <small>
              {kwhU(v.pv)} × {num(v.ctPv, 2)} ct entgangene Vergütung
            </small>
          </dt>
          <dd>{eur(v.wpKosten.pv)} €</dd>
        </div>
        {v.wpKosten.grund > 0 && (
          <div className="part">
            <dt>Grundgebühr WP-Tarif</dt>
            <dd>{eur(v.wpKosten.grund)} €</dd>
          </div>
        )}
        <div className="part">
          <dt>
            Wartung
            <small>{num(h.wartung.wp, 0)} € pro Jahr, anteilig</small>
          </dt>
          <dd>{eur(v.wpKosten.wartung)} €</dd>
        </div>
        <div className="sum">
          <dt>
            Wärme erzeugt
            <small>{v.waermeGemessen > 0.99 ? 'gemessen' : `${kwhU(v.wp)} Strom × JAZ ${num(h.jaz, 1)}`}</small>
          </dt>
          <dd>{kwhU(v.waerme)}</dd>
        </div>
      </dl>

      <ul className="heat-bars">
        {rows.map((r) => (
          <li key={r.key} className={r.wp ? 'is-wp' : ''}>
            <div className="heat-bar-head">
              <span>{r.name}</span>
              <b>{eur(r.kosten)} €</b>
            </div>
            <i className="heat-bar" aria-hidden>
              <i style={{ width: `${Math.max(2, (r.kosten / max) * 100)}%` }} />
            </i>
            <small>
              {r.sub}
              {'mehr' in r && r.mehr !== undefined && (
                <span className={r.mehr > 0 ? 'heat-more' : 'heat-less'}>
                  {' '}· {r.mehr > 0 ? `+${eur(r.mehr)} € teurer` : `${eur(-r.mehr)} € günstiger`}
                </span>
              )}
            </small>
          </li>
        ))}
      </ul>

      {v.gebaeude ? (
        <p className="fineprint">
          Gegenprobe: Nach deinen Gebäudedaten ({num(house.flaeche ?? 0, 0)} m², {DAEMMUNG[h.daemmung].name.toLowerCase()}
          {h.warmwasser ? `, Warmwasser für ${house.personen ?? 2} Personen` : ''}) wären im Zeitraum etwa {kwhU(v.gebaeude.erwartet)} Wärme zu erwarten –{' '}
          {Math.abs(v.gebaeude.abweichung) < 0.25
            ? 'passt gut zu deiner Wärmepumpe.'
            : v.gebaeude.abweichung > 0
              ? `deine Wärmepumpe liefert rechnerisch ${num(v.gebaeude.abweichung * 100, 0)} % mehr. Vielleicht ist die Jahresarbeitszahl niedriger oder die Dämmung schlechter als angenommen.`
              : `deine Wärmepumpe liefert rechnerisch ${num(-v.gebaeude.abweichung * 100, 0)} % weniger. Vielleicht ist die Jahresarbeitszahl höher oder das Haus besser gedämmt als angenommen.`}
        </p>
      ) : (
        <p className="fineprint">Trag Wohnfläche und Dämmung ein, dann prüfe ich den Wärmebedarf gegen deine Gebäudedaten.</p>
      )}

      <button type="button" className="btn" onClick={openSettings}>
        <SlidersHorizontal size={14} aria-hidden /> Annahmen anpassen <ArrowRight size={14} aria-hidden />
      </button>
    </section>
  )
}
