import { useId, useMemo, useState } from 'react'
import { rampe } from '../../lib/modele3d/couleurs'
import { fr } from '../../lib/modele3d/format'
import type { Bloc, Cadre, Maille } from '../../lib/zone-source/bilan'
import { FILIERES, ORDRE_FILIERES } from '../../lib/zone-source/filieres'
import { cheminSvg, type Pt } from '../../lib/zone-source/geometrie'

export type ModeCarte = 'concentration' | 'filiere'

interface Props {
  blocs: Bloc[]
  mailles: Maille[]
  cadre: Cadre
  tranches: number[]
  bornes: number[]
  seuil: number | null
  unite: string
  mode: ModeCarte
}

const LARGEUR = 600

/** Colour of a concentration: its range along the single-hue ramp. */
function couleurGamme(v: number, bornes: number[]): string {
  let i = 0
  for (let k = 0; k < bornes.length; k++) if (v >= bornes[k]) i = k
  return rampe(bornes.length > 1 ? i / (bornes.length - 1) : 0.5)
}

const tr = (de: number, a: number) => `${fr(de)}–${fr(a)} m`

/** The soil of one depth slice seen from above: Thiessen cells (or grid squares) and the concentrated zone. */
export default function Carte({ blocs, mailles, cadre, tranches, bornes, seuil, unite, mode }: Props) {
  const [tranche, setTranche] = useState(0)
  const [survol, setSurvol] = useState<number | null>(null)
  const motif = useId().replace(/:/g, '')
  const t = Math.min(tranche, Math.max(0, tranches.length - 2))

  const vue = useMemo(() => {
    const pts: Pt[] = [...cadre.contour.flat(), ...mailles.map((m) => [m.x, m.y] as Pt)]
    const xs = pts.map((p) => p[0])
    const ys = pts.map((p) => p[1])
    let [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
    const marge = Math.max(x1 - x0, y1 - y0) * 0.06 + 1
    ;[x0, x1, y0, y1] = [x0 - marge, x1 + marge, y0 - marge, y1 + marge]
    const echelle = LARGEUR / (x1 - x0)
    const hauteur = Math.min(560, (y1 - y0) * echelle)
    const e = Math.min(echelle, hauteur / (y1 - y0))
    const proj = (p: Pt): Pt => [(p[0] - x0) * e + (LARGEUR - (x1 - x0) * e) / 2, hauteur - (p[1] - y0) * e]
    // A round length for the scale bar, about a fifth of the width.
    const brute = (x1 - x0) / 5
    const p10 = 10 ** Math.floor(Math.log10(brute))
    const barre = [1, 2, 5, 10].map((m) => m * p10).reduce((a, b) => (Math.abs(b - brute) < Math.abs(a - brute) ? b : a))
    return { proj, hauteur, e, barre }
  }, [cadre, mailles])

  const dans = blocs.map((b, i) => ({ b, i })).filter((x) => x.b.tranche === t)
  const sondes = mailles.filter((m) => m.tranche === t)
  const autres = [...new Map(mailles.filter((m) => m.tranche !== t && !sondes.some((s) => s.cle === m.cle)).map((m) => [m.cle, m])).values()]
  const couleur = (b: Bloc) => (mode === 'filiere' ? FILIERES[b.filiere].couleur : couleurGamme(b.valeur, bornes))
  const forme = (b: Bloc, props: Record<string, unknown>) => {
    if ('emprise' in b.forme) return <path d={cheminSvg(b.forme.emprise, vue.proj)} fillRule="evenodd" {...props} />
    const [x, y] = vue.proj([b.forme.x - b.forme.cote / 2, b.forme.y + b.forme.cote / 2])
    const c = b.forme.cote * vue.e
    return <rect x={x} y={y} width={c + 0.3} height={c + 0.3} {...props} />
  }
  const enZone = (b: Bloc) => seuil !== null && b.valeur >= seuil
  const actif = survol !== null ? blocs[survol] : null
  const centre = actif ? (mailles[actif.maille] ? vue.proj([mailles[actif.maille].x, mailles[actif.maille].y]) : null) : null
  const volumeTranche = dans.reduce((s, x) => s + x.b.volume, 0)
  const volumeZone = dans.filter((x) => enZone(x.b)).reduce((s, x) => s + x.b.volume, 0)

  return (
    <div className="zs-carte">
      <div className="zs-onglets" role="tablist" aria-label="Tranches de profondeur">
        {tranches.slice(0, -1).map((de, k) => (
          <button key={k} type="button" role="tab" aria-selected={k === t} className={`zs-onglet${k === t ? ' zs-onglet--actif' : ''}`} onClick={() => setTranche(k)}>
            {tr(de, tranches[k + 1])}
          </button>
        ))}
      </div>
      <p className="st-note">
        {sondes.length} sondage(s) dans la tranche · {fr(Math.round(volumeTranche))} m³ caractérisés
        {seuil !== null && ` · ${fr(Math.round(volumeZone))} m³ au-dessus du seuil de ${fr(seuil)} ${unite}`}
      </p>
      <div className="zs-graphique__cadre">
        <svg viewBox={`0 0 ${LARGEUR} ${vue.hauteur + 28}`} role="img" aria-label={`Carte de la tranche ${tr(tranches[t], tranches[t + 1])}`} onMouseLeave={() => setSurvol(null)}>
          <defs>
            <pattern id={motif} width={7} height={7} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
              <line x1={0} y1={0} x2={0} y2={7} stroke="#0d2421" strokeWidth={1.6} strokeOpacity={0.55} />
            </pattern>
          </defs>
          {dans.map(({ b, i }) => (
            <g key={i} onMouseEnter={() => setSurvol(i)}>
              {forme(b, { fill: couleur(b), stroke: 'emprise' in b.forme ? 'var(--color-surface)' : 'none', strokeWidth: 1.5 })}
            </g>
          ))}
          {dans
            .filter(({ b }) => enZone(b))
            .map(({ b, i }) => (
              <g key={`z${i}`} pointerEvents="none">
                {forme(b, { fill: `url(#${motif})`, stroke: 'emprise' in b.forme ? '#0d2421' : 'none', strokeWidth: 2 })}
              </g>
            ))}
          {actif && actif.tranche === t && <g pointerEvents="none">{forme(actif, { fill: 'none', stroke: '#0d2421', strokeWidth: 2.5 })}</g>}
          {cadre.contour.map((a, k) => (
            <path key={k} d={a.map((p, j) => `${j ? 'L' : 'M'}${vue.proj(p).join(' ')}`).join('') + 'Z'} fill="none" stroke="#0d2421" strokeWidth={1.5} strokeDasharray="6 4" pointerEvents="none" />
          ))}
          {autres.map((m) => {
            const [x, y] = vue.proj([m.x, m.y])
            return <circle key={`a${m.cle}`} cx={x} cy={y} r={3} fill="var(--color-surface)" stroke="#4f625f" strokeWidth={1.2} pointerEvents="none" />
          })}
          {sondes.map((m) => {
            const [x, y] = vue.proj([m.x, m.y])
            return (
              <g key={m.cle} pointerEvents="none">
                <circle cx={x} cy={y} r={4} fill="#0d2421" stroke="var(--color-surface)" strokeWidth={1.5} />
                <text x={x + 6} y={y - 5} className="zs-etiquette zs-etiquette--carte">
                  {m.forage}
                </text>
              </g>
            )
          })}
          <g transform={`translate(12 ${vue.hauteur + 14})`}>
            <line x1={0} x2={vue.barre * vue.e} y1={0} y2={0} stroke="#0d2421" strokeWidth={2} />
            <line x1={0} x2={0} y1={-4} y2={4} stroke="#0d2421" strokeWidth={2} />
            <line x1={vue.barre * vue.e} x2={vue.barre * vue.e} y1={-4} y2={4} stroke="#0d2421" strokeWidth={2} />
            <text x={vue.barre * vue.e + 6} y={4} className="zs-etiquette">
              {fr(vue.barre)} m
            </text>
          </g>
          <text x={LARGEUR - 14} y={vue.hauteur + 18} textAnchor="end" className="zs-etiquette">
            N ↑
          </text>
        </svg>
        {actif && centre && (
          <div className="zs-bulle" style={{ left: `${(centre[0] / LARGEUR) * 100}%`, top: `${(centre[1] / (vue.hauteur + 28)) * 100}%`, transform: centre[0] > LARGEUR * 0.6 ? 'translate(calc(-100% - 10px), -50%)' : 'translate(10px, -50%)' }}>
            <strong>{mailles[actif.maille]?.forage}</strong> · {tr(tranches[actif.tranche], tranches[actif.tranche + 1])}
            <br />
            {fr(actif.valeur)} {unite}
            {'emprise' in actif.forme ? '' : ' (interpolé)'}
            <br />
            {FILIERES[actif.filiere].libelle}
            <br />
            {'emprise' in actif.forme ? `${fr(Math.round(actif.aire))} m² · ${fr(Math.round(actif.volume))} m³` : `maille de ${fr(actif.forme.cote)} m`}
          </div>
        )}
      </div>
      <div className="zs-legende zs-legende--carte">
        {mode === 'filiere'
          ? ORDRE_FILIERES.filter((f) => dans.some((x) => x.b.filiere === f)).map((f) => (
              <span key={f}>
                <i style={{ background: FILIERES[f].couleur }} /> {FILIERES[f].court}
              </span>
            ))
          : bornes.map((b, k) => (
              <span key={b}>
                <i style={{ background: rampe(bornes.length > 1 ? k / (bornes.length - 1) : 0.5) }} /> {k + 1 < bornes.length ? `${fr(b)}–${fr(bornes[k + 1])}` : `≥ ${fr(b)}`}
              </span>
            ))}
        {seuil !== null && (
          <span>
            <svg width={18} height={12} aria-hidden="true">
              <rect width={18} height={12} fill={`url(#${motif})`} stroke="#0d2421" strokeWidth={1.5} />
            </svg>{' '}
            pollution concentrée (≥ {fr(seuil)})
          </span>
        )}
        <span>
          <svg width={18} height={12} aria-hidden="true">
            <line x1={0} x2={18} y1={6} y2={6} stroke="#0d2421" strokeWidth={1.5} strokeDasharray="4 3" />
          </svg>{' '}
          {cadre.origine === 'parcelles' ? 'parcelles du site' : 'emprise des sondages'}
        </span>
        <span>
          <svg width={12} height={12} aria-hidden="true">
            <circle cx={6} cy={6} r={3.5} fill="#0d2421" />
          </svg>{' '}
          sondage analysé dans la tranche
        </span>
      </div>
    </div>
  )
}
