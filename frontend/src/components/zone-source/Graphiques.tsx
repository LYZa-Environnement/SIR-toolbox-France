import { useState, type ReactNode } from 'react'
import type { LigneClasse, PointPareto } from '../../lib/zone-source/bilan'
import type { PointCout } from '../../lib/zone-source/couts'
import type { Distribution as Dist } from '../../lib/zone-source/distribution'
import { fr } from '../../lib/modele3d/format'

/** Series colours: validated pair (categorical slots 1 and 2), then slot 3 for a third method. */
const SERIES = ['#257de0', '#f47230', '#00b894']

const L = 600
const H = 300
const M = { h: 16, d: 16, b: 40, g: 54 }

const pct = (x: number) => `${fr(Math.round(x * 1000) / 10)} %`
const mgkg = (x: number) => `${fr(x)} mg/kg`

/** A tooltip over a chart, in the chart's own coordinates. */
function Bulle({ x, y, children }: { x: number; y: number; children: ReactNode }) {
  const droite = x > L * 0.6
  return (
    <div className="zs-bulle" style={{ left: `${(x / L) * 100}%`, top: `${(y / H) * 100}%`, transform: `translate(${droite ? 'calc(-100% - 10px)' : '10px'}, -50%)` }}>
      {children}
    </div>
  )
}

/** Ticks of a log axis: the powers of ten in the range, with 2 and 5 when there are few. */
function ticksLog(min: number, max: number): number[] {
  const t: number[] = []
  const e0 = Math.floor(Math.log10(min))
  const e1 = Math.ceil(Math.log10(max))
  for (let e = e0; e <= e1; e++) for (const m of e1 - e0 <= 2 ? [1, 2, 5] : [1]) t.push(m * 10 ** e)
  return t.filter((v) => v >= min * 0.999 && v <= max * 1.001)
}

function Axes({ xs, ys, titreX, titreY }: { xs: { v: number; x: number; t: string }[]; ys: { v: number; y: number; t: string }[]; titreX: string; titreY: string }) {
  return (
    <g className="zs-axes">
      {ys.map((t) => (
        <g key={`y${t.v}`}>
          <line x1={M.g} x2={L - M.d} y1={t.y} y2={t.y} className="zs-grille" />
          <text x={M.g - 6} y={t.y + 4} textAnchor="end">
            {t.t}
          </text>
        </g>
      ))}
      {xs.map((t) => (
        <text key={`x${t.v}`} x={t.x} y={H - M.b + 16} textAnchor="middle">
          {t.t}
        </text>
      ))}
      <line x1={M.g} x2={L - M.d} y1={H - M.b} y2={H - M.b} className="zs-axe" />
      <text x={(M.g + L - M.d) / 2} y={H - 6} textAnchor="middle" className="zs-titre-axe">
        {titreX}
      </text>
      <text x={12} y={(M.h + H - M.b) / 2} textAnchor="middle" transform={`rotate(-90 12 ${(M.h + H - M.b) / 2})`} className="zs-titre-axe">
        {titreY}
      </text>
    </g>
  )
}

