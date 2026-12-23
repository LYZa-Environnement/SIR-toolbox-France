import { useCallback, useEffect, useMemo, useState } from 'react'
import { useLocation } from 'react-router-dom'
import CarteInteractive, { type CoucheImage } from '../components/cartographie/CarteInteractive'
import '../components/cartographie/cartographie.css'
import Chapo from '../components/Chapo'
import { useCalcul } from '../components/modele3d/useCalcul'
import ZoneDepot from '../components/ZoneDepot'
import {
  cadrer,
  contour,
  defautsPlacement,
  grandeurAuto,
  camembertSvg,
  cartouches,
  carteSvg,
  COULEURS_PARTS,
  courbeSvg,
  denominateur,
  DIMENSIONS_COURBE,
  dimensionsCamembert,
  domaine,
  ECHELLES,
  empriseVue,
  FORMATS,
  MAX_PARTS,
  mppPour,
  nombre,
  placerVignettes,
  versFeuille,
  type Decalage,
  type Format,
  type ImageCarte,
  type Forme,
  type LigneLegende,
  type TrancheCarte,
  type OptionsCarte,
  type VignetteCarte,
  type Vue,
} from '../lib/cartographie/carte'
import {
  boitesParAnnee,
  memeUnite,
  camemberts,
  donneesCarto,
  facteursParts,
  famillesParts,
  groupesAxe,
  LIBELLES_AGREGAT,
  LIBELLES_MATRICE_CARTO,
  ordreDegradation,
  parametreParDefaut,
  principaux,
  seriesReunies,
  type Agregat,
  type DonneesCarto,
  type JeuCarto,
  type MatriceCarto,
  type ParametreCarto,
} from '../lib/cartographie/donnees'
import { enDonnees, ficheBss, FONDS, interrogerBss, SUPERPOSITIONS, urlCouche, type Emprise, type Fond, type OuvrageBss, type Superposition } from '../lib/cartographie/fonds'
import type { Repertoire } from '../lib/dossier/acces'
import type { PointDossier } from '../lib/dossier/points'
import { optionsGuidesDossier } from '../lib/dossier/reglages'
import { useDossier, usePointsDossier, useSynchroDossier } from '../lib/dossier/useSynchroDossier'
import { telechargerBlob } from '../lib/fichiers'
import { jourIso } from '../lib/format'
import { ringsOfGeometry, toLambert93 } from '../lib/geo'
import { lire as lireAuLoin } from '../lib/lecture/lire'
import { lireSourcesDossier } from '../lib/modele3d/dossier'
import { exemple } from '../lib/modele3d/exemple'
import type { Source } from '../lib/modele3d/types'
import { formatDate } from '../lib/suivi/dates'
import { svgEnPng } from '../lib/suivi/graphique'
import { nomFichier } from '../lib/suivi/ui'

const LIBELLES_FORME: Record<Forme, string> = { courbe: 'Courbe dans le temps', boites: 'Boxplot par année' }
type Mode = 'courbes' | 'camemberts'
type Axes = 'auto' | 'commun' | 'deux' | 'propre'
const LIBELLES_AXES: Record<Axes, string> = { auto: 'Automatique (un axe, ou deux si besoin)', commun: 'Le même pour tous', deux: 'Deux : fortes et faibles teneurs', propre: 'Propre à chaque point' }
interface Tranche {
  cle: string
  /** Slot of the palette, kept when another slice is removed. */
  couleur: number
}

interface Reglages {
  matrice: MatriceCarto | null
  mode: Mode
  /** Older dossiers: the only parameter drawn. */
  parametre?: Partial<Record<MatriceCarto, string>>
  /** Parameters of the curves; the first one gives the unit. */
  suivis: Partial<Record<MatriceCarto, Tranche[]>>
  tranches: Partial<Record<MatriceCarto, Tranche[]>>
  /** Campaigns left out, so that a new one is taken in by itself. */
  campagnesExclues: string[]
  pointsExclus: string[]
  agregat: Agregat
  /** Size of the charts (1: normal); null: the largest that fits. */
  grandeur: number | null
  forme: Forme
  axes: Axes
  /** Curves around the site, its parcels left free; the pies stay on their points. */
  autour: boolean
  log: boolean
  proportionnel: boolean
  format: Format
  fond: Fond
  couches: Record<Superposition, boolean>
  opaciteGeologie: number
  parcelle: boolean
  isopiezes: boolean
  nord: boolean
  echelle: boolean
  legende: boolean
  titre: string
  /** Charts moved by hand, by mode and point. */
  decalages: Record<string, Decalage>
  /** null: framed on the points. */
  vue: Vue | null
}

const DEFAUT: Reglages = {
  matrice: null,
  mode: 'courbes',
  suivis: {},
  tranches: {},
  campagnesExclues: [],
  pointsExclus: [],
  agregat: 'derniere',
  grandeur: null,
  forme: 'courbe',
  axes: 'auto',
  autour: true,
  log: false,
  proportionnel: true,
  format: 'paysage',
  fond: 'plan',
  couches: { geologie: false, cadastre: false, hydro: false, bss: false },
  opaciteGeologie: 0.5,
  parcelle: true,
  isopiezes: false,
  nord: true,
  echelle: true,
  legende: true,
  titre: '',
  decalages: {},
  vue: null,
}

const AUCUN_POINT: PointDossier[] = []
const AUCUNE: Source[] = []
const SANS_JEU: ParametreCarto[] = []
const pluriel = (n: number, mot: string) => `${n} ${mot}${n > 1 ? 's' : ''}`
const basculer = (l: string[], v: string) => (l.includes(v) ? l.filter((x) => x !== v) : [...l, v])

/** A value a moment after it stopped changing: the public maps are not asked at each step of a drag. */
function usePose<T>(v: T, ms: number): T {
  const [pose, setPose] = useState(v)
  useEffect(() => {
    const t = setTimeout(() => setPose(v), ms)
    return () => clearTimeout(t)
  }, [v, ms])
  return pose
}

function OptionsParametres({ parametres }: { parametres: ParametreCarto[] }) {
  const familles = [...new Set(parametres.map((p) => p.famille))]
  return familles.map((f) => (
    <optgroup key={f || '—'} label={f || 'Sans famille'}>
      {parametres
        .filter((p) => p.famille === f)
        .map((p) => (
          <option key={p.cle} value={p.cle}>
            {p.nom} ({p.unite}){p.quantifies ? '' : ' – jamais quantifié'}
          </option>
        ))}
    </optgroup>
  ))
}

