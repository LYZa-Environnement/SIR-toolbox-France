import { etape } from '../../lib/diagnostic'
import type { Panache3D } from '../../lib/modele3d/panache3d'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import type { Batiment } from '../../lib/modele3d/cibles'
import type { Proposition, SegmentBord } from '../../lib/modele3d/delimitation'
import type { VolumesFilieres } from '../../lib/modele3d/filieres'
import type { Enveloppe, Modele, Nappe } from '../../lib/modele3d/modele'
// The scene (three.js, the heaviest part of the page) is loaded when the view is shown: types only here.
import type { Colonne, Couches, Coupe, Isoligne, MarqueurEaux, MarqueurGaz, MarqueurSol, Mesure, Outil, Rendu3D, Selection } from './rendu'

interface Props {
  modele: Modele
  exageration: number
  couches: Couches
  /** Lithology classes or formations shown (null: all). */
  classes: Set<string> | null
  ecart: number
  /** Boreholes and wells shown (null: all). */
  points: Set<string> | null
  coupe: Coupe
  fond: string | null
  opaciteSol: number
  nappe: Nappe | null
  couleursNappe: (string | null)[] | null
  marqueursEaux: MarqueurEaux[]
  isolignes: Isoligne[]
  echantillons: MarqueurSol[]
  enveloppe: Enveloppe | null
  /** Groundwater plume in depth (blocks). */
  panache3d?: Panache3D | null
  filieres: VolumesFilieres | null
  pid: { cle: string; index: number; de: number; a: number; couleur: string }[]
  observations: { cle: string; index: number; z: number }[]
  gaz: MarqueurGaz[]
  /** Edge of the sampled wells and proposed wells (delineation of the plume), or null. */
  delimitation: { bord: SegmentBord[]; propositions: Proposition[] } | null
  batiments: Batiment[]
  /** Buildings of the site (see-through), the others opaque. */
  batimentSurSite: (b: Batiment) => boolean
  /** Neighbouring buildings raised to their height, or flat footprints. */
  voisinsEnVolume: boolean
  coursDEau: [number, number][][]
  libelles: Map<string, string[]>
  selection: Selection | null
  outil: Outil
  virtuel: Colonne | null
  surSelection: (s: Selection | null) => void
  texteSurvol: (s: Selection) => string
  surSol: (x: number, y: number) => void
  surMesure: (m: Mesure | null) => void
  surFond: (etat: 'ok' | 'erreur') => void
  /** The scene, for the view buttons and the image export. */
  surRendu: (r: Rendu3D | null) => void
  children?: ReactNode
}

/**
 * The 3D view: a three.js scene (rendu.ts) kept in step with the page's
 * state, one effect per setting, every one applied again on a new model.
 */