/** § 3.2.1.b: cumulative frequency of the analyses against the concentration (log axis). */
export function CourbeDistribution({ d, seuil, unite }: { d: Dist; seuil: number | null; unite: string }) {
  const [survol, setSurvol] = useState<number | null>(null)
  const positifs = d.points.filter((p) => p.valeur > 0)
  if (positifs.length < 2) return <p className="st-note">Pas assez de valeurs positives pour tracer la distribution.</p>
  const min = positifs[0].valeur
  const max = positifs[positifs.length - 1].valeur
  const lmin = Math.log10(min) - 0.05
  const lmax = Math.log10(max) + 0.05
  const X = (v: number) => M.g + ((Math.log10(v) - lmin) / (lmax - lmin)) * (L - M.g - M.d)
  const Y = (f: number) => H - M.b - (f / 100) * (H - M.h - M.b)
  const chemin = positifs.map((p, i) => `${i ? 'L' : 'M'}${X(p.valeur).toFixed(1)},${Y(p.frequence).toFixed(1)}`).join('')
  const p = survol !== null ? positifs[survol] : null
  return (
    <figure className="zs-graphique">
      <figcaption>
        <strong>Fréquences cumulées des concentrations</strong> <span className="st-note">({d.n} analyses, échelle logarithmique)</span>
      </figcaption>
      <div className="zs-graphique__cadre">
        <svg
          viewBox={`0 0 ${L} ${H}`}
          role="img"
          aria-label="Fréquences cumulées des concentrations"
          onMouseLeave={() => setSurvol(null)}
          onMouseMove={(e) => {
            const r = e.currentTarget.getBoundingClientRect()
            const x = ((e.clientX - r.left) / r.width) * L
            let k = 0
            positifs.forEach((q, i) => {
              if (Math.abs(X(q.valeur) - x) < Math.abs(X(positifs[k].valeur) - x)) k = i
            })
            setSurvol(k)
          }}
        >
          <Axes
            xs={ticksLog(min, max).map((v) => ({ v, x: X(v), t: fr(v) }))}
            ys={[0, 25, 50, 75, 100].map((v) => ({ v, y: Y(v), t: `${v} %` }))}
            titreX={`Concentration (${unite})`}
            titreY="Fréquence cumulée"
          />
          {d.ruptures.map((r) => (
            <g key={r}>
              <line x1={X(r)} x2={X(r)} y1={M.h} y2={H - M.b} className="zs-repere" />
              <text x={X(r) + 4} y={M.h + 10} className="zs-etiquette">
                rupture {fr(r)}
              </text>
            </g>
          ))}
          {seuil !== null && seuil > 0 && seuil >= min && seuil <= max && (
            <g>
              <line x1={X(seuil)} x2={X(seuil)} y1={M.h} y2={H - M.b} className="zs-seuil" />
              <text x={X(seuil) + 4} y={M.h + 24} className="zs-etiquette zs-etiquette--forte">
                seuil {fr(seuil)}
              </text>
            </g>
          )}
          <path d={chemin} fill="none" stroke={SERIES[0]} strokeWidth={2} />
          {positifs.map((q, i) => (
            <circle key={i} cx={X(q.valeur)} cy={Y(q.frequence)} r={i === survol ? 5 : 3.5} fill={q.inferieur ? 'var(--color-surface)' : SERIES[0]} stroke={SERIES[0]} strokeWidth={1.5} />
          ))}
          {p && <line x1={X(p.valeur)} x2={X(p.valeur)} y1={M.h} y2={H - M.b} className="zs-curseur" />}
        </svg>
        {p && (
          <Bulle x={X(p.valeur)} y={Y(p.frequence)}>
            <strong>{p.inferieur ? '< LQ, retenu ' : ''}{mgkg(p.valeur)}</strong>
            <br />
            {fr(p.frequence)} % des analyses en dessous ou égales
          </Bulle>
        )}
      </div>
      <p className="st-note">Points pleins : résultats quantifiés ; points creux : résultats sous la limite de quantification, à la valeur retenue.</p>
    </figure>
  )
}

const libelleClasse = (l: LigneClasse) => (l.a === null ? `≥ ${fr(l.de)}` : `${fr(l.de)}–${fr(l.a)}`)

