import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { cadreCartes, carteSvg, hauteurCarte, legendeCartes, plancheSvg, titreCarte, type CartePanache } from '../../lib/modele3d/cartes2d'
import type { Echelle } from '../../lib/modele3d/couleurs'
import { fr } from '../../lib/modele3d/format'
import { LIBELLES_METHODE } from '../../lib/modele3d/krigeage'
import type { Modele } from '../../lib/modele3d/modele'
import { telechargerBlob } from '../../lib/fichiers'
import { svgEnPng } from '../../lib/suivi/graphique'
import type { Compose } from '../../lib/suivi/modele'
import { nomFichier } from '../../lib/suivi/ui'
import Frise, { type Etape } from './Frise'

/** Width of the exported map; the one on screen is drawn smaller, then enlarged, for its labels to be read. */
const LARGEUR = 1000
const LARGEUR_ECRAN = 640

/** The ground image as a data URL, which an exported image can hold; null when its server does not allow it. */
async function fondEmbarque(url: string | null): Promise<string | null> {
  if (!url) return null
  try {
    const r = await fetch(url)
    if (!r.ok) return null
    const blob = await r.blob()
    return await new Promise((ok, ko) => {
      const l = new FileReader()
      l.onload = () => ok(l.result as string)
      l.onerror = () => ko(l.error)
      l.readAsDataURL(blob)
    })
  } catch {
    return null
  }
}

/**
 * The plume in plan: the map of one campaign with the timeline that plays
 * them, then every campaign side by side — one extent, one colour scale.
 */
