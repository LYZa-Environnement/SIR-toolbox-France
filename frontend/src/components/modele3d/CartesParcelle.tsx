import { useMemo, useRef } from 'react'
import { telechargerBlob } from '../../lib/fichiers'
import { jourIso } from '../../lib/format'
import { COULEUR_NQ, couleurChamp, couleurValeur, RAMPE, type Echelle } from '../../lib/modele3d/couleurs'
import { fr } from '../../lib/modele3d/format'
import { pasRond } from '../../lib/modele3d/interpolation'
import { CLASSES_CONCENTRATION, type ClasseConcentration } from '../../lib/modele3d/modele'
import { emprise, ESTIME, NON_ESTIME, type CarteParcelle, type Isoconcentration } from '../../lib/modele3d/parcelle'
import type { Compose } from '../../lib/suivi/modele'

const COULEUR_NON_ESTIME = '#e4e8e6'
const TRAITS: Record<Isoconcentration['role'], { couleur: string; epaisseur: number; tirets?: string; libelle: string }> = {
  demi: { couleur: '#3d3a35', epaisseur: 1.3, tirets: '5 3', libelle: 'moitié de la valeur de comparaison' },
  reference: { couleur: '#0d2421', epaisseur: 2.2, libelle: 'valeur de comparaison' },
  dix: { couleur: '#7a1712', epaisseur: 1.4, libelle: '10 × la valeur de comparaison' },
  decade: { couleur: '#0d2421', epaisseur: 1, tirets: '4 3', libelle: 'puissances de dix' },
}

interface Props {
  cartes: CarteParcelle[]
  composes: Compose[]
  echelles: Record<string, Echelle>
  /** Rings of the parcel(s) mapped, local coordinates. */
  anneaux: [number, number][][]
  /** Label of the parcel(s) and of the date. */
  parcelle: string
  date: string
}

const surface = (a: number) => (a >= 10000 ? `${fr(Math.round(a / 100) / 100)} ha` : `${fr(Math.round(a))} m²`)
const part = (a: number, b: number) => (b > 0 ? `${Math.round((100 * a) / b)} %` : '–')

/** Maps of the concentrations interpolated over the parcel, one per compound. */
export default function CartesParcelle({ cartes, composes, echelles, anneaux, parcelle, date }: Props) {
  const avecReference = cartes.some((c) => c.reference !== null && !c.lineaire)
  const sansReference = cartes.some((c) => c.reference === null || c.lineaire)
  const roles = [...new Set(cartes.flatMap((c) => c.isolignes.map((l) => l.role)))]
  return (
    <>
      <div className="m3d-cartes">
        {cartes.map((c) => {
          const k = composes.find((x) => x.cle === c.compose)
          return k && echelles[c.compose] ? <Carte key={c.compose} carte={c} compose={k} echelle={echelles[c.compose]} anneaux={anneaux} parcelle={parcelle} date={date} /> : null
        })}
      </div>
      <div className="m3d-cartes__legende">
        {avecReference && (
          <ul>
            {(Object.keys(CLASSES_CONCENTRATION) as ClasseConcentration[]).map((c) => (
              <li key={c}>
                <span className="m3d-pastille" style={{ background: CLASSES_CONCENTRATION[c].couleur }} aria-hidden="true" />
                {c === 'nq' ? 'Ouvrage : non quantifié (< LQ)' : CLASSES_CONCENTRATION[c].libelle}
              </li>
            ))}
          </ul>
        )}
        {sansReference && (
          <p>
            <span className="m3d-rampe m3d-rampe--courte" style={{ background: `linear-gradient(to right, ${RAMPE.join(', ')})` }} aria-hidden="true" /> sans valeur de comparaison : de la
            plus faible à la plus forte valeur mesurée (échelle logarithmique) ·{' '}
            <span className="m3d-pastille" style={{ background: COULEUR_NQ }} aria-hidden="true" /> non quantifié
          </p>
        )}
        <ul>
          <li>
            <span className="m3d-pastille" style={{ background: COULEUR_NON_ESTIME }} aria-hidden="true" />
            non estimé : au-delà de la portée des ouvrages (ou hors de l’aquifère)
          </li>
          {roles.map((r) => (
            <li key={r}>
              <svg width="26" height="8" aria-hidden="true">
                <line x1="1" x2="25" y1="4" y2="4" stroke={TRAITS[r].couleur} strokeWidth={TRAITS[r].epaisseur} strokeDasharray={TRAITS[r].tirets} />
              </svg>{' '}
              {TRAITS[r].libelle}
            </li>
          ))}
        </ul>
      </div>
    </>
  )
}