/** Methodology, figure 6: share of the volume and of the mass in each range of concentrations. */
export function BarresGammes({ classes, unite }: { classes: LigneClasse[]; unite: string }) {
  const [survol, setSurvol] = useState<number | null>(null)
  const lignes = classes.filter((l) => l.volume > 0)
  if (!lignes.length) return null
  const max = Math.max(0.05, ...lignes.flatMap((l) => [l.partVolume, l.partMasse]))
  const haut = Math.ceil(max * 10) / 10
  const pas = (L - M.g - M.d) / lignes.length
  const larg = Math.min(26, (pas - 10) / 2)
  const Y = (v: number) => H - M.b - (v / haut) * (H - M.h - M.b)
  const l = survol !== null ? lignes[survol] : null
  return (
    <figure className="zs-graphique">
      <figcaption>
        <strong>Part du volume et de la masse par gamme de concentrations</strong> <span className="st-note">(méthodologie, figure 6)</span>
      </figcaption>
      <div className="zs-legende">
        <span>
          <i style={{ background: SERIES[0] }} /> % du volume de sol
        </span>
        <span>
          <i style={{ background: SERIES[1] }} /> % de la masse de polluant
        </span>
      </div>
      <div className="zs-graphique__cadre">
        <svg viewBox={`0 0 ${L} ${H}`} role="img" aria-label="Part du volume et de la masse par gamme" onMouseLeave={() => setSurvol(null)}>
          <Axes
            xs={lignes.map((x, i) => ({ v: i, x: M.g + pas * (i + 0.5), t: x.a === null ? `≥ ${fr(x.de)}` : fr(x.de) }))}
            ys={Array.from({ length: 5 }, (_, i) => (haut * i) / 4).map((v) => ({ v, y: Y(v), t: `${Math.round(v * 100)} %` }))}
            titreX={`Gamme de concentrations, borne basse (${unite})`}
            titreY="Part du total"
          />
          {lignes.map((x, i) => {
            const cx = M.g + pas * (i + 0.5)
            return (
              <g key={i} onMouseEnter={() => setSurvol(i)}>
                <rect x={M.g + pas * i} y={M.h} width={pas} height={H - M.h - M.b} fill="transparent" />
                {[x.partVolume, x.partMasse].map((v, k) => {
                  const y = Y(v)
                  const bx = k ? cx + 1 : cx - larg - 1
                  const h = Math.max(0, H - M.b - y)
                  const r = Math.min(4, h)
                  return (
                    <path
                      key={k}
                      d={`M${bx},${H - M.b}V${y + r}Q${bx},${y} ${bx + r},${y}H${bx + larg - r}Q${bx + larg},${y} ${bx + larg},${y + r}V${H - M.b}Z`}
                      fill={SERIES[k]}
                      opacity={survol === null || survol === i ? 1 : 0.45}
                    />
                  )
                })}
                {x.partMasse >= 0.08 && (
                  <text x={cx + 1 + larg / 2} y={Y(x.partMasse) - 4} textAnchor="middle" className="zs-etiquette">
                    {Math.round(x.partMasse * 100)} %
                  </text>
                )}
              </g>
            )
          })}
        </svg>
        {l && survol !== null && (
          <Bulle x={M.g + pas * (survol + 0.5)} y={Y(Math.max(l.partMasse, l.partVolume))}>
            <strong>
              {libelleClasse(l)} {unite}
            </strong>
            <br />
            {fr(Math.round(l.volume))} m³ ({pct(l.partVolume)} du volume)
            <br />
            {fr(l.masse >= 10 ? Math.round(l.masse) : l.masse)} kg ({pct(l.partMasse)} de la masse)
            {l.rapport !== null && (
              <>
                <br />% masse / % volume : {fr(l.rapport)}
              </>
            )}
          </Bulle>
        )}
      </div>
    </figure>
  )
}

export interface CourbeNommee {
  nom: string
  points: PointPareto[]
}

export interface Repere {
  libelle: string
  volume: number
  masse: number
  fort?: boolean
}