export default function VuePlan(p: {
  modele: Modele
  composes: Compose[]
  compose: Compose | null
  surCompose: (cle: string) => void
  cartes: CartePanache[] | null
  enCours: boolean
  erreur: string | null
  echelle: Echelle | null
  /** Campaign of the date shown (else the latest one before it). */
  campagne: string | null
  surCampagne: (id: string) => void
  etapes: (Etape & { campagne: string | null })[]
  marques: Parameters<typeof Frise>[0]['marques']
  fond: string | null
  isopiezes: boolean
  surIsopiezes: (v: boolean) => void
  surPoint: (cle: string) => void
  dossier: string
  children?: ReactNode
}) {
  const { modele, cartes, echelle, compose, campagne, surCampagne } = p
  const [export_, setExport] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  // Only the campaigns that have a map: the timeline does not stop on water levels alone.
  const etapes = useMemo(() => p.etapes.filter((e) => e.campagne && cartes?.some((c) => c.campagne === e.campagne)), [p.etapes, cartes])
  // The campaign shown, else the latest map up to it.
  const index = useMemo(() => {
    const exacte = etapes.findIndex((e) => e.campagne === campagne)
    if (exacte >= 0) return exacte
    const t = p.etapes.find((e) => e.campagne === campagne)?.t ?? Infinity
    return Math.max(0, etapes.filter((e) => (e.t ?? 0) <= t).length - 1)
  }, [etapes, p.etapes, campagne])
  const carte = cartes?.find((c) => c.campagne === etapes[index]?.campagne) ?? null
  // The date of the page follows the map shown: the well's sheet reads the same campaign.
  const affichee = carte?.campagne ?? null
  useEffect(() => {
    if (affichee && affichee !== campagne) surCampagne(affichee)
  }, [affichee, campagne, surCampagne])

  const cadre = useMemo(() => (cartes?.length ? cadreCartes(modele, cartes) : null), [modele, cartes])
  const unite = compose?.unite ?? ''
  const commun = useMemo(() => (cadre && echelle ? { modele, cadre, echelle, unite, isopiezes: p.isopiezes } : null), [modele, cadre, echelle, unite, p.isopiezes])
  const svg = useMemo(() => (commun && carte ? carteSvg({ ...commun, carte, largeur: LARGEUR_ECRAN, detail: true, fond: p.fond }) : ''), [commun, carte, p.fond])
  const vignettes = useMemo(() => (commun && cartes ? cartes.map((c) => ({ c, svg: carteSvg({ ...commun, carte: c, largeur: 300, detail: false }) })) : []), [commun, cartes])
  const legende = echelle ? legendeCartes(echelle, unite) : []

  async function exporter(quoi: 'carte' | 'planche') {
    if (!commun || !carte || !cartes || !compose || !echelle) return
    setExport(true)
    setMessage(null)
    try {
      const fond = await fondEmbarque(p.fond)
      if (p.fond && !fond) setMessage('Le fond de carte n’a pas pu être repris dans l’image : son serveur ne l’autorise pas ou ne répond pas.')
      const ref = echelle.reference && !echelle.lineaire ? `, valeur de référence ${fr(echelle.reference)} ${unite}` : ''
      // One map: the same sheet with a single, detailed map.
      const r =
        quoi === 'planche'
          ? plancheSvg({ ...commun, fond, cartes, legende, titre: `${[p.dossier, compose.nom].filter(Boolean).join(' · ')}${ref}` })
          : { svg: carteSvg({ ...commun, carte, fond, largeur: LARGEUR, detail: true, titre: `${compose.nom} · ${titreCarte(carte)}${ref}`, legende }), largeur: LARGEUR, hauteur: hauteurCarte(commun.cadre, LARGEUR) + 64 }
      const png = await svgEnPng(r.svg, r.largeur, r.hauteur, 2)
      const nom = quoi === 'planche' ? `Cartes ${compose.nom} - toutes campagnes` : `Carte ${compose.nom} ${carte.date}`
      telechargerBlob(await (await fetch(png)).blob(), `${nomFichier(nom)}.png`)
    } catch (e) {
      setMessage(`L’image n’a pas pu être produite : ${(e as Error).message}`)
    } finally {
      setExport(false)
    }
  }

  return (
    <div className="m2d">
      <div className="st-commandes">
        <label className="champ">
          Composé
          <select value={compose?.cle ?? ''} onChange={(e) => p.surCompose(e.target.value)}>
            {!compose && <option value="">choisir…</option>}
            {[...new Set(p.composes.map((c) => c.famille))].map((f) => (
              <optgroup key={f || '—'} label={f || 'Sans famille'}>
                {p.composes
                  .filter((c) => c.famille === f)
                  .map((c) => (
                    <option key={c.cle} value={c.cle}>
                      {c.nom}
                    </option>
                  ))}
              </optgroup>
            ))}
          </select>
        </label>
        <label className="st-coche">
          <input type="checkbox" checked={p.isopiezes} onChange={(e) => p.surIsopiezes(e.target.checked)} /> Isopièzes
        </label>
        <span className="m3d-barre__espace" />
        <button type="button" className="btn btn--petit" disabled={!carte || export_} onClick={() => void exporter('carte')}>
          Cette carte (PNG)
        </button>
        <button type="button" className="btn btn--petit" disabled={!carte || export_} onClick={() => void exporter('planche')}>
          Toutes les campagnes (PNG)
        </button>
      </div>
      {message && (
        <p role="alert" className="alerte">
          {message}
        </p>
      )}
      {p.erreur && (
        <p role="alert" className="alerte">
          Calcul des cartes : {p.erreur}
        </p>
      )}
      {!carte ? (
        <p className="st-note" aria-live="polite">
          {p.enCours ? 'Calcul des cartes de chaque campagne…' : compose ? 'Aucun résultat de ce composé sur des ouvrages placés.' : 'Choisissez un composé des eaux souterraines.'}
        </p>
      ) : (
        <>
          <p className="m2d__titre" aria-live="polite">
            <strong>
              {compose?.nom} · {titreCarte(carte)}
            </strong>
            {p.enCours && <span className="st-note"> · mise à jour…</span>}
          </p>
          <div className="m2d__carte">
            <div
              onClick={(e) => {
                const cle = (e.target as Element).closest('[data-cle]')?.getAttribute('data-cle')
                if (cle) p.surPoint(cle)
              }}
              dangerouslySetInnerHTML={{ __html: svg }}
            />
            {p.children}
          </div>
          <div className="st-legende">
            {legende.map((l) => (
              <span key={l.libelle} className="st-legende__item">
                <span className="m3d-pastille" style={{ background: l.couleur }} aria-hidden="true" /> {l.libelle}
              </span>
            ))}
            {echelle?.reference && !echelle.lineaire && (
              <span className="st-legende__item">
                <span className="m3d-trait" style={{ background: '#7a120c' }} aria-hidden="true" /> valeur de référence : {fr(echelle.reference)} {unite}
              </span>
            )}
          </div>
          {carte.n < 3 && <p className="st-note">Carte indicative : {carte.n} ouvrage{carte.n > 1 ? 's' : ''} seulement à cette campagne.</p>}
          <Frise etapes={etapes} index={index} surIndex={(i) => surCampagne(etapes[i].campagne!)} marques={p.marques} />
          {vignettes.length > 1 && (
            <>
              <h3 className="m2d__sous-titre">Toutes les campagnes</h3>
              <ul className="m2d__vignettes">
                {vignettes.map(({ c, svg: v }) => (
                  <li key={c.campagne}>
                    <button type="button" aria-pressed={c === carte} onClick={() => surCampagne(c.campagne)}>
                      <span>
                        {titreCarte(c)}
                        {c.n < 3 ? ` · ${c.n} ouvrage${c.n > 1 ? 's' : ''}` : ''}
                      </span>
                      <span aria-hidden="true" dangerouslySetInnerHTML={{ __html: v }} />
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
          <p className="st-note">
            Interpolation : {LIBELLES_METHODE[modele.methode].toLowerCase()}, la même que dans la vue 3D, entre les ouvrages prélevés à chaque campagne ; même emprise et mêmes couleurs partout. Ronds
            vides : ouvrages non prélevés ; un panache peut changer de forme parce que les ouvrages prélevés changent.
          </p>
        </>
      )}
    </div>
  )
}
