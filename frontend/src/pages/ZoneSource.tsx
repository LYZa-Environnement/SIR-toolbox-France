import { useEffect, useMemo, useRef, useState } from 'react'
import AddressSearch from '../components/AddressSearch'
import ZoneDepot from '../components/ZoneDepot'
import Carte, { type ModeCarte } from '../components/zone-source/Carte'
import { BarresGammes, CourbeCouts, CourbeDistribution, CourbePareto, type Repere } from '../components/zone-source/Graphiques'
import type { Repertoire } from '../lib/dossier/acces'
import type { PointDossier } from '../lib/dossier/points'
import { useDossier, usePointsDossier, useSynchroDossier } from '../lib/dossier/useSynchroDossier'
import { lireFeuilles } from '../lib/fichiers'
import { jourIso } from '../lib/format'
import { fromLambert93, ringsOfGeometry, toLambert93 } from '../lib/geo'
import { assembler } from '../lib/modele3d/assemblage'
import { lireSourcesDossier } from '../lib/modele3d/dossier'
import { fr } from '../lib/modele3d/format'
import { lireClasseurLogs } from '../lib/modele3d/logs'
import { construireModele } from '../lib/modele3d/modele'
import type { Source } from '../lib/modele3d/types'
import { LectureImpossible } from '../lib/resultats/parse'
import { lireFichier } from '../lib/suivi/import'
import {
  alleger,
  bilan,
  blocs as calculerBlocs,
  cadre as calculerCadre,
  echantillonsIndicateur,
  LIBELLES_METHODE,
  LIBELLES_NON_DETECTE,
  lireTranches,
  mailles as calculerMailles,
  REGLAGES_DEFAUT,
  routesDe,
  seuilsProposes,
  volumesParTranche,
  zoneAuDessus,
  type Methode,
  type NonDetecte,
  type Reglages,
} from '../lib/zone-source/bilan'
import { coutsParSeuil, estimer, PRIX_DEFAUT, type Destination, type Prix } from '../lib/zone-source/couts'
import { critereIsdi, indicateurParDefaut, indicateurs, porteSols, sourceDesEchantillons, tranchesAuto } from '../lib/zone-source/donnees'
import { bornesParDefaut, distribution } from '../lib/zone-source/distribution'
import { exemple } from '../lib/zone-source/exemple'
import { telechargerZoneSource, type RapportZoneSource } from '../lib/zone-source/export'
import { classerEchantillons, CRITERES_DEFAUT, criteresBornes, FILIERES, ORDRE_FILIERES, type CriteresFilieres, type Filiere } from '../lib/zone-source/filieres'
import { aConfirmer, chercherInstallations, distanceKm, distanceRoutiere, plusProches, type Installation } from '../lib/zone-source/installations'

interface Lieu {
  lat: number
  lon: number
  libelle: string
}

interface Etat {
  fichiers: Source[]
  avecExemple: boolean
  exclues: string[]
  reglages: Reglages
  criteres: CriteresFilieres
  prix: Prix
  /** Coordinates entered, Lambert 93, by borehole key. */
  saisies: Record<string, { x?: number | null; y?: number | null }>
  carte: ModeCarte
  comparer: boolean
  perimetre: 'zone' | 'tout'
  /** Where the treatment sites are looked for, when entered. */
  lieu: Lieu | null
  rayonKm: number
  installations: Installation[]
  recherche: { le: string; rayonKm: number; tronquee: boolean; echecs: number; sansRubriques: number; lus: number } | null
  /** Site chosen for each route (installation id). */
  choix: Partial<Record<Filiere, string>>
}

const ETAT_DEFAUT: Etat = {
  fichiers: [],
  avecExemple: false,
  exclues: [],
  reglages: REGLAGES_DEFAUT,
  criteres: CRITERES_DEFAUT,
  prix: PRIX_DEFAUT,
  saisies: {},
  carte: 'concentration',
  comparer: false,
  perimetre: 'zone',
  lieu: null,
  rayonKm: 50,
  installations: [],
  recherche: null,
  choix: {},
}

const RAYONS = [20, 50, 80, 120]
const METHODES: Methode[] = ['thiessen', 'idw', 'krigeage']
const UNITE = 'mg/kg MS'
const AUCUN_POINT: PointDossier[] = []
const AUCUNE: Source[] = []

const lireNombre = (s: string): number | null => {
  const n = Number(s.replace(/\s/g, '').replace(',', '.'))
  return s.trim() && Number.isFinite(n) ? n : null
}
const lireBornes = (s: string): number[] | null => {
  const v = [...new Set(s.split(/[;\s]+/).map((x) => lireNombre(x)).filter((x): x is number => x !== null && x >= 0))].sort((a, b) => a - b)
  return v.length >= 2 ? v : null
}
const texteListe = (v: number[]) => v.map((x) => String(x).replace('.', ',')).join(' ; ')
const pct = (x: number) => `${fr(Math.round(x * 1000) / 10)} %`
const euros = (x: number | null) => (x === null ? '–' : `${Math.round(x).toLocaleString('fr-FR')} €`)
const tr = (de: number, a: number) => `${fr(de)} – ${fr(a)} m`
/** Volumes, tonnages and masses: whole numbers past ten. */
const ent = (x: number) => (Math.abs(x) >= 10 ? fr(Math.round(x)) : fr(x))

/** A number field that keeps what is typed until it leaves the field. */
function ChampNombre({ valeur, surChange, min, pas, largeur = '7rem', vide = '' }: { valeur: number | null; surChange: (v: number | null) => void; min?: number; pas?: number; largeur?: string; vide?: string }) {
  const [texte, setTexte] = useState<string | null>(null)
  return (
    <input
      type="text"
      inputMode="decimal"
      style={{ width: largeur }}
      placeholder={vide}
      value={texte ?? (valeur === null ? '' : String(valeur).replace('.', ','))}
      onChange={(e) => setTexte(e.target.value)}
      onBlur={() => {
        if (texte === null) return
        const n = lireNombre(texte)
        surChange(n === null ? null : min !== undefined ? Math.max(min, n) : n)
        setTexte(null)
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
      }}
      step={pas}
    />
  )
}

/** A list of numbers ("0 ; 1 ; 2") kept as typed until it leaves the field. */
function ChampListe({ valeur, surChange, lire, largeur = '16rem' }: { valeur: number[]; surChange: (v: number[] | null) => void; lire: (s: string) => number[] | null; largeur?: string }) {
  const [texte, setTexte] = useState<string | null>(null)
  return (
    <input
      type="text"
      style={{ width: largeur, maxWidth: '100%' }}
      value={texte ?? texteListe(valeur)}
      onChange={(e) => setTexte(e.target.value)}
      onBlur={() => {
        if (texte === null) return
        surChange(texte.trim() ? lire(texte) : null)
        setTexte(null)
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
      }}
    />
  )
}