export default function Cartographie() {
  const [fichiers, setFichiers] = useState<Source[]>([])
  const [avecExemple, setAvecExemple] = useState(false)
  const [reglages, setReglages] = useState<Reglages>(DEFAUT)
  const [chargement, setChargement] = useState(false)
  const [erreurs, setErreurs] = useState<string[]>([])
  const regler = useCallback(<K extends keyof Reglages>(k: K, v: Reglages[K]) => setReglages((r) => ({ ...r, [k]: v })), [])

  // ---- Data --------------------------------------------------------------------------------------
  const dossier = useDossier()
  const repertoire = dossier.etat === 'ouvert' ? dossier.dossier.repertoire : null
  const ficheDossier = dossier.etat === 'ouvert' ? dossier.dossier.fiche : null
  const etatPoints = usePointsDossier()
  const pointsDossier = etatPoints.etat === 'pret' ? etatPoints.points : AUCUN_POINT
  // Files chosen in "Analyser et exporter": for this visit only.
  const location = useLocation()
  const [jeuxChoisis, setJeuxChoisis] = useState<string[] | null>(() => (location.state as { jeux?: string[] } | null)?.jeux ?? null)
  const [lu, setLu] = useState<{ repertoire: Repertoire; sources: Source[]; erreurs: string[] } | null>(null)
  useEffect(() => {
    if (!repertoire) return
    let actif = true
    lireSourcesDossier(repertoire)
      .then((l) => actif && setLu({ repertoire, sources: l.sources, erreurs: l.erreurs }))
      .catch((e) => actif && setLu({ repertoire, sources: [], erreurs: [`Lecture du dossier impossible : ${(e as Error).message}`] }))
    return () => {
      actif = false
    }
  }, [repertoire])
  const luCourant = repertoire && lu?.repertoire === repertoire ? lu : null
  const sourcesDossier = luCourant?.sources ?? AUCUNE
  const sources = useMemo(() => {
    const choisis = jeuxChoisis && new Set(jeuxChoisis.map((id) => `dossier:jeu:${id}`))
    return [
      // The logs stay whatever the choice: they give coordinates.
      ...sourcesDossier.filter((s) => !choisis || !s.id.startsWith('dossier:jeu:') || choisis.has(s.id) || s.forages.length > 0),
      ...(avecExemple ? [exemple()] : []),
      ...fichiers,
    ]
  }, [sourcesDossier, jeuxChoisis, avecExemple, fichiers])

  const sauve = useMemo(() => ({ fichiers, avecExemple, reglages }), [fichiers, avecExemple, reglages])
  useSynchroDossier({
    outil: 'cartographie',
    version: 1,
    etat: sauve,
    estVide: !fichiers.length && !avecExemple && JSON.stringify(reglages) === JSON.stringify(DEFAUT),
    appliquer: (d) => {
      setFichiers(d.fichiers ?? [])
      setAvecExemple(!!d.avecExemple)
      setReglages({ ...DEFAUT, ...d.reglages, couches: { ...DEFAUT.couches, ...d.reglages?.couches } })
      setErreurs([])
    },
  })

  const argsDonnees = useMemo(() => (sources.length ? ([sources, pointsDossier] as const) : null), [sources, pointsDossier])
  const calcul = useCalcul('preparerDonnees', argsDonnees)
  const donnees = argsDonnees ? calcul.resultat : null
  const carto = useMemo<DonneesCarto | null>(() => (donnees ? donneesCarto(donnees, optionsGuidesDossier()) : null), [donnees])
  const matrices = useMemo(() => (['eau', 'sol', 'gaz'] as MatriceCarto[]).filter((m) => carto?.jeux[m]), [carto])
  const matrice = reglages.matrice && matrices.includes(reglages.matrice) ? reglages.matrice : (matrices[0] ?? null)
  const jeu: JeuCarto | null = (matrice && carto?.jeux[matrice]) || null

  const parcelles = useMemo<[number, number][][]>(() => {
    if (!carto?.georef) return []
    if (ficheDossier?.site?.emprise) return ringsOfGeometry(ficheDossier.site.emprise).map((a) => a.map(([lon, lat]) => toLambert93(lat, lon) as [number, number]))
    return donnees?.parcelles ?? []
  }, [carto, ficheDossier, donnees])

  // ---- What is shown -----------------------------------------------------------------------------
  const { mode, format, grandeur, fond, couches: choixCouches, opaciteGeologie, agregat, forme, axes, log, proportionnel, parcelle: avecParcelle, legende: avecLegende } = reglages
  const campagnes = useMemo(() => (jeu?.campagnes ?? []).filter((c) => !reglages.campagnesExclues.includes(c.id)), [jeu, reglages.campagnesExclues])
  const idsCampagnes = useMemo(() => new Set(campagnes.map((c) => c.id)), [campagnes])
  const points = useMemo(() => (jeu?.points ?? []).filter((p) => !reglages.pointsExclus.includes(p.cle)), [jeu, reglages.pointsExclus])
  const parametres = jeu?.parametres ?? SANS_JEU
  const choixSuivis = useMemo<Tranche[]>(() => {
    const connus = (matrice && reglages.suivis[matrice])?.filter((t) => parametres.some((p) => p.cle === t.cle))
    if (connus?.length) return connus
    const voulu = matrice && reglages.parametre?.[matrice]
    const p = parametres.find((x) => x.cle === voulu) ?? parametres.find((x) => jeu && x.cle === parametreParDefaut(jeu))
    return p ? [{ cle: p.cle, couleur: 0 }] : []
  }, [parametres, jeu, matrice, reglages.suivis, reglages.parametre])
  const setSuivis = (l: Tranche[]) => matrice && regler('suivis', { ...reglages.suivis, [matrice]: l })
  const parametresSuivis = useMemo(() => choixSuivis.map((t) => parametres.find((p) => p.cle === t.cle)!), [choixSuivis, parametres])
  // Drawn and listed from the parent compounds to the daughter products, in the unit of the first one chosen.
  const suivis = useMemo<TrancheCarte[]>(
    () => ordreDegradation(memeUnite(parametresSuivis).map(({ parametre: p }) => ({ nom: p.nom, parametre: p, couleur: choixSuivis.find((t) => t.cle === p.cle)!.couleur }))).map(({ parametre: p, couleur }) => ({ parametre: p, couleur })),
    [parametresSuivis, choixSuivis],
  )
  const parametre = suivis[0]?.parametre ?? null
  const plusieurs = suivis.length > 1
  /** The parameters that can be drawn with those chosen, `sauf` one that is replaced. */
  const ajoutables = (sauf?: string) => {
    const gardes = parametresSuivis.filter((p) => p.cle !== sauf)
    return parametres.filter((p) => !gardes.includes(p) && (!gardes.length || memeUnite([gardes[0], p]).length > 1))
  }
  const familles = useMemo(() => (jeu ? famillesParts(jeu) : []), [jeu])
  const tranches = useMemo(() => {
    if (!jeu || !matrice) return []
    const choix: Tranche[] = reglages.tranches[matrice] ?? (familles[0] !== undefined ? principaux(jeu, familles[0], 5).map((cle, couleur) => ({ cle, couleur })) : [])
    const vus = choix.flatMap((t) => {
      const p = parametres.find((x) => x.cle === t.cle)
      return p ? [{ nom: p.nom, parametre: p, couleur: t.couleur }] : []
    })
    // Slices and legend from the parent compounds to the daughter products.
    return ordreDegradation(vus).map(({ parametre: p, couleur }) => ({ parametre: p, couleur }))
  }, [jeu, matrice, familles, parametres, reglages.tranches])
  const setTranches = (l: Tranche[]) => matrice && regler('tranches', { ...reglages.tranches, [matrice]: l })
  const enTranches = () => tranches.map((t) => ({ cle: t.parametre.cle, couleur: t.couleur }))
  const unitePart = tranches[0]?.parametre.unite ?? ''
  const facteurs = useMemo(() => facteursParts(tranches.map((t) => t.parametre)), [tranches])
  const incompatibles = tranches.filter((t) => facteurs.get(t.parametre.cle) === null).map((t) => t.parametre)
  const sommes = tranches.filter((t) => t.parametre.somme && tranches.some((u) => u !== t && u.parametre.famille === t.parametre.famille)).map((t) => t.parametre.nom)

  const mesures = useMemo(() => (jeu ? seriesReunies(jeu, parametresSuivis, idsCampagnes) : new Map()) as ReturnType<typeof seriesReunies>, [jeu, parametresSuivis, idsCampagnes])
  const parts = useMemo(
    () =>
      jeu
        ? camemberts(
            jeu,
            tranches.map((t) => t.parametre),
            idsCampagnes,
            reglages.agregat,
          )
        : (new Map() as ReturnType<typeof camemberts>),
    [jeu, tranches, idsCampagnes, reglages.agregat],
  )

  // The curves of the points shown, and the vertical axis each one is drawn on.
  const courbes = useMemo(() => new Map(points.flatMap((p) => (mesures.get(p.cle)?.length ? [[p.cle, mesures.get(p.cle)!] as const] : []))), [points, mesures])
  const axeChoisi: Axes = parametre?.concentration ? axes : axes === 'propre' ? 'propre' : 'commun'
  const groupes = useMemo(() => (axeChoisi === 'auto' || axeChoisi === 'deux' ? groupesAxe(courbes, axeChoisi === 'deux') : null), [courbes, axeChoisi])

  /** The charts at their normal size. */
  const vignettes = useMemo<VignetteCarte[]>(() => {
    if (mode === 'courbes') {
      if (!parametre) return []
      const vues = points.flatMap((p) => (courbes.has(p.cle) ? [{ p, m: courbes.get(p.cle)! }] : []))
      const toutes = vues.flatMap((v) => v.m)
      const axe = (cle: string, m: typeof toutes) => (axeChoisi === 'propre' ? m : groupes ? vues.filter((v) => groupes.get(v.p.cle) === groupes.get(cle)).flatMap((v) => v.m) : toutes)
      const dates = toutes.map((m) => m.date).sort()
      const { l, h } = DIMENSIONS_COURBE
      return vues.map(({ p, m }) => ({ cle: p.cle, l, h, svg: courbeSvg(p.nom, m, { forme, series: suivis, log: reglages.log, axe: axe(p.cle, m), groupe: groupes?.get(p.cle) ?? null, debut: dates[0], fin: dates[dates.length - 1] }) }))
    }
    const vus = points.flatMap((p) => (parts.get(p.cle)?.parts.length ? [{ p, c: parts.get(p.cle)! }] : []))
    const o = { tranches, unite: unitePart, maxTotal: reglages.proportionnel ? Math.max(0, ...vus.map((v) => v.c.total)) : null }
    return vus.map(({ p, c }) => {
      const d = dimensionsCamembert(p.nom, c, o)
      return { cle: p.cle, l: d.l, h: d.h, centre: d.centre, svg: camembertSvg(p.nom, c, o) }
    })
  }, [mode, parametre, suivis, points, courbes, groupes, axeChoisi, parts, tranches, unitePart, forme, reglages.log, reglages.proportionnel])

  // Water table of the latest chosen campaign that has levels.
  const campagneNappe = useMemo(() => {
    const b = donnees?.base
    if (!b) return null
    const exclues = matrice === 'eau' ? reglages.campagnesExclues : []
    return [...b.campagnes].reverse().find((c) => !exclues.includes(c.id) && new Set(b.niveaux.filter((n) => n.campagne === c.id && n.charge !== null).map((n) => n.ouvrage)).size >= 3) ?? null
  }, [donnees, matrice, reglages.campagnesExclues])
  const argsIso = useMemo(() => (reglages.isopiezes && donnees && campagneNappe ? ([donnees, campagneNappe.id] as const) : null), [reglages.isopiezes, donnees, campagneNappe])
  const calculIso = useCalcul('isopiezesCarte', argsIso)
  const isopiezes = argsIso ? calculIso.resultat : null

  // ---- The sheet ---------------------------------------------------------------------------------
  const autour = reglages.autour && mode === 'courbes'
  // The more charts to put around the site, the more room left for them.
  const part = !autour || !vignettes.length ? 0.7 : vignettes.length <= 6 ? 0.55 : vignettes.length <= 14 ? 0.45 : 0.38
  const vue = useMemo(() => reglages.vue ?? cadrer(jeu?.points ?? [], parcelles, format, part), [reglages.vue, jeu, parcelles, format, part])
  const vuePosee = usePose(vue, 350)
  const georef = !!carto?.georef

  const periode = !campagnes.length ? 'aucune campagne' : campagnes.length === 1 ? campagnes[0].libelle : `${pluriel(campagnes.length, 'campagne')}, de ${campagnes[0].libelle} à ${campagnes[campagnes.length - 1].libelle}`
  const familleSuivis = parametre && suivis.every((t) => t.parametre.famille === parametre.famille) ? parametre.famille : ''
  const nomSuivis = suivis.length <= 3 ? suivis.map((t) => t.parametre.nom).join(', ') : familleSuivis || 'Plusieurs paramètres'
  const titreAuto =
    mode === 'courbes'
      ? parametre
        ? `${nomSuivis} (${parametre.unite}) – ${forme === 'boites' ? 'boxplots par année' : 'évolution par point'}`
        : 'Évolution par point'
      : `Répartition ${tranches.length && tranches.every((t) => t.parametre.famille === tranches[0].parametre.famille) && tranches[0].parametre.famille ? `: ${tranches[0].parametre.famille}` : 'des polluants'} (${unitePart})`
  const titre = reglages.titre.trim() || titreAuto
  const sousTitre = `${matrice ? LIBELLES_MATRICE_CARTO[matrice] : ''} · ${periode}${ficheDossier ? ` · ${ficheDossier.nom}` : ''}${avecExemple ? ' · données fictives' : ''}`

  const [etatCouches, setEtatCouches] = useState<Record<string, boolean>>({})
  const bssEnEchec = etatCouches.bss === false
  const legende = useMemo<LigneLegende[]>(() => {
    if (!avecLegende) return []
    const avecVc = (p: (typeof parametres)[number]) => `${p.nom}${p.reference ? ` – VC ${nombre(p.reference.valeur)} ${p.unite}` : ' – sans VC'}`
    const l: LigneLegende[] = []
    if (mode === 'courbes' && parametre) {
      const toutes = points.flatMap((p) => mesures.get(p.cle) ?? [])
      const refs = new Map(suivis.flatMap((t) => (t.parametre.reference ? [[t.parametre.cle, t.parametre.reference] as const] : [])))
      const depasse = toutes.some((m) => !m.inferieur && m.valeur > (refs.get(m.parametre)?.valeur ?? Infinity))
      const neutre = plusieurs
      if (plusieurs)
        for (const { parametre: p, couleur } of suivis) l.push({ type: 'serie', couleur, texte: avecVc(p) })
      if (forme === 'boites') {
        l.push({ type: 'symbole', symbole: 'boite', neutre, texte: `${plusieurs ? 'Par' : `${parametre.nom}, ${parametre.unite}, par`} année : la boîte contient la moitié centrale des mesures, le trait épais est la médiane, les moustaches vont du minimum au maximum` })
        const peu = [...courbes.values()].some((m) => suivis.some((t) => boitesParAnnee(m.filter((x) => x.parametre === t.parametre.cle)).some((b) => b.mesures.length < 5)))
        l.push({ type: 'texte', texte: `${plusieurs ? 'Point : une seule mesure dans l’année. Non quantifié compté à la limite de quantification.' : 'Points : chaque mesure.'}${peu ? ' Moins de 5 mesures certaines années : boîtes indicatives.' : ''}` })
      } else if (!plusieurs) l.push({ type: 'symbole', symbole: 'courbe', texte: `${parametre.nom}, ${parametre.unite}` })
      if (!(plusieurs && forme === 'boites') && toutes.some((m) => m.inferieur)) l.push({ type: 'symbole', symbole: 'vide', neutre, texte: 'Non quantifié (placé à la limite de quantification)' })
      if (refs.size) {
        const sources = [...new Set([...refs.values()].map((r) => r.source))].join(' ; ')
        const ref = parametre.reference
        l.push({ type: 'symbole', symbole: 'reference', neutre, texte: plusieurs || !ref ? `Valeur de comparaison (VC), de la couleur du composé ; absente d’un graphique si elle dépasse son axe – ${sources}` : `Valeur de comparaison (VC) : ${nombre(ref.valeur)} ${parametre.unite} – ${sources}` })
        if (depasse && !(plusieurs && forme === 'boites')) l.push({ type: 'symbole', symbole: 'depasse', neutre, texte: 'Au-dessus de la valeur de comparaison' })
      } else l.push({ type: 'texte', texte: `Pas de valeur de comparaison pour ${plusieurs ? 'ces paramètres' : 'ce paramètre'}` })
      l.push({ type: 'texte', texte: `${plusieurs ? '' : 'En haut à droite : dernière valeur. '}${groupes ? 'Deux axes verticaux' : `Axe vertical ${axeChoisi === 'propre' ? 'propre à chaque point' : 'identique pour tous les points'}`}${log && parametre.concentration ? ', logarithmique' : ''}${groupes ? ' :' : '.'}` })
      for (const g of ['fort', 'faible'] as const) {
        const siens = groupes ? points.filter((p) => groupes.get(p.cle) === g) : []
        if (!siens.length) continue
        const d = domaine(siens.flatMap((p) => (courbes.get(p.cle) ?? []).map((m) => m.valeur)), [...refs.values()].map((r) => r.valeur), { log: false, zero: true })
        const noms = siens.length <= 4 ? siens.map((p) => p.nom).join(', ') : pluriel(siens.length, 'point')
        l.push({ type: 'symbole', symbole: g, texte: `${g === 'fort' ? 'Teneurs les plus fortes' : 'Teneurs plus faibles'}${log ? '' : `, de 0 à ${nombre(d.max)} ${parametre.unite}`} (${noms})` })
      }
      if (matrice === 'sol') l.push({ type: 'texte', texte: 'Sols : valeur la plus forte sur la profondeur.' })
    } else if (mode === 'camemberts') {
      for (const t of tranches) if (facteurs.get(t.parametre.cle) !== null) l.push({ type: 'part', couleur: t.couleur, texte: avecVc(t.parametre) })
      const sources = [...new Set(tranches.flatMap((t) => (facteurs.get(t.parametre.cle) !== null && t.parametre.reference ? [t.parametre.reference.source] : [])))]
      if (sources.length) l.push({ type: 'texte', texte: 'VC : valeur de comparaison. Sources :' })
      for (const texte of sources) l.push({ type: 'texte', texte })
      if (vignettes.length && points.some((p) => parts.get(p.cle)?.parts.some((x) => x.depasse))) {
        l.push({ type: 'symbole', symbole: 'anneau', texte: 'Au moins un composé dépasse sa valeur de comparaison (VC)' })
      }
      l.push({ type: 'texte', texte: `${LIBELLES_AGREGAT[agregat]}. Sous le disque : total. Non quantifié compté zéro.` })
      if (proportionnel) l.push({ type: 'texte', texte: 'Surface du disque selon le total (taille minimale pour les plus faibles).' })
      if (matrice === 'sol') l.push({ type: 'texte', texte: 'Sols : valeur la plus forte sur la profondeur.' })
    }
    if (avecParcelle && parcelles.length) l.push({ type: 'symbole', symbole: 'parcelle', texte: 'Limite de la parcelle' })
    if (isopiezes?.lignes.length && campagneNappe) {
      l.push({ type: 'symbole', symbole: 'isopieze', texte: `Isopièzes (m NGF), ${formatDate(campagneNappe.date)}` })
      if (isopiezes.azimut !== null) l.push({ type: 'symbole', symbole: 'ecoulement', azimut: isopiezes.azimut, texte: 'Sens d’écoulement estimé' })
    }
    if (georef && choixCouches.bss && !bssEnEchec) l.push({ type: 'texte', texte: 'Ouvrages de la BSS : symboles du BRGM (InfoTerre).' })
    return l
  }, [mode, parametre, suivis, plusieurs, points, mesures, matrice, tranches, facteurs, vignettes, parts, avecLegende, axeChoisi, groupes, courbes, forme, log, agregat, proportionnel, avecParcelle, choixCouches, parcelles, isopiezes, campagneNappe, georef, bssEnEchec])

  const empriseImages = useMemo(() => empriseVue(vuePosee, format), [vuePosee, format])
  const couches = useMemo<CoucheImage[]>(() => {
    if (!georef) return []
    const emprise = empriseImages
    const l: CoucheImage[] = []
    if (fond !== 'aucun') l.push({ id: `fond:${fond}`, url: urlCouche(FONDS[fond], emprise, false), opacite: 1, emprise })
    for (const k of ['geologie', 'hydro', 'cadastre', 'bss'] as const)
      if (choixCouches[k] && !(k === 'geologie' && fond === 'geologie')) l.push({ id: k, url: urlCouche(SUPERPOSITIONS[k], emprise, true), opacite: k === 'geologie' ? opaciteGeologie : 1, emprise })
    return l
  }, [georef, empriseImages, fond, choixCouches, opaciteGeologie])
  const surEtatCouche = useCallback((id: string, ok: boolean) => setEtatCouches((e) => (e[id] === ok ? e : { ...e, [id]: ok })), [])
  const libelleCouche = (id: string) => (id.startsWith('fond:') ? FONDS[id.slice(5) as Exclude<Fond, 'aucun'>].libelle : SUPERPOSITIONS[id as Superposition].libelle)
  const enEchec = couches.filter((c) => etatCouches[c.id] === false).map((c) => libelleCouche(c.id))
  const sourcesCarte = couches.filter((c) => etatCouches[c.id]).map((c) => (c.id.startsWith('fond:') ? FONDS[c.id.slice(5) as Exclude<Fond, 'aucun'>].source : SUPERPOSITIONS[c.id as Superposition].source))

  const base: Omit<OptionsCarte, 'vue' | 'decalages' | 'vignettes'> = { format, points, parcelles: reglages.parcelle ? parcelles : [], isopiezes, titre, sousTitre, legende, nord: reglages.nord, echelle: reglages.echelle, georef, sources: [...new Set(sourcesCarte)] }
  // Placed again only when the map has come to rest: charts do not jump about under a drag.
  const fixes = useMemo(() => {
    const prefixe = `${mode}:${matrice}:`
    return Object.fromEntries(Object.entries(reglages.decalages).flatMap(([k, d]) => (k.startsWith(prefixe) ? [[k.slice(prefixe.length), d]] : [])))
  }, [reglages.decalages, mode, matrice])
  const scene = useMemo(() => {
    const { l, h } = FORMATS[format]
    const c = new Map(points.map((p) => [p.cle, versFeuille(vuePosee, format, p.x, p.y)]))
    const dedans = vignettes.filter((v) => {
      const [X, Y] = c.get(v.cle)!
      return X > -20 && X < l + 20 && Y > -20 && Y < h + 20
    })
    const b = cartouches({ format, titre, sousTitre, legende, nord: reglages.nord, echelle: reglages.echelle })
    const site = parcelles.length ? parcelles.map((a) => a.map(([x, y]) => versFeuille(vuePosee, format, x, y))) : [contour([...c.values()])].filter((a) => a.length)
    return {
      ouvrages: [...c.values()],
      vignettes: (k: number) => dedans.map((v) => ({ cle: v.cle, X: c.get(v.cle)![0], Y: c.get(v.cle)![1], l: v.l * k, h: v.h * k, ...(v.centre === undefined ? {} : { centre: v.centre * k }) })),
      obstacles: [b.titre, b.legende, b.nord, b.echelle].filter((x) => x !== null),
      eviter: autour ? site : [],
    }
  }, [vignettes, points, vuePosee, format, titre, sousTitre, legende, reglages.nord, reglages.echelle, autour, parcelles])
  const placer = useCallback((k: number) => placerVignettes(scene.vignettes(k), scene.ouvrages, scene.obstacles, FORMATS[format], { surPoint: mode === 'camemberts', eviter: scene.eviter }), [scene, format, mode])
  // Size and places are found without the charts moved by hand: moving one leaves the others where they are.
  const taille = useMemo(() => grandeur ?? grandeurAuto((k) => defautsPlacement(scene.vignettes(k), placer(k), scene.obstacles, FORMATS[format], scene.eviter)), [grandeur, scene, placer, format])
  const placement = useMemo(() => placer(taille), [placer, taille])
  const vignettesCarte = useMemo<VignetteCarte[]>(
    () => vignettes.map((v) => ({ cle: v.cle, l: v.l * taille, h: v.h * taille, ...(v.centre === undefined ? {} : { centre: v.centre * taille }), svg: `<g transform="scale(${taille})">${v.svg}</g>` })),
    [vignettes, taille],
  )
  const options: OptionsCarte = { ...base, vue, vignettes: vignettesCarte, decalages: { ...placement, ...fixes } }

  const surVue = useCallback((v: Vue) => regler('vue', v), [regler])
  const surVignette = useCallback((cle: string, d: Decalage) => setReglages((r) => ({ ...r, decalages: { ...r.decalages, [`${mode}:${matrice}:${cle}`]: d } })), [mode, matrice])

  // ---- BSS ---------------------------------------------------------------------------------------
  const [bss, setBss] = useState<{ etat: 'recherche' | 'rien' } | { etat: 'trouve'; ouvrage: OuvrageBss } | { etat: 'erreur'; message: string } | null>(null)
  async function surClic(x: number, y: number) {
    if (!georef || !reglages.couches.bss) return
    setBss({ etat: 'recherche' })
    try {
      const o = await interrogerBss(x, y, vue.mpp)
      setBss(o ? { etat: 'trouve', ouvrage: o } : { etat: 'rien' })
    } catch (e) {
      setBss({ etat: 'erreur', message: (e as Error).message })
    }
  }

  // ---- Files in, figures out ---------------------------------------------------------------------
  async function charger(liste: File[]) {
    setChargement(true)
    const lus: Source[] = []
    const errs: string[] = []
    for (const f of liste) {
      try {
        const s = await lireAuLoin('sourceDeFichier', f, `fichier:${f.name}:${Date.now().toString(36)}${lus.length}`)
        if (s) lus.push(s)
        else errs.push(`« ${f.name} » : aucun résultat à cartographier.`)
      } catch (e) {
        errs.push(`« ${f.name} » : ${(e as Error).message}`)
      }
    }
    setFichiers((fs) => [...fs, ...lus])
    setErreurs(errs)
    setChargement(false)
  }

  const [exportation, setExportation] = useState<{ enCours: boolean; message: string | null }>({ enCours: false, message: null })
  const nomSortie = `Carte ${nomFichier(titre)} ${jourIso()}`
  const images = (emprise: Emprise) =>
    couches.map((c) => {
      const s = c.id.startsWith('fond:') ? FONDS[c.id.slice(5) as Exclude<Fond, 'aucun'>] : SUPERPOSITIONS[c.id as Superposition]
      return { id: c.id, href: urlCouche(s, emprise, !c.id.startsWith('fond:')), opacite: c.opacite, emprise }
    })
  async function exporter(type: 'png' | 'svg') {
    setExportation({ enCours: true, message: null })
    try {
      const im: ImageCarte[] = []
      const manquantes: string[] = []
      const lues = await Promise.all(images(empriseVue(vue, format)).map(async (i) => ({ ...i, donnees: await enDonnees(i.href) })))
      for (const i of lues) {
        if (i.donnees) im.push({ href: i.donnees, opacite: i.opacite, emprise: i.emprise })
        else manquantes.push(libelleCouche(i.id))
      }
      const svg = carteSvg(options, im)
      if (type === 'svg') telechargerBlob(new Blob([svg], { type: 'image/svg+xml' }), `${nomSortie}.svg`)
      else {
        const { l, h } = FORMATS[format]
        telechargerBlob(await (await fetch(await svgEnPng(svg, l, h, 3))).blob(), `${nomSortie}.png`)
      }
      setExportation({
        enCours: false,
        message: manquantes.length ? `Figure exportée sans : ${manquantes.join(', ')} (le serveur n’autorise pas la copie de son image, ou ne répond pas). « Imprimer / PDF » garde ce qui s’affiche à l’écran.` : null,
      })
    } catch (e) {
      setExportation({ enCours: false, message: `Export impossible : ${(e as Error).message}` })
    }
  }
  /** Printed from a page of its own: images the browser may show but not copy are kept. */
  function imprimer() {
    const cadre = document.createElement('iframe')
    cadre.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0'
    const svg = carteSvg(
      options,
      couches.filter((c) => etatCouches[c.id] !== false).map((c) => ({ href: c.url, opacite: c.opacite, emprise: c.emprise })),
    )
    cadre.srcdoc = `<!doctype html><html lang="fr"><head><title>${nomSortie.replace(/[<&]/g, ' ')}</title><style>@page{size:A4 ${format === 'paysage' ? 'landscape' : 'portrait'};margin:0}html,body{margin:0}svg{display:block}</style></head><body>${svg}</body></html>`
    cadre.onload = () => {
      cadre.contentWindow?.addEventListener('afterprint', () => cadre.remove())
      cadre.contentWindow?.focus()
      cadre.contentWindow?.print()
    }
    document.body.appendChild(cadre)
  }

  const aDonnees = !!jeu
  const enLecture = chargement || calcul.enCours || (!!repertoire && !luCourant)
  const sansValeur = points.filter((p) => !vignettes.some((v) => v.cle === p.cle)).map((p) => p.nom)
  const denom = Math.round(denominateur(vue))
  const coche = (libelle: string, actif: boolean, sur: (v: boolean) => void, desactive = false) => (
    <label className="st-coche">
      <input type="checkbox" checked={actif} disabled={desactive} onChange={(e) => sur(e.target.checked)} /> {libelle}
    </label>
  )

  return (
    <section className="section">
      <div className="container cart-page">
        <h1>Cartographie des résultats</h1>
        <Chapo>
          Une carte à plat du site, à l’échelle, avec sur chaque point soit la courbe d’un paramètre dans le temps et sa valeur de comparaison, soit un camembert de plusieurs paramètres. On choisit les campagnes, le fond et les couches
          (limite de la parcelle, cadastre, géologie, BSS, isopièzes), puis on exporte la figure.
        </Chapo>

        {jeuxChoisis && repertoire && (
          <p className="st-note">
            Limité aux {pluriel(jeuxChoisis.length, 'fichier')} choisis dans le dossier.{' '}
            <button type="button" className="lien-bouton" onClick={() => setJeuxChoisis(null)}>
              Prendre toutes les données du dossier
            </button>
          </p>
        )}
        {(luCourant?.erreurs ?? []).concat(erreurs, calcul.erreur ? [`Lecture des données : ${calcul.erreur}`] : []).map((e) => (
          <p key={e} role="alert" className="alerte">
            {e}
          </p>
        ))}

        {!aDonnees && enLecture && <p className="st-note">Lecture des données…</p>}
        {!aDonnees && !enLecture && (
          <ZoneDepot
            multiple
            chargement={chargement}
            titre={repertoire ? 'Aucun résultat à cartographier dans le dossier : déposez des fichiers' : 'Déposez les fichiers, ou ouvrez un dossier'}
            aide="Rapports du laboratoire (eaux souterraines, sols, gaz du sol), tableau historique, logs. Les coordonnées viennent des points d’investigation du dossier, sinon des logs ou du tableau historique. Les fichiers sont lus dans votre navigateur et ne sont envoyés nulle part."
            onFichiers={(f) => void charger(f)}
            actions={(choisir) => (
              <div className="st-boutons">
                <button type="button" className="btn" onClick={choisir} disabled={chargement}>
                  Choisir des fichiers
                </button>
                <button type="button" className="btn btn--ghost" onClick={() => setAvecExemple(true)}>
                  Essayer avec un exemple
                </button>
              </div>
            )}
          />
        )}

        {jeu && matrice && (
          <>
            {(avecExemple || fichiers.length > 0) && (
              <p className="st-note">
                {avecExemple ? 'Exemple (données fictives)' : ''}
                {avecExemple && fichiers.length ? ' · ' : ''}
                {fichiers.map((f) => f.nom).join(', ')}{' '}
                <button
                  type="button"
                  className="lien-bouton"
                  onClick={() => {
                    setAvecExemple(false)
                    setFichiers([])
                  }}
                >
                  Retirer
                </button>
              </p>
            )}
            {jeu.sansCoordonnees.length > 0 && (
              <p className="alerte">
                {pluriel(jeu.sansCoordonnees.length, 'point')} sans coordonnées, absent{jeu.sansCoordonnees.length > 1 ? 's' : ''} de la carte : {jeu.sansCoordonnees.join(', ')}. Ajoutez-les dans Points d’investigation.
              </p>
            )}
            {!georef && jeu.points.length > 0 && <p className="alerte">Coordonnées locales : la carte est tracée, sans fond ni couche publique ni parcelle.</p>}

            <div className="cart-disposition">
              <div className="cart-reglages">
                <section className="cart-bloc" aria-labelledby="cart-quoi">
                  <h2 id="cart-quoi">Sur chaque point</h2>
                  {matrices.length > 1 && (
                    <label className="champ">
                      <span>Matrice</span>
                      <select value={matrice} onChange={(e) => setReglages((r) => ({ ...r, matrice: e.target.value as MatriceCarto, vue: null }))}>
                        {matrices.map((m) => (
                          <option key={m} value={m}>
                            {LIBELLES_MATRICE_CARTO[m]}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  <div className="cart-mode" role="group" aria-label="Type de graphique">
                    <button type="button" aria-pressed={mode === 'courbes'} onClick={() => regler('mode', 'courbes')}>
                      Évolution dans le temps
                    </button>
                    <button type="button" aria-pressed={mode === 'camemberts'} onClick={() => regler('mode', 'camemberts')}>
                      Camembert de plusieurs
                    </button>
                  </div>
                  {mode === 'courbes' ? (
                    <>
                      {familles.length > 0 && (
                        <div className="st-puces" role="group" aria-label="Tracer une famille">
                          {familles.map((f) => (
                            <button key={f || '—'} type="button" className="st-puce" title="Les composés principaux de la famille (5 au plus)" onClick={() => setSuivis(principaux(jeu, f, 5).map((cle, couleur) => ({ cle, couleur })))}>
                              {f || 'Sans famille'}
                            </button>
                          ))}
                        </div>
                      )}
                      <div className="champ">
                        <span>{plusieurs ? 'Paramètres' : 'Paramètre'}</span>
                        <ul className="cart-tranches">
                          {suivis.map((t) => (
                            <li key={t.parametre.cle}>
                              {plusieurs && <span className="cart-couleur" style={{ background: COULEURS_PARTS[t.couleur] }} />}
                              <select aria-label={`Paramètre tracé : ${t.parametre.nom}`} value={t.parametre.cle} onChange={(e) => setSuivis(choixSuivis.map((x) => (x.cle === t.parametre.cle ? { ...x, cle: e.target.value } : x)))}>
                                <OptionsParametres parametres={ajoutables(t.parametre.cle)} />
                              </select>
                              {plusieurs && (
                                <button type="button" className="lien-bouton" aria-label={`Retirer ${t.parametre.nom}`} onClick={() => setSuivis(choixSuivis.filter((x) => x.cle !== t.parametre.cle))}>
                                  Retirer
                                </button>
                              )}
                            </li>
                          ))}
                        </ul>
                      </div>
                      {suivis.length < MAX_PARTS && ajoutables().length > 0 && (
                        <label className="champ">
                          <span>Ajouter une courbe</span>
                          <select
                            value=""
                            onChange={(e) => {
                              const libre = COULEURS_PARTS.findIndex((_, i) => !choixSuivis.some((t) => t.couleur === i))
                              if (e.target.value && libre >= 0) setSuivis([...choixSuivis, { cle: e.target.value, couleur: libre }])
                            }}
                          >
                            <option value="">Choisir…</option>
                            <OptionsParametres parametres={ajoutables()} />
                          </select>
                        </label>
                      )}
                      {!plusieurs && (
                        <p className="st-note">
                          {parametre?.reference ? `Valeur de comparaison : ${nombre(parametre.reference.valeur)} ${parametre.unite} (${parametre.reference.source})` : 'Pas de valeur de comparaison pour ce paramètre.'}
                        </p>
                      )}
                      <label className="champ">
                        <span>Représentation</span>
                        <select value={forme} onChange={(e) => regler('forme', e.target.value as Forme)}>
                          {(Object.keys(LIBELLES_FORME) as Forme[]).map((f) => (
                            <option key={f} value={f}>
                              {LIBELLES_FORME[f]}
                            </option>
                          ))}
                        </select>
                      </label>
                      {parametre?.concentration && (
                        <label className="champ">
                          <span>Axe vertical</span>
                          <select value={axes} onChange={(e) => regler('axes', e.target.value as Axes)}>
                            {(Object.keys(LIBELLES_AXES) as Axes[]).map((a) => (
                              <option key={a} value={a}>
                                {LIBELLES_AXES[a]}
                              </option>
                            ))}
                          </select>
                        </label>
                      )}
                      {coche('Graphiques autour du site, parcelle dégagée', reglages.autour, (v) => regler('autour', v))}
                      {coche('Échelle logarithmique', reglages.log, (v) => regler('log', v), !parametre?.concentration)}
                    </>
                  ) : (
                    <>
                      {familles.length > 0 && (
                        <div className="st-puces" role="group" aria-label="Remplir avec une famille">
                          {familles.map((f) => (
                            <button key={f || '—'} type="button" className="st-puce" title={`Les composés principaux de la famille (${MAX_PARTS} au plus)`} onClick={() => setTranches(principaux(jeu, f, MAX_PARTS).map((cle, couleur) => ({ cle, couleur })))}>
                              {f || 'Sans famille'}
                            </button>
                          ))}
                        </div>
                      )}
                      <ul className="cart-tranches">
                        {tranches.map((t) => (
                          <li key={t.parametre.cle}>
                            <span className="cart-couleur" style={{ background: COULEURS_PARTS[t.couleur] }} />
                            <span>{t.parametre.nom}</span>
                            <button type="button" className="lien-bouton" aria-label={`Retirer ${t.parametre.nom}`} onClick={() => setTranches(enTranches().filter((x) => x.cle !== t.parametre.cle))}>
                              Retirer
                            </button>
                          </li>
                        ))}
                      </ul>
                      {tranches.length < MAX_PARTS ? (
                        <label className="champ">
                          <span>Ajouter un paramètre</span>
                          <select
                            value=""
                            onChange={(e) => {
                              const l = enTranches()
                              const libre = COULEURS_PARTS.findIndex((_, i) => !l.some((t) => t.couleur === i))
                              if (e.target.value && libre >= 0) setTranches([...l, { cle: e.target.value, couleur: libre }])
                            }}
                          >
                            <option value="">Choisir…</option>
                            <OptionsParametres parametres={parametres.filter((p) => p.concentration && !tranches.some((t) => t.parametre.cle === p.cle))} />
                          </select>
                        </label>
                      ) : (
                        <p className="st-note">{MAX_PARTS} paramètres au plus : au-delà, les parts ne se distinguent plus.</p>
                      )}
                      {incompatibles.length > 0 && <p className="alerte">Laissé de côté, unité impossible à additionner en {unitePart} : {incompatibles.map((p) => `${p.nom} (${p.unite})`).join(', ')}.</p>}
                      {sommes.length > 0 && <p className="alerte">{sommes.join(', ')} : cette somme contient déjà des composés de la même famille choisis à côté, ils seraient comptés deux fois.</p>}
                      <label className="champ">
                        <span>Valeur affichée</span>
                        <select value={reglages.agregat} onChange={(e) => regler('agregat', e.target.value as Agregat)}>
                          {(Object.keys(LIBELLES_AGREGAT) as Agregat[]).map((a) => (
                            <option key={a} value={a}>
                              {LIBELLES_AGREGAT[a]}
                            </option>
                          ))}
                        </select>
                      </label>
                      {coche('Taille selon le total', reglages.proportionnel, (v) => regler('proportionnel', v))}
                    </>
                  )}
                </section>

                <section className="cart-bloc" aria-labelledby="cart-campagnes">
                  <h2 id="cart-campagnes">
                    Campagnes ({campagnes.length} / {jeu.campagnes.length})
                  </h2>
                  <div className="cart-coches cart-coches--longue">
                    {jeu.campagnes.map((c) => (
                      <label key={c.id} className="st-coche">
                        <input type="checkbox" checked={idsCampagnes.has(c.id)} onChange={() => regler('campagnesExclues', basculer(reglages.campagnesExclues, c.id))} /> {c.libelle}
                      </label>
                    ))}
                  </div>
                  <div className="st-boutons">
                    <button type="button" className="lien-bouton" onClick={() => regler('campagnesExclues', reglages.campagnesExclues.filter((id) => !jeu.campagnes.some((c) => c.id === id)))}>
                      Toutes
                    </button>
                    <button type="button" className="lien-bouton" onClick={() => regler('campagnesExclues', jeu.campagnes.slice(0, -1).map((c) => c.id))}>
                      Dernière seule
                    </button>
                    <button type="button" className="lien-bouton" onClick={() => regler('campagnesExclues', jeu.campagnes.map((c) => c.id))}>
                      Aucune
                    </button>
                  </div>
                </section>

                <section className="cart-bloc" aria-labelledby="cart-fond">
                  <h2 id="cart-fond">Fond et couches</h2>
                  <label className="champ">
                    <span>Fond</span>
                    <select value={reglages.fond} disabled={!georef} onChange={(e) => regler('fond', e.target.value as Fond)}>
                      {(Object.keys(FONDS) as Exclude<Fond, 'aucun'>[]).map((f) => (
                        <option key={f} value={f}>
                          {FONDS[f].libelle}
                        </option>
                      ))}
                      <option value="aucun">Sans fond</option>
                    </select>
                  </label>
                  <div className="cart-coches">
                    {coche('Limite de la parcelle', reglages.parcelle && parcelles.length > 0, (v) => regler('parcelle', v), !parcelles.length)}
                    {!parcelles.length && <span className="st-note">Aucune parcelle : choisissez-la dans l’Assistant Site Setting du dossier.</span>}
                    {coche(`Isopièzes${campagneNappe ? ` (${formatDate(campagneNappe.date)})` : ''}`, reglages.isopiezes && !!campagneNappe, (v) => regler('isopiezes', v), !campagneNappe)}
                    {!campagneNappe && <span className="st-note">Isopièzes : il faut trois niveaux d’eau en cote NGF à une même campagne.</span>}
                    {(Object.keys(SUPERPOSITIONS) as Superposition[]).map((k) => (
                      <span key={k}>{coche(SUPERPOSITIONS[k].libelle, reglages.couches[k], (v) => regler('couches', { ...reglages.couches, [k]: v }), !georef)}</span>
                    ))}
                    {reglages.couches.geologie && (
                      <label className="champ">
                        <span>Opacité de la géologie : {Math.round(reglages.opaciteGeologie * 100)} %</span>
                        <input type="range" min={0.1} max={1} step={0.1} value={reglages.opaciteGeologie} onChange={(e) => regler('opaciteGeologie', Number(e.target.value))} />
                      </label>
                    )}
                    {reglages.couches.bss && <span className="st-note">Cliquez sur un ouvrage de la BSS pour voir sa fiche. Zoomez si aucun n’apparaît.</span>}
                  </div>
                </section>

                <details className="cart-bloc">
                  <summary>Mise en page et points</summary>
                  <label className="champ">
                    <span>Titre</span>
                    <input type="text" value={reglages.titre} placeholder={titreAuto} onChange={(e) => regler('titre', e.target.value)} />
                  </label>
                  <label className="champ">
                    <span>Format</span>
                    <select value={format} onChange={(e) => setReglages((r) => ({ ...r, format: e.target.value as Format, vue: null }))}>
                      {(Object.keys(FORMATS) as Format[]).map((f) => (
                        <option key={f} value={f}>
                          {FORMATS[f].libelle}
                        </option>
                      ))}
                    </select>
                  </label>
                  <div className="cart-coches">
                    {coche('Croix du nord', reglages.nord, (v) => regler('nord', v))}
                    {coche('Échelle', reglages.echelle, (v) => regler('echelle', v))}
                  </div>
                  <p className="st-note">Points affichés</p>
                  <div className="cart-coches cart-coches--longue">
                    {jeu.points.map((p) => (
                      <label key={p.cle} className="st-coche">
                        <input type="checkbox" checked={!reglages.pointsExclus.includes(p.cle)} onChange={() => regler('pointsExclus', basculer(reglages.pointsExclus, p.cle))} /> {p.nom}
                      </label>
                    ))}
                  </div>
                </details>
              </div>

              <div className="cart-scene">
                <div className="cart-barre">
                  <label className="champ">
                    <span>Échelle (en A4)</span>
                    <select value={ECHELLES.includes(denom) ? denom : ''} onChange={(e) => e.target.value && regler('vue', { ...vue, mpp: mppPour(Number(e.target.value)) })}>
                      {!ECHELLES.includes(denom) && <option value="">1/{denom.toLocaleString('fr-FR')}</option>}
                      {ECHELLES.map((e) => (
                        <option key={e} value={e}>
                          1/{e.toLocaleString('fr-FR')}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="champ cart-taille">
                    <span>
                      Taille des graphiques : {Math.round(taille * 100)} %{grandeur === null ? ' (auto)' : ''}
                    </span>
                    <input type="range" min={0.4} max={1.6} step={0.05} value={taille} onChange={(e) => regler('grandeur', Number(e.target.value))} />
                  </label>
                  {coche('Afficher la légende', reglages.legende, (v) => regler('legende', v))}
                  <button type="button" className="btn btn--ghost btn--petit" disabled={grandeur === null} onClick={() => regler('grandeur', null)}>
                    Taille auto
                  </button>
                  <button type="button" className="btn btn--ghost btn--petit" onClick={() => regler('vue', null)}>
                    Recadrer
                  </button>
                  <button type="button" className="btn btn--ghost btn--petit" disabled={!Object.keys(fixes).length} onClick={() => regler('decalages', Object.fromEntries(Object.entries(reglages.decalages).filter(([k]) => !k.startsWith(`${mode}:${matrice}:`))))}>
                    Replacer les graphiques
                  </button>
                  <button type="button" className="btn btn--petit" disabled={exportation.enCours} onClick={() => void exporter('png')}>
                    {exportation.enCours ? 'Export…' : 'Image PNG'}
                  </button>
                  <button type="button" className="btn btn--ghost btn--petit" disabled={exportation.enCours} onClick={() => void exporter('svg')}>
                    SVG
                  </button>
                  <button type="button" className="btn btn--ghost btn--petit" onClick={imprimer}>
                    Imprimer / PDF
                  </button>
                </div>
                {exportation.message && <p className="alerte">{exportation.message}</p>}
                {enEchec.length > 0 && <p className="alerte">Non chargé : {enEchec.join(', ')}. Le service public ne répond pas ; les autres couches restent disponibles.</p>}
                {!jeu.points.length ? (
                  <p className="alerte">Aucun point n’a de coordonnées : chargez-les dans Points d’investigation, la carte se construira d’elle-même.</p>
                ) : (
                  <CarteInteractive options={options} couches={couches} surVue={surVue} surVignette={surVignette} surClic={(x, y) => void surClic(x, y)} surEtatCouche={surEtatCouche} />
                )}
                <p className="st-note">
                  Glissez la carte pour la déplacer, un graphique pour le ranger ailleurs ; molette ou deux doigts pour zoomer.
                  {sansValeur.length > 0 && ` Sans donnée pour ce choix : ${sansValeur.join(', ')}.`}
                </p>
                {bss && reglages.couches.bss && (
                  <div className="cart-bloc cart-bss" role="status">
                    {bss.etat === 'recherche' && <span>Recherche dans la BSS…</span>}
                    {bss.etat === 'rien' && <span>Aucun ouvrage de la BSS à cet endroit.</span>}
                    {bss.etat === 'erreur' && <span>BSS non consultable ({bss.message}).</span>}
                    {bss.etat === 'trouve' && (
                      <>
                        <strong>{bss.ouvrage.nom || bss.ouvrage.indice || bss.ouvrage.id}</strong>
                        <span className="st-note">
                          {[bss.ouvrage.id, bss.ouvrage.indice, bss.ouvrage.nature, bss.ouvrage.profondeur && `profondeur ${bss.ouvrage.profondeur} m`, bss.ouvrage.eau && `eau à ${bss.ouvrage.eau} m`, bss.ouvrage.date, bss.ouvrage.log && 'log géologique disponible']
                            .filter(Boolean)
                            .join(' · ')}
                        </span>
                        {bss.ouvrage.id && (
                          <a href={ficheBss(bss.ouvrage.id)} target="_blank" rel="noopener noreferrer">
                            Fiche InfoTerre
                          </a>
                        )}
                      </>
                    )}
                  </div>
                )}

                <details className="cart-tableau">
                  <summary>Valeurs de la carte</summary>
                  <div className="cart-tableau__cadre">
                    {mode === 'courbes' && parametre ? (
                      <table className="tableau">
                        <caption className="st-note">
                          {nomSuivis}, {parametre.unite}
                        </caption>
                        <thead>
                          <tr>
                            <th scope="col">Point</th>
                            {plusieurs && <th scope="col">Paramètre</th>}
                            {campagnes.map((c) => (
                              <th key={c.id} scope="col">
                                {c.libelle}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {points.flatMap((p) =>
                            suivis.map(({ parametre: q }) => (
                              <tr key={`${p.cle} ${q.cle}`}>
                                <th scope="row">{p.nom}</th>
                                {plusieurs && <td>{q.nom}</td>}
                                {campagnes.map((c) => {
                                  const m = mesures.get(p.cle)?.find((x) => x.campagne === c.id && x.parametre === q.cle)
                                  const depasse = m && !m.inferieur && q.reference && m.valeur > q.reference.valeur
                                  return (
                                    <td key={c.id} className={depasse ? 'st-depasse' : undefined}>
                                      {m ? `${m.inferieur ? '< ' : ''}${nombre(m.valeur)}${m.detail ? ` (${m.detail})` : ''}` : '–'}
                                    </td>
                                  )
                                })}
                              </tr>
                            )),
                          )}
                        </tbody>
                      </table>
                    ) : (
                      <table className="tableau">
                        <caption className="st-note">
                          {LIBELLES_AGREGAT[reglages.agregat]}, {unitePart}
                        </caption>
                        <thead>
                          <tr>
                            <th scope="col">Point</th>
                            {reglages.agregat === 'derniere' && <th scope="col">Date</th>}
                            {tranches.map((t) => (
                              <th key={t.parametre.cle} scope="col">
                                {t.parametre.nom}
                              </th>
                            ))}
                            <th scope="col">Total</th>
                          </tr>
                        </thead>
                        <tbody>
                          {points.map((p) => {
                            const c = parts.get(p.cle)
                            return (
                              <tr key={p.cle}>
                                <th scope="row">{p.nom}</th>
                                {reglages.agregat === 'derniere' && <td>{c?.date ? formatDate(c.date) : '–'}</td>}
                                {tranches.map((t) => {
                                  const x = c?.parts.find((y) => y.parametre === t.parametre.cle)
                                  return (
                                    <td key={t.parametre.cle} className={x?.depasse ? 'st-depasse' : undefined}>
                                      {x ? (x.quantifie ? nombre(x.valeur) : 'n.q.') : '–'}
                                    </td>
                                  )
                                })}
                                <td>{c ? nombre(c.total) : '–'}</td>
                              </tr>
                            )
                          })}
                        </tbody>
                      </table>
                    )}
                  </div>
                </details>
              </div>
            </div>
          </>
        )}
      </div>
    </section>
  )
}