export default function Vue3D(p: Props) {
  const [rendu, setRendu] = useState<Rendu3D | null>(null)
  const [erreur, setErreur] = useState<string | null>(null)
  // Latest callbacks, read by the scene's event handlers.
  const rappels = useRef({ surSelection: p.surSelection, texteSurvol: p.texteSurvol, surFond: p.surFond, surSol: p.surSol, surMesure: p.surMesure })
  useEffect(() => {
    rappels.current = { surSelection: p.surSelection, texteSurvol: p.texteSurvol, surFond: p.surFond, surSol: p.surSol, surMesure: p.surMesure }
  })

  // The scene lives as long as its element (a ref callback with its cleanup).
  const { surRendu } = p
  const monter = useCallback(
    (conteneur: HTMLDivElement | null) => {
      if (!conteneur) return
      let r: Rendu3D | null = null
      let annule = false
      import('./rendu')
        .then(({ Rendu3D: Scene }) => {
          if (annule) return
          try {
            r = new Scene(conteneur, {
              surSelection: (s) => rappels.current.surSelection(s),
              texteSurvol: (s) => rappels.current.texteSurvol(s),
              surSol: (x, y) => rappels.current.surSol(x, y),
              surMesure: (m) => rappels.current.surMesure(m),
            })
          } catch (e) {
            setErreur(`La vue 3D ne peut pas s'afficher sur ce poste (WebGL indisponible : ${(e as Error).message}). Essayez Edge ou Chrome à jour, accélération matérielle activée.`)
            return
          }
          setRendu(r)
          surRendu(r)
        })
        .catch((e: unknown) => !annule && setErreur(`La vue 3D n’a pas pu être chargée (${e instanceof Error ? e.message : String(e)}). Rechargez la page.`))
      return () => {
        annule = true
        if (!r) return
        surRendu(null)
        r.detruire()
        setRendu(null)
      }
    },
    [surRendu],
  )

  const { modele, exageration } = p
  useEffect(() => {
    if (rendu) etape('scène 3D : construction', () => rendu.charger(modele, exageration))
    // The exaggeration has its own effect: a change does not rebuild the scene.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rendu, modele])
  useEffect(() => rendu?.exageration(exageration), [rendu, exageration])
  useEffect(() => rendu?.couches(p.couches), [rendu, modele, p.couches])
  useEffect(() => rendu?.classes(p.classes), [rendu, modele, p.classes])
  useEffect(() => rendu?.coupe(p.coupe), [rendu, modele, p.coupe])
  useEffect(() => rendu?.eclate(p.ecart), [rendu, modele, p.ecart, p.classes, p.coupe])
  useEffect(() => rendu?.sol(p.opaciteSol), [rendu, modele, p.opaciteSol])
  useEffect(() => {
    if (!rendu) return
    rendu.fond(
      p.fond,
      () => rappels.current.surFond('erreur'),
      () => rappels.current.surFond('ok'),
    )
  }, [rendu, modele, p.fond])
  useEffect(() => { if (rendu) etape('scène 3D : nappe', () => rendu.nappe(p.nappe, p.couleursNappe, p.marqueursEaux)) }, [rendu, modele, p.nappe, p.couleursNappe, p.marqueursEaux])
  useEffect(() => { if (rendu) etape('scène 3D : isolignes', () => rendu.isolignes(p.isolignes)) }, [rendu, modele, p.isolignes])
  useEffect(() => { if (rendu) etape('scène 3D : échantillons de sol', () => rendu.echantillons(p.echantillons)) }, [rendu, modele, p.echantillons])
  useEffect(() => { if (rendu) etape('scène 3D : enveloppe', () => rendu.enveloppe(p.enveloppe)) }, [rendu, modele, p.enveloppe])
  useEffect(() => { if (rendu) etape('scène 3D : panache en volume', () => rendu.panache3d(p.panache3d ?? null)) }, [rendu, modele, p.panache3d])
  useEffect(() => { if (rendu) etape('scène 3D : filières', () => rendu.filieres(p.filieres)) }, [rendu, modele, p.filieres])
  useEffect(() => rendu?.pid(p.pid), [rendu, modele, p.pid])
  useEffect(() => rendu?.observations(p.observations), [rendu, modele, p.observations])
  useEffect(() => rendu?.gaz(p.gaz), [rendu, modele, p.gaz])
  useEffect(() => { if (rendu) etape('scène 3D : délimitation', () => rendu.delimitation(p.delimitation)) }, [rendu, modele, p.delimitation])
  useEffect(() => { if (rendu) etape('scène 3D : bâtiments', () => rendu.batiments(p.batiments, p.batimentSurSite, p.voisinsEnVolume)) }, [rendu, modele, p.batiments, p.batimentSurSite, p.voisinsEnVolume])
  useEffect(() => { if (rendu) etape('scène 3D : cours d’eau', () => rendu.coursDEau(p.coursDEau)) }, [rendu, modele, p.coursDEau])
  useEffect(() => { if (rendu) etape('scène 3D : libellés', () => rendu.libelles(p.libelles)) }, [rendu, modele, p.libelles])
  // After the markers: the visibility of each borehole applies to them too.
  useEffect(() => { if (rendu) etape('scène 3D : visibilité des points', () => rendu.points(p.points)) }, [rendu, modele, p.points, p.marqueursEaux, p.echantillons, p.observations, p.gaz, p.pid])
  // After the buildings, which a rebuild would leave without their highlight.
  useEffect(() => rendu?.selectionner(p.selection), [rendu, modele, p.selection, p.batiments, p.batimentSurSite, p.voisinsEnVolume])
  useEffect(() => rendu?.choisirOutil(p.outil), [rendu, p.outil])
  useEffect(() => rendu?.forageVirtuel(p.virtuel), [rendu, modele, p.virtuel, exageration])

  return (
    <div className="m3d-vue" ref={monter}>
      {erreur && (
        <p role="alert" className="alerte m3d-vue__erreur">
          {erreur}
        </p>
      )}
      {!erreur && !rendu && (
        <p className="m3d-vue__chargement" aria-live="polite">
          Chargement de la vue 3D…
        </p>
      )}
      {p.children}
    </div>
  )
}