/** Cumulative share of the mass against the cumulative share of the volume, from the most concentrated soil (Pareto). */
export function CourbePareto({ courbes, reperes }: { courbes: CourbeNommee[]; reperes: Repere[] }) {
  const [survol, setSurvol] = useState<number | null>(null)
  const X = (v: number) => M.g + v * (L - M.g - M.d)
  const Y = (m: number) => H - M.b - m * (H - M.h - M.b)
  const a = (c: PointPareto[], v: number) => {
    // Mass and concentration at a share of the volume, between the curve's points.
    let k = c.findIndex((p) => p.volume >= v)
    if (k < 0) k = c.length - 1
    if (k === 0) return c[0]
    const p = c[k - 1]
    const q = c[k]
    const t = q.volume > p.volume ? (v - p.volume) / (q.volume - p.volume) : 0
    return { volume: v, masse: p.masse + t * (q.masse - p.masse), valeur: q.valeur }
  }
  return (
    <figure className="zs-graphique">
      <figcaption>
        <strong>Courbe de Pareto : masse cumulée selon le volume cumulé</strong> <span className="st-note">(terres classées de la plus concentrée à la moins concentrée)</span>
      </figcaption>
      {courbes.length > 1 && (
        <div className="zs-legende">
          {courbes.map((c, i) => (
            <span key={c.nom}>
              <i style={{ background: SERIES[i] }} /> {c.nom}
            </span>
          ))}
        </div>
      )}
      <div className="zs-graphique__cadre">
        <svg
          viewBox={`0 0 ${L} ${H}`}
          role="img"
          aria-label="Courbe de Pareto"
          onMouseLeave={() => setSurvol(null)}
          onMouseMove={(e) => {
            const r = e.currentTarget.getBoundingClientRect()
            const v = (((e.clientX - r.left) / r.width) * L - M.g) / (L - M.g - M.d)
            setSurvol(v >= 0 && v <= 1 ? v : null)
          }}
        >
          <Axes
            xs={[0, 0.2, 0.4, 0.6, 0.8, 1].map((v) => ({ v, x: X(v), t: `${v * 100} %` }))}
            ys={[0, 0.2, 0.4, 0.6, 0.8, 1].map((v) => ({ v, y: Y(v), t: `${v * 100} %` }))}
            titreX="Part cumulée du volume de sol"
            titreY="Part cumulée de la masse"
          />
          <line x1={X(0)} y1={Y(0)} x2={X(1)} y2={Y(1)} className="zs-repere" />
          <text x={X(0.62)} y={Y(0.55)} className="zs-etiquette" transform={`rotate(${(-Math.atan2(H - M.h - M.b, L - M.g - M.d) * 180) / Math.PI} ${X(0.62)} ${Y(0.55)})`}>
            masse proportionnelle au volume
          </text>
          {courbes.map((c, i) => (
            <path key={c.nom} d={c.points.map((p, k) => `${k ? 'L' : 'M'}${X(p.volume).toFixed(1)},${Y(p.masse).toFixed(1)}`).join('')} fill="none" stroke={SERIES[i]} strokeWidth={2} />
          ))}
          {reperes.map((r) => (
            <g key={r.libelle}>
              <circle cx={X(r.volume)} cy={Y(r.masse)} r={r.fort ? 6 : 4.5} fill={r.fort ? 'var(--color-ink)' : 'var(--color-surface)'} stroke="var(--color-ink)" strokeWidth={r.fort ? 2 : 1.5}>
                <title>{r.libelle}</title>
              </circle>
              {/* Only the cut-off chosen is labelled: the proposals sit close together near the knee. */}
              {r.fort && (
                <text x={X(r.volume) + 10} y={Y(r.masse) + 20} className="zs-etiquette zs-etiquette--forte">
                  {r.libelle}
                </text>
              )}
            </g>
          ))}
          {survol !== null && <line x1={X(survol)} x2={X(survol)} y1={M.h} y2={H - M.b} className="zs-curseur" />}
        </svg>
        {survol !== null && courbes[0] && (
          <Bulle x={X(survol)} y={Y(a(courbes[0].points, survol).masse)}>
            <strong>{pct(survol)} du volume</strong>
            {courbes.map((c) => {
              const p = a(c.points, survol)
              return (
                <span key={c.nom} style={{ display: 'block' }}>
                  {courbes.length > 1 ? `${c.nom} : ` : ''}
                  {pct(p.masse)} de la masse, au-dessus de {mgkg(p.valeur)}
                </span>
              )
            })}
          </Bulle>
        )}
      </div>
    </figure>
  )
}