export default function ZoneSource() {
  const [etat, setEtat] = useState<Etat>(ETAT_DEFAUT)
  const [chargement, setChargement] = useState(false)
  const [erreurs, setErreurs] = useState<string[]>([])
  const [rechercheEnCours, setRechercheEnCours] = useState<{ faites: number; total: number } | null>(null)
  const [erreurRecherche, setErreurRecherche] = useState<string | null>(null)
  const [routes, setRoutes] = useState<'attente' | 'cours' | 'erreur' | null>(null)
  const abandon = useRef<AbortController | null>(null)
  const maj = <K extends keyof Etat>(k: K, v: Etat[K]) => setEtat((e) => ({ ...e, [k]: v }))
  const regler = <K extends keyof Reglages>(k: K, v: Reglages[K]) => setEtat((e) => ({ ...e, reglages: { ...e.reglages, [k]: v } }))

  // ---- Dossier ---------------------------------------------------------------------------------
  const dossier = useDossier()
  const repertoire = dossier.etat === 'ouvert' ? dossier.dossier.repertoire : null
  const siteDossier = dossier.etat === 'ouvert' ? dossier.dossier.fiche.site : null
  const etatPoints = usePointsDossier()
  const pointsDossier = etatPoints.etat === 'pret' ? etatPoints.points : AUCUN_POINT
  const [demande, setDemande] = useState(0)
  const [lu, setLu] = useState<{ repertoire: Repertoire; demande: number; sources: Source[]; erreurs: string[]; signature: string } | null>(null)
  useEffect(() => {
    if (!repertoire) return
    let actif = true
    lireSourcesDossier(repertoire)
      .then((l) => {
        if (actif) setLu((avant) => (avant && avant.repertoire === repertoire && avant.signature === l.signature ? { ...avant, demande } : { repertoire, demande, ...l }))
      })
      .catch((e) => actif && setLu({ repertoire, demande, sources: [], erreurs: [`Lecture du dossier impossible : ${(e as Error).message}`], signature: '' }))
    return () => {
      actif = false
    }
  }, [repertoire, demande])
  useEffect(() => {
    const retour = () => {
      if (document.visibilityState === 'visible') setDemande((d) => d + 1)
    }
    document.addEventListener('visibilitychange', retour)
    return () => document.removeEventListener('visibilitychange', retour)
  }, [])
  const luCourant = repertoire && lu?.repertoire === repertoire ? lu : null
  const sourcesDossier = useMemo(() => (luCourant?.sources ?? AUCUNE).filter(porteSols), [luCourant])
  const lectureDossier = !!repertoire && luCourant?.demande !== demande

  useSynchroDossier({
    outil: 'zone-source',
    version: 1,
    etat,
    estVide: !etat.fichiers.length && !etat.avecExemple && !etat.installations.length && JSON.stringify(etat.reglages) === JSON.stringify(REGLAGES_DEFAUT),
    appliquer: (d) => {
      setEtat({
        ...ETAT_DEFAUT,
        ...d,
        reglages: { ...REGLAGES_DEFAUT, ...d.reglages },
        criteres: { ...CRITERES_DEFAUT, ...d.criteres, isdiPlus: { ...CRITERES_DEFAUT.isdiPlus, ...d.criteres?.isdiPlus }, biocentre: { ...CRITERES_DEFAUT.biocentre, ...d.criteres?.biocentre } },
        prix: { ...PRIX_DEFAUT, ...d.prix, acceptation: { ...d.prix?.acceptation } },
      })
      setErreurs([])
    },
  })

  // ---- Data ------------------------------------------------------------------------------------
  const sourceExemple = useMemo(() => (etat.avecExemple ? exemple() : null), [etat.avecExemple])
  const sources = useMemo(() => {
    const liste = [...sourcesDossier.filter((s) => !etat.exclues.includes(s.id)), ...(sourceExemple ? [sourceExemple] : []), ...etat.fichiers]
    const deduite = sourceDesEchantillons(liste)
    return deduite ? [deduite, ...liste] : liste
  }, [sourcesDossier, etat.exclues, sourceExemple, etat.fichiers])
  const donnees = useMemo(() => (sources.length ? assembler(sources, pointsDossier) : null), [sources, pointsDossier])
  const parcellesSite = useMemo(
    () => (siteDossier?.emprise ? ringsOfGeometry(siteDossier.emprise).map((a) => a.map(([lon, lat]) => toLambert93(lat, lon) as [number, number])) : undefined),
    [siteDossier],
  )
  const modele = useMemo(() => {
    if (!donnees?.forages.length) return null
    const sansCoordonnees = donnees.forages.every((f) => f.x === null || f.y === null) && !donnees.pointsDossier.length
    return construireModele(donnees, { sansGeologie: true, saisies: etat.saisies, ...(sansCoordonnees ? { systeme: 'l93' as const } : {}), ...(parcellesSite ? { parcelles: parcellesSite } : {}) })
  }, [donnees, etat.saisies, parcellesSite])

  const listeIndicateurs = useMemo(() => (donnees ? indicateurs(donnees) : []), [donnees])
  const parametre = useMemo(() => {
    const choisi = listeIndicateurs.find((i) => i.parametre.cle === etat.reglages.parametre)
    return (choisi ?? indicateurParDefaut(listeIndicateurs))?.parametre ?? null
  }, [listeIndicateurs, etat.reglages.parametre])
  const critere = parametre ? critereIsdi(parametre) : null
  const criteres = useMemo(() => criteresBornes(etat.criteres), [etat.criteres])
  const classements = useMemo(() => (modele && donnees ? classerEchantillons(modele, donnees.parametresSol, criteres) : null), [modele, donnees, criteres])

  const r = etat.reglages
  const lecture = useMemo(() => (modele && parametre ? echantillonsIndicateur(modele, parametre, r.nonDetecte) : null), [modele, parametre, r.nonDetecte])
  const tranches = useMemo(() => (r.tranches.length >= 2 ? r.tranches : donnees ? tranchesAuto(donnees, parametre?.cle ?? null) : [0, 1]), [r.tranches, donnees, parametre])
  const dist = useMemo(() => (lecture?.echantillons.length ? distribution(lecture.echantillons.map((e) => ({ valeur: e.valeur, inferieur: e.inferieur }))) : null), [lecture])
  const routesEch = useMemo(() => (modele ? routesDe(classements, modele) : []), [classements, modele])
  const mailles = useMemo(() => (lecture ? calculerMailles(lecture.echantillons, tranches, r.agregation, routesEch) : []), [lecture, tranches, r.agregation, routesEch])
  const cadre = useMemo(
    () => (modele && lecture?.echantillons.length ? calculerCadre(modele, lecture.echantillons, { portee: r.portee, marge: r.marge }) : null),
    [modele, lecture, r.portee, r.marge],
  )
  const blocsMethode = useMemo(() => {
    const m = new Map<Methode, ReturnType<typeof calculerBlocs>>()
    if (!cadre || !mailles.length) return m
    for (const methode of METHODES) if (methode === r.methode || etat.comparer) m.set(methode, calculerBlocs(mailles, tranches, cadre, methode))
    return m
  }, [cadre, mailles, tranches, r.methode, etat.comparer])
  const blocs = useMemo(() => blocsMethode.get(r.methode) ?? [], [blocsMethode, r.methode])
  const bornes = useMemo(
    () => r.bornes ?? (dist ? bornesParDefaut(dist.min, dist.max, critere ? [critere.valeur] : []) : [0]),
    [r.bornes, dist, critere],
  )
  const b = useMemo(() => (blocs.length ? bilan(blocs, bornes, r.densiteSeche) : null), [blocs, bornes, r.densiteSeche])
  const proposes = useMemo(() => (b ? seuilsProposes(b, r.ratio, dist?.ruptures ?? []) : []), [b, r.ratio, dist])
  const seuil = r.seuil ?? proposes.find((s) => s.id === 'coude')?.valeur ?? null
  const nTranches = tranches.length - 1
  const zone = useMemo(() => (b && seuil !== null ? zoneAuDessus(blocs, seuil, r.densiteSeche, nTranches, b) : null), [b, blocs, seuil, r.densiteSeche, nTranches])
  const volumesZone = useMemo(() => (seuil !== null ? volumesParTranche(blocs, tranches, seuil) : null), [blocs, tranches, seuil])
  const volumesTout = useMemo(() => volumesParTranche(blocs, tranches, null), [blocs, tranches])
  const comparaison = useMemo(
    () =>
      etat.comparer
        ? METHODES.flatMap((methode) => {
            const bs = blocsMethode.get(methode)
            if (!bs?.length) return []
            const bm = bilan(bs, bornes, r.densiteSeche)
            return [{ methode, bilan: bm, zone: seuil !== null ? zoneAuDessus(bs, seuil, r.densiteSeche, nTranches, bm) : null }]
          })
        : [],
    [etat.comparer, blocsMethode, bornes, r.densiteSeche, seuil, nTranches],
  )

  // ---- Treatment sites and costs -----------------------------------------------------------------
  const lieuDefaut = useMemo<Lieu | null>(() => {
    if (siteDossier) return { lat: siteDossier.lat, lon: siteDossier.lon, libelle: siteDossier.label }
    if (!modele?.georef || !lecture?.echantillons.length) return null
    const xs = lecture.echantillons.map((e) => e.x)
    const ys = lecture.echantillons.map((e) => e.y)
    const [lon, lat] = fromLambert93(modele.origine.x + (Math.min(...xs) + Math.max(...xs)) / 2, modele.origine.y + (Math.min(...ys) + Math.max(...ys)) / 2)
    return { lat, lon, libelle: 'Centre des sondages' }
  }, [siteDossier, modele, lecture])
  const lieu = etat.lieu ?? lieuDefaut
  const volumesPerimetre = etat.perimetre === 'zone' && volumesZone ? volumesZone : volumesTout
  const parFiliere = useMemo(() => {
    const v: Partial<Record<Filiere, number>> = {}
    for (const l of volumesPerimetre) for (const f of ORDRE_FILIERES) if (l.parFiliere[f] > 0) v[f] = (v[f] ?? 0) + l.parFiliere[f]
    return v
  }, [volumesPerimetre])
  const filieresUtiles = ORDRE_FILIERES.filter((f) => f !== 'indetermine' && (parFiliere[f] ?? 0) > 0)
  const proches = useMemo(() => {
    const m = new Map<Filiere, (Installation & { km: number })[]>()
    if (lieu) for (const f of ORDRE_FILIERES) if (f !== 'indetermine') m.set(f, plusProches(etat.installations, f, lieu.lat, lieu.lon, 3))
    return m
  }, [etat.installations, lieu])
  const destinations = useMemo(() => {
    const d: Partial<Record<Filiere, Destination | null>> = {}
    if (!lieu) return d
    for (const f of ORDRE_FILIERES) {
      const choisie = etat.installations.find((i) => i.id === etat.choix[f] && i.filieres.includes(f)) ?? proches.get(f)?.[0]
      d[f] = choisie ? { nom: choisie.nom, km: distanceKm(lieu.lat, lieu.lon, choisie), routeKm: choisie.routeKm ?? null } : null
    }
    return d
  }, [lieu, etat.installations, etat.choix, proches])
  const estimation = useMemo(() => (Object.keys(parFiliere).length ? estimer(parFiliere, r.densiteHumide, etat.prix, destinations) : null), [parFiliere, r.densiteHumide, etat.prix, destinations])
  const couts = useMemo(
    () =>
      b
        ? coutsParSeuil(
            blocs,
            [...bornes.filter((x) => x > 0), ...proposes.map((p) => p.valeur), ...(seuil !== null ? [seuil] : [])],
            b,
            { seche: r.densiteSeche, humide: r.densiteHumide },
            etat.prix,
            destinations,
          )
        : [],
    [b, blocs, bornes, proposes, seuil, r.densiteSeche, r.densiteHumide, etat.prix, destinations],
  )

  async function rechercher() {
    if (!lieu) return
    abandon.current?.abort()
    const c = new AbortController()
    abandon.current = c
    setErreurRecherche(null)
    setRechercheEnCours({ faites: 0, total: 1 })
    try {
      const res = await chercherInstallations(lieu.lat, lieu.lon, etat.rayonKm, c.signal, (faites, total) => setRechercheEnCours({ faites, total }))
      setEtat((e) => ({
        ...e,
        installations: [...e.installations.filter((i) => i.source === 'saisie'), ...res.installations],
        recherche: { le: jourIso(), rayonKm: e.rayonKm, tronquee: res.tronquee, echecs: res.echecs, sansRubriques: res.sansRubriques, lus: res.lus },
      }))
    } catch (e) {
      if (!c.signal.aborted) setErreurRecherche((e as Error).message)
    } finally {
      if (abandon.current === c) setRechercheEnCours(null)
    }
  }

  async function calculerRoutes() {
    if (!lieu) return
    setRoutes('cours')
    const ids = new Set<string>()
    for (const f of filieresUtiles) {
      for (const i of proches.get(f) ?? []) ids.add(i.id)
      if (etat.choix[f]) ids.add(etat.choix[f]!)
    }
    const resultats = new Map<string, { km: number; minutes: number | null } | null>()
    let echecs = 0
    for (const id of ids) {
      const i = etat.installations.find((x) => x.id === id)
      if (!i || i.routeKm != null) continue
      try {
        resultats.set(id, await distanceRoutiere(lieu, i))
      } catch {
        echecs++
      }
    }
    setEtat((e) => ({ ...e, installations: e.installations.map((i) => (resultats.has(i.id) ? { ...i, routeKm: resultats.get(i.id)?.km ?? null, routeMin: resultats.get(i.id)?.minutes ?? null } : i)) }))
    setRoutes(echecs ? 'erreur' : null)
  }

  // Manual site: name, route, address.
  const [nouvelle, setNouvelle] = useState<{ nom: string; filiere: Filiere; lieu: Lieu | null }>({ nom: '', filiere: 'isdi', lieu: null })
  function ajouter() {
    if (!nouvelle.nom.trim() || !nouvelle.lieu) return
    const i: Installation = {
      id: `saisie:${Date.now().toString(36)}`,
      nom: nouvelle.nom.trim(),
      commune: nouvelle.lieu.libelle,
      adresse: nouvelle.lieu.libelle,
      lat: nouvelle.lieu.lat,
      lon: nouvelle.lieu.lon,
      filieres: [nouvelle.filiere],
      sures: [nouvelle.filiere],
      rubriques: [],
      regime: null,
      etat: null,
      source: 'saisie',
      ficheUrl: null,
    }
    setEtat((e) => ({ ...e, installations: [...e.installations, i], choix: { ...e.choix, [nouvelle.filiere]: i.id } }))
    setNouvelle({ nom: '', filiere: nouvelle.filiere, lieu: null })
  }

  async function charger(liste: File[]) {
    setChargement(true)
    const lus: Source[] = []
    const errs: string[] = []
    for (const f of liste) {
      const id = `fichier:${f.name}:${Date.now().toString(36)}${lus.length}`
      try {
        const logs = lireClasseurLogs(await lireFeuilles(f, { cellDates: true }), f.name)
        if (logs) {
          lus.push({ ...logs, id })
          continue
        }
        const fl = await lireFichier(f)
        const lot = fl.lots[0]
        const unites = lot?.lecture.unites.join(' ') ?? ''
        if (fl.type === 'labo' && lot && /\/\s*kg/i.test(unites))
          lus.push({ id, origine: 'fichier', nom: f.name, resume: `Résultats sur sols · ${fl.resume}`, forages: [], parametresSol: [], sols: [{ fichier: f.name, lecture: lot.lecture, date: lot.date }], eaux: null, avertissements: [] })
        else errs.push(`« ${f.name} » : ni classeur de logs, ni rapport du laboratoire sur sols (résultats en mg/kg).`)
      } catch (e) {
        errs.push(e instanceof LectureImpossible ? e.message : `« ${f.name} » : ${(e as Error).message}`)
      }
    }
    setEtat((e) => ({ ...e, fichiers: [...e.fichiers, ...lus] }))
    setErreurs(errs)
    setChargement(false)
  }

  function exporter() {
    if (!b || !parametre) return
    const contexte: [string, string][] = [
      ['Dossier', dossier.etat === 'ouvert' ? dossier.dossier.fiche.nom : '–'],
      ['Site', lieu?.libelle ?? '–'],
      ['Indicateur', `${parametre.nom} (${UNITE}) ; résultats < LQ pris à ${LIBELLES_NON_DETECTE[r.nonDetecte]}`],
      ['Tranches de profondeur', tranches.slice(0, -1).map((de, k) => tr(de, tranches[k + 1])).join(' ; ')],
      ['Méthode', `${LIBELLES_METHODE[r.methode]} ; ${r.agregation === 'max' ? 'maximum' : 'moyenne pondérée par l’épaisseur'} des échantillons d’un sondage dans une tranche`],
      ['Emprise', cadre ? `${cadre.origine === 'parcelles' ? 'parcelles du site' : `enveloppe des sondages élargie de ${fr(cadre.marge)} m`} ; portée d’un sondage ${fr(cadre.portee)} m` : '–'],
      ['Masses volumiques', `${fr(r.densiteSeche)} t/m³ sèche (bilan massique) ; ${fr(r.densiteHumide)} t/m³ en place (tonnages)`],
      ['Seuil de coupure théorique', seuil === null ? '–' : `${fr(seuil)} ${UNITE}`],
    ]
    const rp: RapportZoneSource = {
      titre: `Pollution concentrée et terres à excaver — ${parametre.nom}`,
      indicateur: parametre.nom,
      contexte,
      distribution: dist,
      bilan: b,
      seuils: proposes,
      zone,
      tranches,
      volumesZone,
      volumesTout,
      densiteHumide: r.densiteHumide,
      echantillons: lecture?.echantillons ?? [],
      mailles,
      classements,
      installations: filieresUtiles.map((f) => ({ filiere: f, liste: proches.get(f) ?? [] })),
      estimation,
      couts,
      comparaison: comparaison.map((c) => ({ methode: c.methode, volume: c.bilan.volume, masse: c.bilan.masse, zone: c.zone })),
    }
    void telechargerZoneSource(rp, `Pollution concentrée ${parametre.nom.replace(/[^\p{L}\p{N} -]+/gu, ' ').trim()} ${jourIso()}.xlsx`)
  }

  const sansPlace = modele?.points.filter((p) => !p.place && p.forage?.echantillons.length) ?? []
  const avertissements = [
    ...(donnees?.avertissements.filter((a) => /sol|échantillon|coordonn|parcelle/i.test(a)) ?? []),
    ...(modele?.avertissements.filter((a) => !/Sans coordonnées/.test(a)) ?? []),
    ...(lecture?.uniteInconnue ? [`${parametre?.nom} : unité non convertible en mg/kg, pas de bilan massique possible.`] : []),
  ]
  const peuDeSondages = tranches.slice(0, -1).flatMap((de, t) => {
    const n = mailles.filter((m) => m.tranche === t).length
    return n > 0 && n < 3 ? [`${tr(de, tranches[t + 1])} : ${n} sondage(s) seulement`] : []
  })
  const indetermine = volumesPerimetre.reduce((s, l) => s + l.parFiliere.indetermine, 0)
  const reperes: Repere[] = b
    ? [
        ...proposes
          .filter((p) => p.valeur !== seuil)
          .map((p) => {
            const z = zoneAuDessus(blocs, p.valeur, r.densiteSeche, nTranches, b)
            return { libelle: fr(p.valeur), volume: z.partVolume, masse: z.partMasse }
          }),
        ...(zone ? [{ libelle: `seuil ${fr(zone.seuil)} : ${pct(zone.partMasse)} de la masse dans ${pct(zone.partVolume)} du volume`, volume: zone.partVolume, masse: zone.partMasse, fort: true }] : []),
      ]
    : []

  return (
    <>
      <section className="section">
        <div className="container">
          <p className="eyebrow">Synthèse · plan de gestion</p>
          <h1 style={{ maxWidth: '24ch' }}>Pollution concentrée et terres à excaver</h1>
          <p className="lede">
            Délimiter la pollution concentrée des sols au sens de la méthodologie nationale (avril 2017, § 3.2.1) : distribution des concentrations, cartographie par
            tranche de profondeur en polygones de Thiessen, bilan massique et courbe de Pareto, seuil de coupure théorique. Puis les volumes de terres par tranche et par
            filière d’évacuation, les installations de traitement les plus proches et un ordre de grandeur des coûts pour le bilan coûts-avantages.
          </p>

          <h2 className="etape">
            <span>1</span> Données
          </h2>
          <div className="card">
            <div className="st-entete-carte">
              <strong>Dossier d’étude</strong>
              {repertoire && (
                <button type="button" className="btn btn--ghost btn--petit" onClick={() => setDemande((d) => d + 1)} disabled={lectureDossier}>
                  {lectureDossier ? 'Lecture…' : 'Relire le dossier'}
                </button>
              )}
            </div>
            {!repertoire ? (
              <p className="st-note">
                Ouvrez un dossier d’étude (bandeau « Dossier ») : l’outil reprend les sols de Logs de forage (échantillons et résultats rattachés) et de Résultats labo, les
                points d’investigation (coordonnées) et les parcelles du site.
              </p>
            ) : sourcesDossier.length === 0 && !lectureDossier ? (
              <p className="st-note">Aucun résultat sur sols dans ce dossier pour l’instant : utilisez Logs de forage ou Résultats labo (sols), ou déposez les fichiers ci-dessous.</p>
            ) : (
              <ul className="m3d-liste-sources">
                {sourcesDossier.map((s) => (
                  <li key={s.id}>
                    <label className="st-coche">
                      <input type="checkbox" checked={!etat.exclues.includes(s.id)} onChange={(e) => maj('exclues', e.target.checked ? etat.exclues.filter((i) => i !== s.id) : [...etat.exclues, s.id])} />
                      <strong>{s.nom}</strong>
                    </label>
                    <span className="st-note">{s.resume}</span>
                  </li>
                ))}
                {pointsDossier.length > 0 && (
                  <li>
                    <strong>Points d’investigation</strong> <span className="st-note">{pointsDossier.length} point(s) : coordonnées des sondages en Lambert 93</span>
                  </li>
                )}
                {siteDossier?.emprise && (
                  <li>
                    <strong>Parcelles du site</strong> <span className="st-note">les volumes de terres y sont limités</span>
                  </li>
                )}
              </ul>
            )}
            {luCourant?.erreurs.map((e) => (
              <p key={e} role="alert" className="alerte">
                {e}
              </p>
            ))}
          </div>

          <ZoneDepot
            multiple
            chargement={chargement}
            libelleChargement="Lecture…"
            titre="Ou déposez ici les fichiers, en une ou plusieurs fois"
            aide={
              <>
                Classeur de saisie des logs (format ERM) ou rapports du laboratoire sur sols. Les échantillons sont rattachés aux sondages par leur nom, « S3 (0,5-1 m) » :
                un rapport seul suffit, les sondages étant placés par les points d’investigation du dossier ou par les coordonnées saisies ci-dessous. Les fichiers sont lus
                dans votre navigateur et ne sont envoyés nulle part.
              </>
            }
            onFichiers={(f) => void charger(f)}
            actions={(choisir) => (
              <div className="st-boutons">
                <button type="button" className="btn" onClick={choisir} disabled={chargement}>
                  Choisir des fichiers
                </button>
                {!etat.avecExemple && (
                  <button type="button" className="btn btn--ghost" onClick={() => maj('avecExemple', true)}>
                    Essayer avec un exemple
                  </button>
                )}
              </div>
            )}
          />
          {erreurs.map((e) => (
            <p key={e} role="alert" className="alerte">
              {e}
            </p>
          ))}
          {(etat.fichiers.length > 0 || etat.avecExemple) && (
            <div className="card" style={{ marginTop: '1rem' }}>
              <div className="st-entete-carte">
                <strong>Fichiers déposés</strong>
                <button type="button" className="btn btn--ghost btn--petit" onClick={() => setEtat((e) => ({ ...e, fichiers: [], avecExemple: false }))}>
                  Tout retirer
                </button>
              </div>
              <ul className="m3d-liste-sources">
                {sourceExemple && (
                  <li>
                    <strong>{sourceExemple.nom}</strong> <span className="st-note">{sourceExemple.resume}</span>{' '}
                    <button type="button" className="btn btn--ghost btn--petit" onClick={() => maj('avecExemple', false)}>
                      Retirer
                    </button>
                  </li>
                )}
                {etat.fichiers.map((s) => (
                  <li key={s.id}>
                    <strong>{s.nom}</strong> <span className="st-note">{s.resume}</span>{' '}
                    <button type="button" className="btn btn--ghost btn--petit" onClick={() => maj('fichiers', etat.fichiers.filter((x) => x.id !== s.id))}>
                      Retirer
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {sansPlace.length > 0 && (
            <div className="card" style={{ marginTop: '1rem' }}>
              <strong>Sondages sans coordonnées</strong>
              <p className="st-note">
                Ils restent hors du bilan. Chargez les points d’investigation du dossier, ou saisissez leurs coordonnées en Lambert 93 (m) :
              </p>
              <div className="tableau-defile">
                <table className="tableau">
                  <thead>
                    <tr>
                      <th>Sondage</th>
                      <th>X (m)</th>
                      <th>Y (m)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sansPlace.map((p) => (
                      <tr key={p.cle}>
                        <td>{p.nom}</td>
                        {(['x', 'y'] as const).map((k) => (
                          <td key={k}>
                            <ChampNombre valeur={etat.saisies[p.cle]?.[k] ?? null} surChange={(v) => maj('saisies', { ...etat.saisies, [p.cle]: { ...etat.saisies[p.cle], [k]: v } })} largeur="9rem" />
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
          {avertissements.length > 0 && (
            <ul className="zs-avertissements">
              {avertissements.map((a) => (
                <li key={a}>{a}</li>
              ))}
            </ul>
          )}
        </div>
      </section>

      {donnees && !listeIndicateurs.length && (
        <section className="section" style={{ paddingTop: 0 }}>
          <div className="container">
            <p className="alerte">Aucun paramètre sur sol brut en mg/kg avec au moins trois résultats : rien à cartographier.</p>
          </div>
        </section>
      )}

      {parametre && lecture && (
        <section className="section" style={{ paddingTop: 0 }}>
          <div className="container">
            <h2 className="etape">
              <span>2</span> Indicateur et découpage
            </h2>
            <div className="card zs-reglages">
              <label className="champ">
                Polluant suivi (indicateur)
                <select value={parametre.cle} onChange={(e) => setEtat((x) => ({ ...x, reglages: { ...x.reglages, parametre: e.target.value, seuil: null, bornes: null } }))}>
                  {listeIndicateurs.map((i) => (
                    <option key={i.parametre.cle} value={i.parametre.cle}>
                      {i.parametre.nom} — {i.quantifies}/{i.resultats} quantifiés, max {fr(i.max)} mg/kg
                    </option>
                  ))}
                </select>
              </label>
              <label className="champ">
                Résultats &lt; LQ pris à
                <select value={r.nonDetecte} onChange={(e) => regler('nonDetecte', e.target.value as NonDetecte)}>
                  {(Object.keys(LIBELLES_NON_DETECTE) as NonDetecte[]).map((k) => (
                    <option key={k} value={k}>
                      {LIBELLES_NON_DETECTE[k]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="champ">
                Tranches de profondeur (m, sous le terrain)
                <ChampListe valeur={tranches} lire={lireTranches} surChange={(v) => regler('tranches', v ?? [])} />
              </label>
              <label className="champ">
                Cartographie
                <select value={r.methode} onChange={(e) => regler('methode', e.target.value as Methode)}>
                  {METHODES.map((m) => (
                    <option key={m} value={m}>
                      {LIBELLES_METHODE[m]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="champ">
                Plusieurs échantillons dans une tranche
                <select value={r.agregation} onChange={(e) => regler('agregation', e.target.value as Reglages['agregation'])}>
                  <option value="moyenne">moyenne pondérée par l’épaisseur</option>
                  <option value="max">maximum</option>
                </select>
              </label>
              <label className="champ">
                Portée d’un sondage (m)
                <ChampNombre valeur={r.portee} surChange={(v) => regler('portee', v && v > 0 ? v : null)} vide={cadre ? fr(cadre.portee) : ''} />
              </label>
              {cadre?.origine === 'forages' && (
                <label className="champ">
                  Marge autour des sondages (m)
                  <ChampNombre valeur={r.marge} surChange={(v) => regler('marge', v !== null && v >= 0 ? v : null)} vide={fr(cadre.marge)} />
                </label>
              )}
              <label className="champ">
                Masse volumique sèche (t/m³)
                <ChampNombre valeur={r.densiteSeche} surChange={(v) => regler('densiteSeche', v && v > 0 ? v : REGLAGES_DEFAUT.densiteSeche)} />
              </label>
              <label className="champ">
                Masse volumique en place (t/m³)
                <ChampNombre valeur={r.densiteHumide} surChange={(v) => regler('densiteHumide', v && v > 0 ? v : REGLAGES_DEFAUT.densiteHumide)} />
              </label>
            </div>
            <p className="st-note">
              {lecture.echantillons.length} échantillons de {new Set(lecture.echantillons.map((e) => e.cle)).size} sondages
              {cadre && (
                <>
                  {' '}
                  · emprise : {cadre.origine === 'parcelles' ? 'parcelles du site' : `enveloppe des sondages élargie de ${fr(cadre.marge)} m (pas de parcelles dans le dossier)`} · espacement médian des
                  sondages {fr(cadre.espacement)} m ; au-delà de {fr(cadre.portee)} m d’un sondage, le terrain n’est pas caractérisé
                </>
              )}
              {critere && ` · ${critere.libelle} ${fr(critere.valeur)} mg/kg`}
            </p>
            {lecture.sansCoordonnees.length > 0 && <p className="alerte">Sans coordonnées, hors du bilan : {lecture.sansCoordonnees.join(', ')}.</p>}
            {peuDeSondages.length > 0 && <p className="alerte">Tranches peu renseignées, cartographie fragile : {peuDeSondages.join(' ; ')}.</p>}

            {dist && (
              <>
                <h2 className="etape">
                  <span>3</span> Distribution des concentrations
                </h2>
                <div className="zs-deux">
                  <CourbeDistribution d={dist} seuil={seuil} unite={UNITE} />
                  <div>
                    <table className="tableau zs-stats">
                      <tbody>
                        <tr>
                          <th>Analyses</th>
                          <td>
                            {dist.n} ({dist.quantifies} quantifiées)
                          </td>
                        </tr>
                        <tr>
                          <th>Minimum – maximum</th>
                          <td>
                            {fr(dist.min)} – {fr(dist.max)} mg/kg
                          </td>
                        </tr>
                        <tr>
                          <th>Moyenne arithmétique</th>
                          <td>{fr(dist.moyenne)} mg/kg</td>
                        </tr>
                        {dist.percentiles.map((p) => (
                          <tr key={p.p}>
                            <th>Percentile {Math.round(p.p * 100)}</th>
                            <td>{fr(p.valeur)} mg/kg</td>
                          </tr>
                        ))}
                        <tr>
                          <th>Ruptures de pente</th>
                          <td>{dist.ruptures.length ? dist.ruptures.map((x) => `${fr(x)} mg/kg`).join(' ; ') : 'aucune : population homogène, ou prélèvements concentrés sur une seule gamme'}</td>
                        </tr>
                      </tbody>
                    </table>
                    <p className="st-note">
                      Méthodologie, § 3.2.1.b : les ruptures de pente séparent des gammes de concentrations ; recherchées sur le diagramme de probabilité log-normal (Sinclair,
                      1974). Une première lecture, qui ne tient pas compte de la répartition spatiale : elle ne fait pas seule un seuil de coupure.
                    </p>
                  </div>
                </div>
              </>
            )}

            {cadre && b && (
              <>
                <h2 className="etape">
                  <span>4</span> Cartographie par tranche
                </h2>
                <div className="zs-barre">
                  <div className="zs-bascule" role="group" aria-label="Couleur des cellules">
                    {(['concentration', 'filiere'] as ModeCarte[]).map((m) => (
                      <button key={m} type="button" className={`btn btn--petit${etat.carte === m ? '' : ' btn--ghost'}`} aria-pressed={etat.carte === m} onClick={() => maj('carte', m)}>
                        {m === 'concentration' ? 'Concentrations' : 'Filières'}
                      </button>
                    ))}
                  </div>
                  <span className="st-note">{LIBELLES_METHODE[r.methode]}</span>
                </div>
                <Carte blocs={blocs} mailles={mailles} cadre={cadre} tranches={tranches} bornes={bornes} seuil={seuil} unite="mg/kg" mode={etat.carte} />

                <h2 className="etape">
                  <span>5</span> Bilan massique et seuil de coupure
                </h2>
                <p>
                  {ent(b.volume)} m³ de terres caractérisées contiennent <strong>{ent(b.masse)} kg</strong> de polluant ({parametre.nom}), à la concentration moyenne de{' '}
                  {fr(b.moyenne)} mg/kg.
                </p>
                <div className="zs-deux">
                  <CourbePareto
                    courbes={
                      etat.comparer && comparaison.length > 1
                        ? comparaison.map((c) => ({ nom: LIBELLES_METHODE[c.methode].replace(/ \(.*\)$/, ''), points: alleger(c.bilan.courbe) }))
                        : [{ nom: LIBELLES_METHODE[r.methode], points: alleger(b.courbe) }]
                    }
                    reperes={reperes}
                  />
                  <BarresGammes classes={b.classes} unite="mg/kg" />
                </div>
                <label className="st-coche" style={{ marginTop: '0.5rem' }}>
                  <input type="checkbox" checked={etat.comparer} onChange={(e) => maj('comparer', e.target.checked)} /> Comparer les trois méthodes de cartographie (la délimitation
                  gagne à reposer sur deux méthodes au moins qui convergent)
                </label>
                {etat.comparer && comparaison.length > 1 && (
                  <div className="tableau-defile">
                    <table className="tableau">
                      <thead>
                        <tr>
                          <th>Méthode</th>
                          <th>Volume (m³)</th>
                          <th>Masse (kg)</th>
                          <th>Au-dessus du seuil : volume</th>
                          <th>Part du volume</th>
                          <th>Part de la masse</th>
                        </tr>
                      </thead>
                      <tbody>
                        {comparaison.map((c) => (
                          <tr key={c.methode}>
                            <td>{LIBELLES_METHODE[c.methode]}</td>
                            <td>{ent(c.bilan.volume)}</td>
                            <td>{ent(c.bilan.masse)}</td>
                            <td>{c.zone ? `${ent(c.zone.volume)} m³` : '–'}</td>
                            <td>{c.zone ? pct(c.zone.partVolume) : '–'}</td>
                            <td>{c.zone ? pct(c.zone.partMasse) : '–'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                <h3 className="zs-sous">Seuil de coupure théorique</h3>
                <div className="zs-seuils">
                  {proposes.map((p) => {
                    const z = zoneAuDessus(blocs, p.valeur, r.densiteSeche, nTranches, b)
                    return (
                      <label key={p.id} className={`zs-seuil-choix${seuil === p.valeur ? ' zs-seuil-choix--actif' : ''}`}>
                        <input type="radio" name="seuil" checked={seuil === p.valeur} onChange={() => regler('seuil', p.valeur)} />
                        <span>
                          <strong>
                            {fr(p.valeur)} mg/kg — {p.libelle}
                          </strong>
                          <br />
                          <span className="st-note">
                            {pct(z.partMasse)} de la masse dans {pct(z.partVolume)} du volume ({ent(z.volume)} m³) · {p.detail}
                          </span>
                        </span>
                      </label>
                    )
                  })}
                  <label className="zs-seuil-choix">
                    <span>
                      <strong>Autre seuil (mg/kg)</strong>{' '}
                      <ChampNombre valeur={proposes.some((p) => p.valeur === seuil) ? null : seuil} surChange={(v) => regler('seuil', v !== null && v >= 0 ? v : null)} min={0} />
                    </span>
                  </label>
                  <label className="champ">
                    Rapport % masse / % volume visé
                    <ChampNombre valeur={r.ratio} surChange={(v) => regler('ratio', v && v > 1 ? v : 2)} largeur="5rem" />
                  </label>
                </div>
                <p className="st-note">
                  Le long de la courbe de Pareto, la pente vaut C / C̄ (C̄ : concentration moyenne des terres) : au-dessus du coude, chaque m³ porte plus que sa part de la
                  masse. Le seuil de coupure théorique est défini indépendamment de la mobilité, des techniques, des usages, des risques et des coûts ; les objectifs de
                  réhabilitation en tiennent compte ensuite (§ 3.3). Les phases pures et produits purs se gèrent en priorité, indépendamment du bilan massique (§ 3.2.1.e).
                </p>

                {zone && (
                  <div className="card zs-zone">
                    <strong>
                      Pollution concentrée : {parametre.nom} ≥ {fr(zone.seuil)} mg/kg
                    </strong>
                    <div className="zs-chiffres">
                      <span>
                        <b>{ent(zone.volume)} m³</b> en place ({pct(zone.partVolume)} du volume)
                      </span>
                      <span>
                        <b>{ent(zone.volume * r.densiteHumide)} t</b> à {fr(r.densiteHumide)} t/m³
                      </span>
                      <span>
                        <b>{ent(zone.masse)} kg</b> de polluant ({pct(zone.partMasse)} de la masse)
                      </span>
                      {zone.rapport !== null && (
                        <span>
                          rapport % masse / % volume <b>{fr(zone.rapport)}</b>
                        </span>
                      )}
                    </div>
                  </div>
                )}

                <details className="zs-details">
                  <summary>Tableau du bilan massique par gamme (méthodologie, tableau 7)</summary>
                  <label className="champ" style={{ margin: '0.6rem 0' }}>
                    Bornes des gammes (mg/kg)
                    <ChampListe valeur={bornes} lire={lireBornes} surChange={(v) => regler('bornes', v)} largeur="28rem" />
                  </label>
                  <div className="tableau-defile">
                    <table className="tableau">
                      <thead>
                        <tr>
                          <th>Gamme (mg/kg)</th>
                          <th>Volume (m³)</th>
                          <th>% volume</th>
                          <th>% volume cumulé</th>
                          <th>Masse (kg)</th>
                          <th>% masse</th>
                          <th>% masse cumulée</th>
                          <th>% masse / % volume</th>
                        </tr>
                      </thead>
                      <tbody>
                        {b.classes.map((l) => (
                          <tr key={l.de} className={seuil !== null && l.de >= seuil ? 'zs-ligne-zone' : ''}>
                            <td>{l.a === null ? `≥ ${fr(l.de)}` : `${fr(l.de)} – ${fr(l.a)}`}</td>
                            <td>{ent(l.volume)}</td>
                            <td>{pct(l.partVolume)}</td>
                            <td>{pct(l.partVolumeCumulee)}</td>
                            <td>{ent(l.masse)}</td>
                            <td>{pct(l.partMasse)}</td>
                            <td>{pct(l.partMasseCumulee)}</td>
                            <td>{l.rapport === null ? '–' : fr(l.rapport)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <p className="st-note">Cumuls depuis la gamme la plus concentrée. Masse = volume × masse volumique sèche × concentration.</p>
                </details>

                <h2 className="etape">
                  <span>6</span> Terres par tranche et par filière
                </h2>
                <div className="zs-barre">
                  <div className="zs-bascule" role="group" aria-label="Terres comptées">
                    <button type="button" className={`btn btn--petit${etat.perimetre === 'zone' ? '' : ' btn--ghost'}`} aria-pressed={etat.perimetre === 'zone'} onClick={() => maj('perimetre', 'zone')} disabled={!zone}>
                      Pollution concentrée
                    </button>
                    <button type="button" className={`btn btn--petit${etat.perimetre === 'tout' ? '' : ' btn--ghost'}`} aria-pressed={etat.perimetre === 'tout'} onClick={() => maj('perimetre', 'tout')}>
                      Toutes les terres des tranches
                    </button>
                  </div>
                </div>
                {!classements && <p className="alerte">Moins de trois critères ISDI parmi les résultats sur sols : les filières ne peuvent pas être proposées (volumes « indéterminé »).</p>}
                <div className="tableau-defile">
                  <table className="tableau zs-filieres">
                    <thead>
                      <tr>
                        <th>Tranche</th>
                        <th>Total</th>
                        {ORDRE_FILIERES.filter((f) => volumesPerimetre.some((l) => l.parFiliere[f] > 0)).map((f) => (
                          <th key={f}>
                            <i className="zs-pastille" style={{ background: FILIERES[f].couleur }} /> {FILIERES[f].court}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {[...volumesPerimetre, null].map((l, k) => {
                        const total = l ?? {
                          de: tranches[0],
                          a: tranches[tranches.length - 1],
                          volume: volumesPerimetre.reduce((s, x) => s + x.volume, 0),
                          parFiliere: Object.fromEntries(ORDRE_FILIERES.map((f) => [f, volumesPerimetre.reduce((s, x) => s + x.parFiliere[f], 0)])) as Record<Filiere, number>,
                        }
                        return (
                          <tr key={k} className={l ? '' : 'zs-total'}>
                            <td>{l ? tr(l.de, l.a) : 'Total'}</td>
                            <td>
                              {ent(total.volume)} m³
                              <br />
                              <span className="st-note">{ent(total.volume * r.densiteHumide)} t</span>
                            </td>
                            {ORDRE_FILIERES.filter((f) => volumesPerimetre.some((x) => x.parFiliere[f] > 0)).map((f) => (
                              <td key={f}>
                                {total.parFiliere[f] > 0 ? (
                                  <>
                                    {ent(total.parFiliere[f])} m³
                                    <br />
                                    <span className="st-note">{ent(total.parFiliere[f] * r.densiteHumide)} t</span>
                                  </>
                                ) : (
                                  '–'
                                )}
                              </td>
                            ))}
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
                <p className="st-note">
                  Chaque cellule prend la filière la plus contraignante des échantillons de son sondage dans la tranche. Orientation indicative : le caractère dangereux dépend
                  des propriétés HP 1 à HP 15, pas de la seule lixiviation, et l’exploitant de l’installation receveuse a le dernier mot.
                  {indetermine > 0 && ` ${ent(indetermine)} m³ restent indéterminés : pack ISDI à compléter.`}
                </p>

                <details className="zs-details">
                  <summary>Critères des filières</summary>
                  <div className="zs-criteres">
                    <fieldset>
                      <legend>
                        <label className="st-coche">
                          <input
                            type="checkbox"
                            checked={etat.criteres.isdiPlus.actif}
                            onChange={(e) => maj('criteres', { ...etat.criteres, isdiPlus: { ...etat.criteres.isdiPlus, actif: e.target.checked } })}
                          />{' '}
                          ISDI+ (seuils adaptés par l’arrêté préfectoral de l’ISDI)
                        </label>
                      </legend>
                      <label className="champ">
                        Facteur sur la lixiviation (sauf COT sur éluat), 3 au plus
                        <ChampNombre valeur={criteres.isdiPlus.facteurLixiviation} surChange={(v) => maj('criteres', { ...etat.criteres, isdiPlus: { ...etat.criteres.isdiPlus, facteurLixiviation: v ?? 3 } })} largeur="5rem" />
                      </label>
                      <label className="champ">
                        Facteur sur le COT en contenu total, 2 au plus
                        <ChampNombre valeur={criteres.isdiPlus.facteurCot} surChange={(v) => maj('criteres', { ...etat.criteres, isdiPlus: { ...etat.criteres.isdiPlus, facteurCot: v ?? 2 } })} largeur="5rem" />
                      </label>
                      <p className="st-note">Arrêté du 12 décembre 2014, article 6 : à régler sur l’arrêté préfectoral de l’ISDI visée.</p>
                    </fieldset>
                    <fieldset>
                      <legend>
                        <label className="st-coche">
                          <input
                            type="checkbox"
                            checked={etat.criteres.biocentre.actif}
                            onChange={(e) => maj('criteres', { ...etat.criteres, biocentre: { ...etat.criteres.biocentre, actif: e.target.checked } })}
                          />{' '}
                          Biocentre (traitement biologique des terres)
                        </label>
                      </legend>
                      {(['hctMax', 'hapMax', 'btexMax'] as const).map((k) => (
                        <label key={k} className="champ">
                          {k === 'hctMax' ? 'HCT C10-C40' : k === 'hapMax' ? 'HAP (somme)' : 'BTEX'} au plus (mg/kg)
                          <ChampNombre valeur={etat.criteres.biocentre[k]} surChange={(v) => maj('criteres', { ...etat.criteres, biocentre: { ...etat.criteres.biocentre, [k]: v ?? CRITERES_DEFAUT.biocentre[k] } })} />
                        </label>
                      ))}
                      <p className="st-note">
                        Sans valeur réglementaire : valeurs par défaut à remplacer par les conditions d’acceptation des biocentres consultés. Au-delà, traitement thermique.
                      </p>
                    </fieldset>
                    <fieldset>
                      <legend>Polluants organiques persistants</legend>
                      <label className="champ">
                        PCB à partir de (mg/kg) : destruction
                        <ChampNombre valeur={etat.criteres.pcbPop} surChange={(v) => maj('criteres', { ...etat.criteres, pcbPop: v ?? 50 })} largeur="5rem" />
                      </label>
                      <p className="st-note">Règlement (UE) 2019/1021, annexe IV : 50 mg/kg.</p>
                    </fieldset>
                  </div>
                </details>

                {classements && (
                  <details className="zs-details">
                    <summary>Filière de chaque échantillon ({classements.length})</summary>
                    <div className="tableau-defile">
                      <table className="tableau zs-motifs">
                        <thead>
                          <tr>
                            <th>Échantillon</th>
                            <th>Filière</th>
                            <th>Motifs</th>
                          </tr>
                        </thead>
                        <tbody>
                          {[...classements]
                            .sort((x, y) => x.forage.localeCompare(y.forage, 'fr', { numeric: true }) || x.echantillon.localeCompare(y.echantillon, 'fr', { numeric: true }))
                            .map((c) => (
                              <tr key={`${c.cle}\u0001${c.echantillon}`}>
                                <td>{c.echantillon}</td>
                                <td>
                                  <i className="zs-pastille" style={{ background: FILIERES[c.filiere].couleur }} /> {FILIERES[c.filiere].court}
                                  {!c.complet && c.filiere !== 'indetermine' && <span className="st-note"> (au moins, pack incomplet)</span>}
                                </td>
                                <td className="st-note">{[...c.motifs, ...c.remarques].join(' · ') || 'tous les critères ISDI respectés'}</td>
                              </tr>
                            ))}
                        </tbody>
                      </table>
                    </div>
                  </details>
                )}

                <h2 className="etape">
                  <span>7</span> Installations de traitement les plus proches
                </h2>
                <div className="card">
                  {lieu ? (
                    <p style={{ margin: 0 }}>
                      Depuis <strong>{lieu.libelle}</strong>{' '}
                      <span className="st-note">
                        ({lieu.lat.toFixed(5)}, {lieu.lon.toFixed(5)})
                      </span>
                      {etat.lieu && (
                        <button type="button" className="btn btn--ghost btn--petit" style={{ marginLeft: '0.5rem' }} onClick={() => maj('lieu', null)}>
                          Revenir au site
                        </button>
                      )}
                    </p>
                  ) : (
                    <p className="st-note">Site sans coordonnées connues : saisissez son adresse.</p>
                  )}
                  <details style={{ marginTop: '0.4rem' }}>
                    <summary className="st-note">Chercher depuis une autre adresse</summary>
                    <div style={{ maxWidth: '32rem', marginTop: '0.5rem' }}>
                      <AddressSearch onSelect={(s) => maj('lieu', { lat: s.lat, lon: s.lon, libelle: s.label })} />
                    </div>
                  </details>
                  <div className="zs-barre" style={{ marginTop: '0.8rem' }}>
                    <label className="champ">
                      Rayon
                      <select value={etat.rayonKm} onChange={(e) => maj('rayonKm', Number(e.target.value))}>
                        {RAYONS.map((x) => (
                          <option key={x} value={x}>
                            {x} km
                          </option>
                        ))}
                      </select>
                    </label>
                    <button type="button" className="btn" disabled={!lieu || !!rechercheEnCours} onClick={() => void rechercher()}>
                      {rechercheEnCours ? `Recherche… ${rechercheEnCours.faites}/${rechercheEnCours.total}` : etat.recherche ? 'Relancer la recherche Géorisques' : 'Rechercher sur Géorisques'}
                    </button>
                    <button type="button" className="btn btn--ghost" disabled={!lieu || routes === 'cours' || !etat.installations.length} onClick={() => void calculerRoutes()}>
                      {routes === 'cours' ? 'Calcul…' : 'Distances par la route'}
                    </button>
                  </div>
                  {erreurRecherche && (
                    <p role="alert" className="alerte">
                      {erreurRecherche}
                    </p>
                  )}
                  {routes === 'erreur' && <p className="alerte">Certaines distances par la route n’ont pas pu être calculées (service d’itinéraire de l’IGN).</p>}
                  {etat.recherche && (
                    <p className="st-note">
                      Recherche du {etat.recherche.le} dans un rayon de {etat.recherche.rayonKm} km : {etat.installations.filter((i) => i.source === 'georisques').length} installation(s)
                      retenue(s) parmi {etat.recherche.lus} fiches lues.
                      {etat.recherche.tronquee && ' Zone dense : une partie des fiches n’a pas été lue, des installations peuvent manquer.'}
                      {etat.recherche.echecs > 0 && ` ${etat.recherche.echecs} requête(s) sans réponse.`}
                      {etat.recherche.lus > 0 && etat.recherche.sansRubriques === etat.recherche.lus && ' L’API n’a donné aucune rubrique : installations reconnues à leur nom seulement.'}
                    </p>
                  )}
                </div>

                {filieresUtiles.length > 0 && (
                  <div className="zs-installations">
                    {filieresUtiles.map((f) => {
                      const liste = proches.get(f) ?? []
                      const choisie = etat.choix[f] ?? liste[0]?.id
                      return (
                        <div key={f} className="card">
                          <strong>
                            <i className="zs-pastille" style={{ background: FILIERES[f].couleur }} /> {FILIERES[f].libelle}
                          </strong>
                          <span className="st-note"> · {ent(parFiliere[f] ?? 0)} m³</span>
                          {liste.length ? (
                            <ul className="zs-liste-installations">
                              {liste.map((i) => (
                                <li key={i.id}>
                                  <label className="st-coche">
                                    <input type="radio" name={`dest-${f}`} checked={choisie === i.id} onChange={() => maj('choix', { ...etat.choix, [f]: i.id })} />
                                    <span>
                                      <strong>{i.nom}</strong> <span className="st-note">{i.commune}</span>
                                      <br />
                                      <span className="st-note">
                                        {fr(i.km)} km à vol d’oiseau
                                        {i.routeKm != null && ` · ${fr(i.routeKm)} km par la route${i.routeMin != null ? ` (${Math.round(i.routeMin)} min)` : ''}`}
                                        {i.rubriques.length > 0 && ` · rubriques ${i.rubriques.join(', ')}`}
                                        {aConfirmer(i, f) && ' · filière à confirmer'}
                                        {i.source === 'saisie' && ' · saisie'}
                                      </span>
                                      {i.ficheUrl && (
                                        <>
                                          {' '}
                                          <a href={i.ficheUrl} target="_blank" rel="noreferrer" className="st-note">
                                            fiche Géorisques
                                          </a>
                                        </>
                                      )}
                                    </span>
                                  </label>
                                </li>
                              ))}
                            </ul>
                          ) : (
                            <p className="st-note">{etat.recherche ? `Aucune dans un rayon de ${etat.recherche.rayonKm} km : élargissez la recherche ou ajoutez une installation.` : 'Lancez la recherche ou ajoutez une installation.'}</p>
                          )}
                        </div>
                      )
                    })}
                  </div>
                )}
                <details className="zs-details">
                  <summary>Ajouter une installation (devis, contrat cadre…)</summary>
                  <div className="zs-barre" style={{ alignItems: 'flex-end', marginTop: '0.6rem' }}>
                    <label className="champ">
                      Nom
                      <input type="text" value={nouvelle.nom} onChange={(e) => setNouvelle({ ...nouvelle, nom: e.target.value })} />
                    </label>
                    <label className="champ">
                      Filière
                      <select value={nouvelle.filiere} onChange={(e) => setNouvelle({ ...nouvelle, filiere: e.target.value as Filiere })}>
                        {ORDRE_FILIERES.filter((f) => f !== 'indetermine').map((f) => (
                          <option key={f} value={f}>
                            {FILIERES[f].court}
                          </option>
                        ))}
                      </select>
                    </label>
                    <div style={{ flex: '1 1 18rem', maxWidth: '28rem' }}>
                      {nouvelle.lieu ? (
                        <p className="st-note" style={{ margin: 0 }}>
                          {nouvelle.lieu.libelle}{' '}
                          <button type="button" className="btn btn--ghost btn--petit" onClick={() => setNouvelle({ ...nouvelle, lieu: null })}>
                            Changer
                          </button>
                        </p>
                      ) : (
                        <AddressSearch onSelect={(s) => setNouvelle({ ...nouvelle, lieu: { lat: s.lat, lon: s.lon, libelle: s.label } })} />
                      )}
                    </div>
                    <button type="button" className="btn" disabled={!nouvelle.nom.trim() || !nouvelle.lieu} onClick={ajouter}>
                      Ajouter
                    </button>
                  </div>
                  {etat.installations.some((i) => i.source === 'saisie') && (
                    <ul className="zs-liste-installations">
                      {etat.installations
                        .filter((i) => i.source === 'saisie')
                        .map((i) => (
                          <li key={i.id}>
                            {i.nom} · {FILIERES[i.filieres[0]].court} · {i.commune}{' '}
                            <button type="button" className="btn btn--ghost btn--petit" onClick={() => maj('installations', etat.installations.filter((x) => x.id !== i.id))}>
                              Retirer
                            </button>
                          </li>
                        ))}
                    </ul>
                  )}
                </details>
                <p className="st-note">
                  Géorisques, installations classées : 2760-1 (ISDD), 2760-2 (ISDND), 2760-3 (ISDI), 2770 et 3520 (traitement thermique de déchets dangereux), 2771
                  (non dangereux), 2790, 2791, 3510 et 3532 (traitement de déchets : biocentres parmi d’autres, à confirmer). Une rubrique dit ce que l’installation peut
                  faire, pas qu’elle accepte des terres ni à quelles conditions ; une ISDI ne prend des terres « ISDI+ » que si son arrêté préfectoral le prévoit.
                </p>

                <h2 className="etape">
                  <span>8</span> Estimation des coûts
                </h2>
                <div className="card zs-reglages">
                  {filieresUtiles.map((f) => (
                    <label key={f} className="champ">
                      {FILIERES[f].court} : acceptation (€/t)
                      <ChampNombre valeur={etat.prix.acceptation[f] ?? null} surChange={(v) => maj('prix', { ...etat.prix, acceptation: { ...etat.prix.acceptation, [f]: v } })} min={0} />
                    </label>
                  ))}
                  <label className="champ">
                    Transport (€/t/km)
                    <ChampNombre valeur={etat.prix.transport} surChange={(v) => maj('prix', { ...etat.prix, transport: v })} min={0} />
                  </label>
                  <label className="champ">
                    Terrassement et chargement (€/m³)
                    <ChampNombre valeur={etat.prix.terrassement} surChange={(v) => maj('prix', { ...etat.prix, terrassement: v })} min={0} />
                  </label>
                  <label className="champ">
                    Détour route / vol d’oiseau
                    <ChampNombre valeur={etat.prix.detour} surChange={(v) => maj('prix', { ...etat.prix, detour: v && v >= 1 ? v : 1.3 })} largeur="5rem" />
                  </label>
                  <label className="champ">
                    Charge utile d’un camion (t)
                    <ChampNombre valeur={etat.prix.chargeUtile} surChange={(v) => maj('prix', { ...etat.prix, chargeUtile: v && v > 0 ? v : 25 })} largeur="5rem" />
                  </label>
                </div>
                <p className="st-note">Prix de vos devis ou contrats (TGAP comprise s’il y a lieu) : aucun prix n’est proposé par défaut. Distance aller, par la route quand elle est calculée.</p>
                {estimation && (
                  <div className="tableau-defile">
                    <table className="tableau">
                      <thead>
                        <tr>
                          <th>Filière</th>
                          <th>Volume</th>
                          <th>Tonnage</th>
                          <th>Rotations</th>
                          <th>Installation</th>
                          <th>Distance</th>
                          <th>Acceptation</th>
                          <th>Transport</th>
                          <th>Terrassement</th>
                          <th>Total</th>
                        </tr>
                      </thead>
                      <tbody>
                        {estimation.lignes.map((l) => (
                          <tr key={l.filiere}>
                            <td>
                              <i className="zs-pastille" style={{ background: FILIERES[l.filiere].couleur }} /> {FILIERES[l.filiere].court}
                            </td>
                            <td>{ent(l.volume)} m³</td>
                            <td>{ent(l.tonnage)} t</td>
                            <td>{l.rotations}</td>
                            <td>{l.destination?.nom ?? '–'}</td>
                            <td>{l.distance === null ? '–' : `${fr(l.distance)} km${l.distanceRoutiere ? '' : ' (estimée)'}`}</td>
                            <td>{euros(l.acceptation)}</td>
                            <td>{euros(l.transport)}</td>
                            <td>{euros(l.terrassement)}</td>
                            <td>{l.total === null ? <span className="st-note">{l.manque.join(', ')}</span> : <strong>{euros(l.total)}</strong>}</td>
                          </tr>
                        ))}
                        <tr className="zs-total">
                          <td>Total</td>
                          <td>{ent(estimation.volume)} m³</td>
                          <td>{ent(estimation.tonnage)} t</td>
                          <td colSpan={6} />
                          <td>
                            <strong>{estimation.lignes.some((l) => l.acceptation !== null || l.transport !== null || l.terrassement !== null) ? euros(estimation.total) : '–'}</strong>
                            {!estimation.complet && <span className="st-note"> (incomplet)</span>}
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                )}
                <CourbeCouts points={couts} seuil={seuil} unite="mg/kg" />
                <p className="st-note">
                  Pour le bilan coûts-avantages du plan de gestion (méthodologie, § 3.1.2) : chaque seuil de coupure, son coût et la part de la masse qu’il retire. Un ordre de
                  grandeur, pas un chiffrage de travaux (analyses de contrôle, remblaiement, maîtrise d’œuvre, aléas non compris).
                </p>

                <div className="st-boutons" style={{ marginTop: '1.5rem' }}>
                  <button type="button" className="btn" onClick={exporter}>
                    Exporter le classeur Excel
                  </button>
                </div>
              </>
            )}
          </div>
        </section>
      )}
    </>
  )
}