function Carte({ carte: c, compose, echelle, anneaux, parcelle, date }: { carte: CarteParcelle; compose: Compose; echelle: Echelle; anneaux: [number, number][][]; parcelle: string; date: string }) {
  const svg = useRef<SVGSVGElement>(null)
  // The parcel, and the wells around it within half its size: they shape the field at its edge.
  const p = emprise(anneaux)
  const taille = Math.max(p.xmax - p.xmin, p.ymax - p.ymin, 1)
  const proches = c.valeurs.filter((v) => v.x >= p.xmin - taille / 2 && v.x <= p.xmax + taille / 2 && v.y >= p.ymin - taille / 2 && v.y <= p.ymax + taille / 2)
  const e = {
    xmin: Math.min(p.xmin, ...proches.map((v) => v.x)),
    xmax: Math.max(p.xmax, ...proches.map((v) => v.x)),
    ymin: Math.min(p.ymin, ...proches.map((v) => v.y)),
    ymax: Math.max(p.ymax, ...proches.map((v) => v.y)),
  }
  const cote = Math.max(e.xmax - e.xmin, e.ymax - e.ymin, 1)
  const marge = cote * 0.07
  const f = { xmin: e.xmin - marge, xmax: e.xmax + marge * 2.2, ymin: e.ymin - marge, ymax: e.ymax + marge }
  const L = f.xmax - f.xmin
  const H = f.ymax - f.ymin
  const texte = cote / 34
  // Top band for the title, bottom band for the scale bar: the image exported stands on its own.
  const entete = texte * 2
  const bande = cote * 0.09
  const total = entete + H + bande
  const X = (x: number) => x - f.xmin
  const Y = (y: number) => entete + f.ymax - y
  // A screen pixel at the usual width of a map, in metres: the lines keep their weight in the exported image.
  const u = L / 420
  const g = c.grille

  // The field as an image: one pixel per node, north up.
  const image = useMemo(() => {
    if (typeof document === 'undefined') return null
    const canvas = document.createElement('canvas')
    canvas.width = g.nx
    canvas.height = g.ny
    const ctx = canvas.getContext('2d')
    if (!ctx) return null
    const img = ctx.createImageData(g.nx, g.ny)
    const rgb = (h: string) => [1, 3, 5].map((i) => Number.parseInt(h.slice(i, i + 2), 16))
    for (let j = 0; j < g.ny; j++)
      for (let i = 0; i < g.nx; i++) {
        const q = j * g.nx + i
        const p = ((g.ny - 1 - j) * g.nx + i) * 4
        const couleur = c.etat[q] === ESTIME ? couleurChamp(c.champ[q], echelle) : c.etat[q] === NON_ESTIME ? COULEUR_NON_ESTIME : null
        if (!couleur) continue
        const [r, v, b] = rgb(couleur)
        img.data.set([r, v, b, 255], p)
      }
    ctx.putImageData(img, 0, 0)
    return canvas.toDataURL('image/png')
  }, [c, echelle, g])

  const chemin = anneaux.map((a) => a.map(([x, y], i) => `${i ? 'L' : 'M'}${X(x).toFixed(2)},${Y(y).toFixed(2)}`).join(' ') + ' Z').join(' ')
  const idClip = `m3d-clip-${c.compose.replace(/[^a-z0-9]/gi, '')}`
  const echelleBarre = pasRond(L / 4)
  const visibles = proches
  const horsCarte = c.valeurs.length - visibles.length
  const unite = compose.unite

  async function exporter() {
    const el = svg.current
    if (!el) return
    const largeur = 1600
    const hauteur = Math.round((largeur * total) / L)
    const source = new XMLSerializer().serializeToString(el)
    const url = URL.createObjectURL(new Blob([source], { type: 'image/svg+xml;charset=utf-8' }))
    try {
      const img = new Image()
      await new Promise<void>((ok, ko) => {
        img.onload = () => ok()
        img.onerror = () => ko(new Error('image'))
        img.src = url
      })
      const canvas = document.createElement('canvas')
      canvas.width = largeur
      canvas.height = hauteur
      const ctx = canvas.getContext('2d')!
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(0, 0, largeur, hauteur)
      ctx.drawImage(img, 0, 0, largeur, hauteur)
      const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, 'image/png'))
      if (blob) telechargerBlob(blob, `Carte ${compose.nom} ${date || jourIso()}.png`.replace(/[\\/:*?"<>|]/g, '-'))
    } finally {
      URL.revokeObjectURL(url)
    }
  }

  return (
    <figure className="m3d-carte">
      <svg ref={svg} xmlns="http://www.w3.org/2000/svg" viewBox={`0 0 ${L} ${total}`} role="img" aria-label={`Concentrations interpolées de ${compose.nom} sur ${parcelle}, ${date}, nord en haut`}>
        <rect x={0} y={0} width={L} height={total} fill="#ffffff" />
        <text x={texte * 0.5} y={texte * 1.3} fontSize={texte * 1.05} fontFamily="Figtree, Arial, sans-serif" fill="#0d2421">
          <tspan fontWeight="700">{compose.nom}</tspan> · {date} · {parcelle}
        </text>
        <defs>
          <clipPath id={idClip}>
            <path d={chemin} clipRule="evenodd" />
          </clipPath>
        </defs>
        {image && (
          <image
            href={image}
            x={X(g.x0 - g.dx / 2)}
            y={Y(g.y0 + (g.ny - 1) * g.dy + g.dy / 2)}
            width={g.nx * g.dx}
            height={g.ny * g.dy}
            preserveAspectRatio="none"
            clipPath={`url(#${idClip})`}
          />
        )}
        {c.isolignes.map((l) => (
          <path
            key={l.role + l.valeur}
            d={l.segments.map(([x1, y1, x2, y2]) => `M${X(x1).toFixed(2)},${Y(y1).toFixed(2)}L${X(x2).toFixed(2)},${Y(y2).toFixed(2)}`).join('')}
            fill="none"
            stroke={TRAITS[l.role].couleur}
            strokeWidth={TRAITS[l.role].epaisseur * u}
            strokeDasharray={TRAITS[l.role].tirets?.split(' ').map((d) => Number(d) * u).join(' ')}
            clipPath={`url(#${idClip})`}
          />
        ))}
        <path d={chemin} fill="none" stroke="#0d2421" strokeWidth={1.6 * u} fillRule="evenodd" />
        {visibles.map((v) => (
          <g key={v.cle}>
            <circle cx={X(v.x)} cy={Y(v.y)} r={texte * 0.5} fill="#ffffff" stroke="#0d2421" strokeWidth={1.2 * u} />
            <circle cx={X(v.x)} cy={Y(v.y)} r={texte * 0.3} fill={couleurValeur(v.resultat.valeur, v.resultat.inferieur, echelle)} />
            <text x={X(v.x) + texte * 0.6} y={Y(v.y) - texte * 0.35} fontSize={texte} fontFamily="Figtree, Arial, sans-serif" fill="#0d2421" stroke="#ffffff" strokeWidth={texte * 0.18} paintOrder="stroke">
              {v.nom} {v.resultat.brut}
            </text>
          </g>
        ))}
        {/* North arrow, top right. */}
        <g transform={`translate(${L - texte * 1.6}, ${entete + texte * 1.2})`}>
          <path d={`M0,${-texte * 0.9} L${texte * 0.45},${texte * 0.5} L0,${texte * 0.2} L${-texte * 0.45},${texte * 0.5} Z`} fill="#0d2421" />
          <text y={texte * 1.6} fontSize={texte * 0.9} textAnchor="middle" fontFamily="Figtree, Arial, sans-serif" fill="#0d2421">
            N
          </text>
        </g>
        {/* Scale bar, bottom left. */}
        <g transform={`translate(${texte}, ${entete + H + bande * 0.45})`}>
          <rect width={echelleBarre} height={texte * 0.28} fill="#0d2421" />
          <text y={-texte * 0.3} fontSize={texte * 0.85} fontFamily="Figtree, Arial, sans-serif" fill="#0d2421">
            {fr(echelleBarre)} m
          </text>
        </g>
        <text x={L - texte * 0.5} y={entete + H + bande * 0.75} fontSize={texte * 0.7} textAnchor="end" fontFamily="Figtree, Arial, sans-serif" fill="#4f625f">
          {compose.nom} ({unite}) · interpolé, indicatif
        </text>
      </svg>
      <p className="st-note m3d-carte__chiffres">
        Parcelle : {surface(c.aireParcelle)} · estimée sur {surface(c.aireEstimee)} ({part(c.aireEstimee, c.aireParcelle)})
        {c.aireDepasse !== null && c.reference !== null && (
          <>
            {' '}
            · au-dessus de {fr(c.reference)} {unite} : <strong>{surface(c.aireDepasse)}</strong> ({part(c.aireDepasse, c.aireEstimee)} de la surface estimée)
          </>
        )}
        {c.max !== null && (
          <>
            {' '}
            · estimé de {fr(c.min)} à {fr(c.max)} {unite}
          </>
        )}
        {horsCarte > 0 ? ` · ${horsCarte} ouvrage${horsCarte > 1 ? 's' : ''} hors de la carte pris en compte` : ''}
      </p>
      <button type="button" className="btn btn--ghost btn--petit" onClick={() => void exporter()}>
        Image PNG
      </button>
    </figure>
  )
}