/** Cost against the share of the mass removed, one point per cut-off. */
export function CourbeCouts({ points, seuil, unite }: { points: PointCout[]; seuil: number | null; unite: string }) {
  const [survol, setSurvol] = useState<number | null>(null)
  const tous = points.filter((p) => p.volume > 0)
  // In euros over the cut-offs whose every route has its price; the lower ones may reach routes not priced yet.
  const chiffres = tous.filter((p) => p.complet && p.cout > 0)
  const enCout = chiffres.length >= 2
  const pts = enCout ? chiffres : tous
  const horsCout = tous.length - chiffres.length
  if (pts.length < 2) return null
  const vx = (p: PointCout) => (enCout ? p.cout : p.volume)
  const max = Math.max(...pts.map(vx)) || 1
  const X = (v: number) => M.g + (v / max) * (L - M.g - M.d)
  const Y = (m: number) => H - M.b - m * (H - M.h - M.b)
  const tries = [...pts].sort((a, b) => vx(a) - vx(b))
  const p = survol !== null ? tries[survol] : null
  return (
    <figure className="zs-graphique zs-graphique--etroit">
      <figcaption>
        <strong>{enCout ? 'Coût et part de la masse retirée selon le seuil de coupure' : 'Volume et part de la masse retirée selon le seuil de coupure'}</strong>{' '}
        {!enCout && <span className="st-note">(saisissez les prix des filières pour l’avoir en euros)</span>}
        {enCout && horsCout > 0 && <span className="st-note">({horsCout} seuil(s) plus bas non chiffré(s) : prix d’autres filières à saisir)</span>}
      </figcaption>
      <div className="zs-graphique__cadre">
        <svg viewBox={`0 0 ${L} ${H}`} role="img" aria-label="Coût selon le seuil" onMouseLeave={() => setSurvol(null)}>
          <Axes
            xs={[0, 0.25, 0.5, 0.75, 1].map((f) => ({ v: f, x: X(f * max), t: enCout ? `${fr(Math.round((f * max) / 1000))} k€` : `${fr(Math.round(f * max))} m³` }))}
            ys={[0, 0.25, 0.5, 0.75, 1].map((v) => ({ v, y: Y(v), t: `${v * 100} %` }))}
            titreX={enCout ? 'Coût d’évacuation estimé' : 'Volume à excaver'}
            titreY="Part de la masse retirée"
          />
          <path d={tries.map((q, k) => `${k ? 'L' : 'M'}${X(vx(q)).toFixed(1)},${Y(q.partMasse).toFixed(1)}`).join('')} fill="none" stroke={SERIES[0]} strokeWidth={2} />
          {tries.map((q, k) => {
            const choisi = seuil !== null && Math.abs(q.seuil - seuil) < 1e-9
            return (
              <g key={q.seuil} onMouseEnter={() => setSurvol(k)}>
                <circle cx={X(vx(q))} cy={Y(q.partMasse)} r={12} fill="transparent" />
                <circle cx={X(vx(q))} cy={Y(q.partMasse)} r={choisi ? 6 : 4} fill={choisi ? 'var(--color-ink)' : SERIES[0]} stroke="var(--color-surface)" strokeWidth={2} />
                {(choisi || k === 0 || k === tries.length - 1) && (
                  <text
                    x={X(vx(q)) + (X(vx(q)) > L * 0.85 ? -8 : 8)}
                    y={Y(q.partMasse) + 16}
                    textAnchor={X(vx(q)) > L * 0.85 ? 'end' : 'start'}
                    className={`zs-etiquette${choisi ? ' zs-etiquette--forte' : ''}`}
                  >
                    {fr(q.seuil)}
                  </text>
                )}
              </g>
            )
          })}
        </svg>
        {p && (
          <Bulle x={X(vx(p))} y={Y(p.partMasse)}>
            <strong>
              Seuil {fr(p.seuil)} {unite}
            </strong>
            <br />
            {fr(Math.round(p.volume))} m³ ({pct(p.partVolume)} du volume)
            <br />
            {pct(p.partMasse)} de la masse retirée
            {enCout && (
              <>
                <br />
                {fr(Math.round(p.cout))} € estimés
              </>
            )}
          </Bulle>
        )}
      </div>
    </figure>
  )
}
