import { useEffect, useMemo, useRef, useState } from 'react'
import { lireNombre, volumeLitres, type UniteSortie } from '../lib/resultats/calc'
import { AnalyseApercu, ControleQualite, ExempleConversion } from '../components/ControleQualite'
import { telechargerClasseur } from '../lib/resultats/export'
import { estControle, qualifierAuto, type Qualification } from '../lib/resultats/qualite'
import { fusionnerLectures } from '../lib/resultats/fusion'
import { SignaturesApercu } from '../components/Signatures'
import { FichesGaz } from '../components/FichesGaz'
import { lireClasseurs, type EtatFichesGaz } from '../lib/resultats/lireFichesGaz'
import { QualiteGaz } from '../components/QualiteGaz'
import { CarteResultats } from '../components/resultats/CarteResultats'
import { NuageGaz } from '../components/resultats/NuageGaz'
import { FamillesOuvrages } from '../components/resultats/FamillesOuvrages'
import { ProfilHydraulique } from '../components/resultats/ProfilHydraulique'
import type { OuvrageHydro } from '../lib/resultats/hydraulique'
import type { Mesure as MesureFamille, Variable as VariableFamille } from '../lib/resultats/familles'
import { Tuile, Volet } from '../components/resultats/Volet'
import SelectionSortie from '../components/resultats/SelectionSortie'
import { cleSortie, decrireEchantillons, ouvrageDuNom, typeOuvrage } from '../lib/resultats/selection'
import { associationAuto } from '../lib/nappe/donnees'
import { cleOuvrage as cleFiche } from '../lib/nappe/fiches'
import ZoneDepot from '../components/ZoneDepot'
import { acronyme } from '../lib/resultats/acronymes'
import { resumer } from '../lib/resultats/resume'
import { controleBlancs, controleDoublons, controlePercee } from '../lib/resultats/qualite'
import { LIBELLES_ETAT } from '../lib/nappe/synthese'
import { ConditionsNappe, type EtatNappe } from '../components/nappe/ConditionsNappe'
import { useSynchroDossier } from '../lib/dossier/useSynchroDossier'
import { useTransmission } from '../lib/dossier/useSynchroDossier'
import type { OptionsResultats } from '../lib/dossier/sorties'
import { cleOuvrage as cleOuvrageDossier, ouvrageDeEchantillon } from '../lib/dossier/controles'
import { cleOuvrageHarmonisee } from '../lib/dossier/harmonisation'
import { dossierOuvert } from '../lib/dossier/session'
import { associer as associerAuPoint, familleParNom } from '../lib/dossier/association'
import { lireEtatPoints } from '../lib/dossier/points'
import { usePointsDossier } from '../lib/dossier/useSynchroDossier'
import type { Transmission } from '../lib/dossier/transmission'
import type { Rapport as RapportNappe } from '../lib/nappe/export'
import { ficheDe, libelleDates, type SourceDebit, type SourceDuree } from '../lib/resultats/fichesGaz'
import { evaluerQualite, REFERENCES_QUALITE, syntheseQualite } from '../lib/resultats/qualiteGaz'
import { PositionsHydrauliques } from '../components/PositionsHydrauliques'
import { Campagnes, type AutreCampagne, type InfoCampagne } from '../components/Campagnes'
import { associer, composes, libelleCourt, type Campagne, type Ouvrage } from '../lib/resultats/campagnes'
import { positionsAuto, type Position } from '../lib/resultats/expert/amontAval'
import {
  legendeGuides,
  valeurGuideEn,
  type ContexteMetaux,
  type Matrice,
  type OptionsGuides,
  type Repere,
} from '../lib/resultats/guides'
import { LectureImpossible, type Couche, type Lecture } from '../lib/resultats/parse'
import Chapo from '../components/Chapo'
import { enregistrerReglages, optionsGuidesDossier, reglagesDossier } from '../lib/dossier/reglages'
import TableauPrelevements from '../components/resultats/TableauPrelevements'
import ApercuResultats from '../components/resultats/ApercuResultats'
import DepotFiches from '../components/resultats/DepotFiches'
import FichierExport from '../components/resultats/FichierExport'
import { avertissementMatrice, finaliser, lireBrutCampagnes, type CampagneFichier } from '../lib/resultats/lectureFichier'
import { SAISIE_VIDE as vide, saisiesFiches, versPrelevement, type Saisie } from '../lib/resultats/saisiePrelevement'

type MilieuAir = 'gaz du sol' | 'air ambiant' | 'air intérieur'

const MATRICES: { id: Matrice; titre: string; detail: string }[] = [
  { id: 'eau', titre: 'Eaux souterraines', detail: 'Résultats en µg/l, mg/l… comparés aux valeurs ERM eaux souterraines' },
  { id: 'sol', titre: 'Sols', detail: 'Résultats en mg/kg MS comparés aux valeurs ERM sols (bruit de fond, note interministérielle, ISDI)' },
  {
    id: 'air',
    titre: 'Gaz du sol / air',
    detail:
      'Tubes (µg/support, convertis en concentrations), ou résultats déjà en µg/m³ (canisters, Radiello…) repris tels quels ; comparés aux valeurs repères R1, R2, R3',
  },
]

const SOUS_TITRE_DEFAUT = 'Echantillons prélevés par ERM le '

const fr = (x: number, chiffres: number) => x.toLocaleString('fr-FR', { maximumFractionDigits: chiffres })

function libelleMatrice(m: Matrice, milieu: MilieuAir): string {
  return m === 'eau' ? 'eaux souterraines' : m === 'sol' ? 'sols' : milieu
}

function dansLa(libelle: string): string {
  return libelle.startsWith('air') ? `l'${libelle}` : `les ${libelle}`
}
/** Earlier campaigns of a multi-campaign export compared with the one shown (four campaigns in all). */
const MAX_ANTERIEURES = 3

export default function ResultatsLabo() {
  const [matrice, setMatrice] = useState<Matrice | null>(null)
  const [milieu, setMilieu] = useState<MilieuAir>('gaz du sol')
  const [lecture, setLecture] = useState<Lecture | null>(null)
  const [fichier, setFichier] = useState('')
  /** The campaign's lab files, as read: one or more, merged into `lecture`. */
  const [fichiers, setFichiers] = useState<{ nom: string; lecture: Lecture }[]>([])
  const [notesFusion, setNotesFusion] = useState<string[]>([])
  /** A multi-campaign export (EQuIS): its campaigns of the matrix, and the one shown. */
  const [multi, setMulti] = useState<{ fichier: File; campagnes: CampagneFichier[]; choisie: string } | null>(null)
  const inputAjout = useRef<HTMLInputElement>(null)
  const [erreur, setErreur] = useState<string | null>(null)
  const [chargement, setChargement] = useState(false)
  const [saisies, setSaisies] = useState<Record<string, Saisie>>({})
  const [selection, setSelection] = useState<Record<string, boolean>>({})
  const [exclus, setExclus] = useState<Record<string, boolean>>({})
  /** Samples left out of the exported tables (Export step), by name. */
  const [horsSortie, setHorsSortie] = useState<Record<string, boolean>>({})
  const [aAppliquer, setAAppliquer] = useState<Saisie>(vide)
  const [unite, setUnite] = useState<UniteSortie>('µg/m³')
  // In a dossier, the comparison values of its settings (Réglages); a change here goes back to them.
  const [metaux, setMetaux] = useState<ContexteMetaux>(() => optionsGuidesDossier().metaux)
  const [repere, setRepere] = useState<Repere>(() => optionsGuidesDossier().repere)
  const [reglageEnregistre, setReglageEnregistre] = useState(false)
  /** Groundwater: what the sampling sheets and the lab tell of the aquifer. */
  const [rapportNappe, setRapportNappe] = useState<RapportNappe | null>(null)
  /** No reference values at all: the table without comparison. */
  const [sansReference, setSansReference] = useState(false)
  const [surcharges, setSurcharges] = useState<Record<string, string>>({})
  const [parFamille, setParFamille] = useState<Record<string, string>>({})
  const [qualifications, setQualifications] = useState<Record<string, Qualification>>({})
  const [seuilDoublon, setSeuilDoublon] = useState(30)
  const [positions, setPositions] = useState<Record<string, Position>>({})
  const [positionsDetectees, setPositionsDetectees] = useState<Record<string, Position>>({})
  const [facteurAmontAval, setFacteurAmontAval] = useState(2)
  const [infoPrincipale, setInfoPrincipale] = useState<InfoCampagne>({ date: '', regime: null })
  const [autres, setAutres] = useState<AutreCampagne[]>([])
  /** Wells matched by hand; null: matched by name. */
  const [ouvragesManuels, setOuvragesManuels] = useState<Ouvrage[] | null>(null)
  const [facteurEvolution, setFacteurEvolution] = useState(2)
  const [titre, setTitre] = useState('')
  const [sousTitre, setSousTitre] = useState(SOUS_TITRE_DEFAUT)
  /** Soil gas sampling sheets, and the samples matched to them by hand. */
  const [fichesGaz, setFichesGaz] = useState<EtatFichesGaz | null>(null)
  const [assocManuelle, setAssocManuelle] = useState<Record<string, number>>({})
  const [sourceDuree, setSourceDuree] = useState<SourceDuree>('erm')
  const [sourceDebit, setSourceDebit] = useState<SourceDebit>('releves')
  const [coucheApercu, setCoucheApercu] = useState<Couche>('CM')
  const [export_, setExport] = useState<'standard' | 'expert' | null>(null)

  // Conversion only for masses per support: concentrations given by the lab
  // (canisters, Radiello…) are used as they are.
  const conversion = matrice === 'air' && lecture?.mode !== 'concentration'
  const libelle = matrice ? libelleMatrice(matrice, milieu) : ''
  const titreParDefaut = `${reglagesDossier()?.prefixeTitre?.trim() || 'Tableau X -'} Résultats dans ${dansLa(libelle)}`
  const options: OptionsGuides = { metaux, repere }

  function choisirMatrice(m: Matrice) {
    if (m === matrice) return
    setMatrice(m)
    setEtatNappe(null)
    setRestaurationNappe(null)
    setLecture(null)
    setFichier('')
    setFichiers([])
    setNotesFusion([])
    setErreur(null)
    setSurcharges({})
    setParFamille({})
    setMulti(null)
  }

  /** Reads each file; those that cannot be read are reported, the others kept. */
  async function lireTous(
    fs: File[],
    m: Matrice,
    extrait?: string,
  ): Promise<{ lus: { nom: string; lecture: Lecture }[]; erreurs: string[]; derniere: unknown; multi: { fichier: File; campagnes: CampagneFichier[]; choisie: string } | null }> {
    const lus: { nom: string; lecture: Lecture }[] = []
    const erreurs: string[] = []
    let derniere: unknown = null
    let multi: { fichier: File; campagnes: CampagneFichier[]; choisie: string } | null = null
    for (const f of fs) {
      try {
        const lu = await lireBrutCampagnes(f, m, extrait)
        // A multi-campaign export: its campaign is named after it.
        const c = lu.campagnes.find((x) => x.extrait === lu.choisie)
        lus.push({ nom: c ? `${f.name} (${c.libelle})` : f.name, lecture: lu.lecture })
        if (lu.campagnes.length) multi ??= { fichier: f, campagnes: lu.campagnes, choisie: lu.choisie }
      } catch (e) {
        derniere = e
        erreurs.push(messageLecture(f, e))
      }
    }
    return { lus, erreurs, derniere, multi }
  }

  /** The campaign's lab files — one, or several chosen together. */
  async function charger(fs: File[], extrait?: string) {
    if (!fs.length || !matrice) return
    setChargement(true)
    setErreur(null)
    try {
      const { lus, erreurs, derniere, multi: plusieurs } = await lireTous(fs, matrice, extrait)
      if (!lus.length) {
        if (fs.length === 1) throw derniere
        throw new LectureImpossible(erreurs.join(' '))
      }
      const { lecture: brute, notes } = lus.length > 1 ? fusionnerLectures(lus) : { lecture: lus[0].lecture, notes: [] as string[] }
      const l = finaliser(brute, matrice)
      setLecture(l)
      setFichier(lus.map((x) => x.nom).join(' + '))
      setFichiers(lus)
      setNotesFusion(notes)
      if (erreurs.length) setErreur(`Fichier${erreurs.length > 1 ? 's' : ''} non lu${erreurs.length > 1 ? 's' : ''} : ${erreurs.join(' ')}`)
      setAssocManuelle({})
      setSaisies(fichesGaz ? saisiesFiches(l.points.map((p) => p.nom), fichesGaz.fiches, {}, sourceDuree, sourceDebit) : {})
      setSelection({})
      setExclus({})
      setHorsSortie({})
      setAAppliquer(vide)
      setSurcharges({})
      setParFamille({})
      setQualifications(qualifierAuto(l.points))
      const detectees = positionsAuto(l.points)
      setPositions(detectees)
      setPositionsDetectees(detectees)
      setSeuilDoublon(matrice === 'sol' ? 50 : 30)
      setCoucheApercu('CM')
      setOuvragesManuels(null)
      // One multi-campaign export alone: the campaign shown, and for groundwater the earlier ones compared with it.
      const seul = fs.length === 1 ? plusieurs : null
      // The earlier campaigns of a previous export go with it.
      if (multi && !seul) setAutres([])
      setMulti(seul)
      if (seul) {
        const i = seul.campagnes.findIndex((c) => c.extrait === seul.choisie)
        const c = seul.campagnes[i]
        setInfoPrincipale({ date: c?.date ?? '', regime: null })
        if (matrice === 'eau') {
          setAutres(
            seul.campagnes.slice(i + 1, i + 1 + MAX_ANTERIEURES).map((a) => {
              const la = finaliser(a.lecture, 'eau')
              const q = qualifierAuto(la.points)
              const nom = `${seul.fichier.name} (${a.libelle})`
              return { date: a.date, regime: null, lecture: la, fichier: nom, controles: la.points.filter((p) => estControle(q[p.nom])).map((p) => p.nom), bruts: [{ nom, lecture: a.lecture }] }
            }),
          )
        }
      }
    } catch (e) {
      setLecture(null)
      setFichiers([])
      setMulti(null)
      setErreur(
        e instanceof LectureImpossible
          ? `${e.message}${matrice === 'air' ? ' Pour des eaux ou des sols, choisissez la matrice correspondante.' : ''} Si ce fichier vient bien d'un laboratoire, transmettez-le pour que son format soit pris en charge.`
          : "Le fichier n'a pas pu être lu. Vérifiez qu'il s'agit d'un classeur Excel (.xlsx, .xls) ou d'un CSV.",
      )
    } finally {
      setChargement(false)
    }
  }

  /** Several files of one campaign in one table. What was entered for the
   *  samples already there (sampling, qualification, position) is kept. */
  function reunir(liste: { nom: string; lecture: Lecture }[]) {
    if (!matrice) return
    const { lecture: fusion, notes } = fusionnerLectures(liste)
    const l = finaliser(fusion, matrice)
    setFichiers(liste)
    setLecture(l)
    setFichier(liste.map((x) => x.nom).join(' + '))
    setNotesFusion(notes)
    if (fichesGaz) {
      const remplis = saisiesFiches(l.points.map((p) => p.nom), fichesGaz.fiches, assocManuelle, sourceDuree, sourceDebit)
      setSaisies((s) => ({ ...remplis, ...s }))
    }
    setQualifications((q) => ({ ...qualifierAuto(l.points), ...q }))
    const detectees = positionsAuto(l.points)
    setPositions((p) => ({ ...detectees, ...p }))
    setPositionsDetectees(detectees)
    setOuvragesManuels(null)
  }

  const messageLecture = (f: File, e: unknown) =>
    e instanceof LectureImpossible
      ? `${f.name} : ${e.message}`
      : `${f.name} n'a pas pu être lu. Vérifiez qu'il s'agit d'un classeur Excel (.xlsx, .xls) ou d'un CSV.`

  async function ajouterFichier(fs: File[]) {
    if (!fs.length || !matrice) return
    setChargement(true)
    setErreur(null)
    try {
      const { lus, erreurs } = await lireTous(fs, matrice)
      if (lus.length) reunir([...fichiers, ...lus])
      if (erreurs.length) setErreur(erreurs.join(' '))
    } finally {
      setChargement(false)
    }
  }

  const points = useMemo(() => lecture?.points ?? [], [lecture])
  const retenus = useMemo(() => points.filter((p) => !exclus[p.nom]), [points, exclus])
  const prelevements = useMemo(
    () => Object.fromEntries(points.map((p) => [p.nom, versPrelevement(saisies[p.nom])])),
    [points, saisies],
  )
  /** The lab file as Conditions de la nappe reads it: the retained samples. */
  const laboNappe = useMemo(() => (lecture && matrice === 'eau' ? { lecture: { ...lecture, points: retenus }, nom: fichier } : null), [lecture, matrice, retenus, fichier])
  const sansVolume = conversion ? retenus.filter((p) => volumeLitres(prelevements[p.nom]) === null) : []
  const associationFiches = useMemo(
    () => (fichesGaz ? Object.fromEntries(points.map((p) => [p.nom, assocManuelle[p.nom] ?? ficheDe(p.nom, fichesGaz.fiches)])) : {}),
    [fichesGaz, points, assocManuelle],
  )

  /** Sheet values written over the entries of the given samples. */
  function remplirDepuisFiches(etat: EtatFichesGaz, manuelle: Record<string, number>, sD: SourceDuree, sDb: SourceDebit, noms = points.map((p) => p.nom)) {
    const remplis = saisiesFiches(noms, etat.fiches, manuelle, sD, sDb)
    setSaisies((s) => ({ ...s, ...remplis }))
  }

  function chargerFiches(lu: EtatFichesGaz) {
    const etat = fichesGaz
      ? { fiches: [...fichesGaz.fiches, ...lu.fiches], fichiers: [...fichesGaz.fichiers, ...lu.fichiers], ignores: [...fichesGaz.ignores, ...lu.ignores] }
      : lu
    setFichesGaz(etat)
    remplirDepuisFiches(etat, assocManuelle, sourceDuree, sourceDebit)
    const dates = libelleDates(etat.fiches)
    if (dates && sousTitre.trim() === SOUS_TITRE_DEFAUT.trim()) setSousTitre(`Echantillons prélevés par ERM ${dates}`)
  }

  function associerFiche(nom: string, fiche: number) {
    const manuelle = { ...assocManuelle, [nom]: fiche }
    setAssocManuelle(manuelle)
    if (fiche < 0) setSaisies((s) => ({ ...s, [nom]: vide }))
    else if (fichesGaz) remplirDepuisFiches(fichesGaz, manuelle, sourceDuree, sourceDebit, [nom])
  }

  /** ERM value per parameter, in the row's unit or the output unit. */
  const automatiques = useMemo(() => {
    const g: Record<string, { valeur: number; source: string } | null> = {}
    if (!lecture || !matrice || sansReference) return g
    for (const c of ['CM', 'CC'] as const) {
      for (const p of lecture.parametres[c]) g[p.cle] = valeurGuideEn(matrice, p, { metaux, repere }, conversion ? unite : p.unite)
    }
    return g
  }, [lecture, matrice, metaux, repere, conversion, unite, sansReference])

  /** Families holding parameters without an ERM value — where the user
   *  fills in the project's own value (e.g. what ERM experience gave). */
  const famillesSansValeur = useMemo(() => {
    if (!lecture || matrice !== 'sol' || sansReference) return []
    const parFam = new Map<string, { manquants: string[]; unite: string }>()
    for (const c of conversion ? (['CM', 'CC'] as const) : (['CM'] as const)) {
      for (const p of lecture.parametres[c]) {
        // Only concentrations take a guide value — not a pH, a % or a °C.
        if (automatiques[p.cle] || !/g\s*\//i.test(p.unite)) continue
        const f = p.famille || 'Autres paramètres'
        const e = parFam.get(f) ?? { manquants: [], unite: conversion ? unite : p.unite }
        if (!e.manquants.includes(p.nom)) e.manquants.push(p.nom)
        parFam.set(f, e)
      }
    }
    return [...parFam.entries()].map(([famille, e]) => ({ famille, ...e }))
  }, [lecture, matrice, automatiques, conversion, unite, sansReference])

  /** Retained value: per-parameter entry, else ERM value, else family entry. */
  const guides = useMemo(() => {
    const g: Record<string, { valeur: number; source: string } | null> = {}
    if (!lecture || sansReference) return g
    for (const c of ['CM', 'CC'] as const) {
      for (const p of lecture.parametres[c]) {
        const saisie = surcharges[p.cle]
        if (saisie !== undefined && saisie.trim() !== '') {
          const v = lireNombre(saisie)
          g[p.cle] = v === null ? null : { valeur: v, source: 'Saisie' }
          continue
        }
        const famille = lireNombre(parFamille[p.famille || 'Autres paramètres'] ?? '')
        g[p.cle] = automatiques[p.cle] ?? (famille === null ? null : { valeur: famille, source: 'Saisie' })
      }
    }
    return g
  }, [lecture, surcharges, parFamille, automatiques, sansReference])

  // Other campaigns of the same wells (groundwater).
  const campagnes = useMemo((): Campagne[] => {
    if (!lecture || matrice !== 'eau' || !autres.length) return []
    const principale: Campagne = {
      lecture: { ...lecture, points: retenus },
      fichier,
      ...infoPrincipale,
      controles: retenus.filter((p) => estControle(qualifications[p.nom])).map((p) => p.nom),
    }
    return [principale, ...autres]
  }, [lecture, matrice, autres, fichier, infoPrincipale, qualifications, retenus])
  // A sample's well as the dossier reads it: the user's choice in the dossier, else its matching on the dossier's points.
  const etatPoints = usePointsDossier()
  const [associationsDossier, setAssociationsDossier] = useState<Record<string, string>>({})
  const cleDe = useMemo(() => {
    const ref = etatPoints.etat === 'pret' ? etatPoints.points.map((p) => ({ nom: p.nom, famille: p.famille || familleParNom(p.nom) })) : []
    return (nom: string) => {
      const choisi = associationsDossier[nom]
      if (choisi) return cleOuvrageDossier(choisi)
      const a = ref.length && choisi === undefined ? associerAuPoint(nom, 'eau', ref) : null
      // Matched to no point: the well-like root of the name ("Pz9-20241217-J1-1200" → PZ9, harmonisation.ts).
      return a && !a.suffixe ? cleOuvrageDossier(a.point) : cleOuvrageHarmonisee(nom)
    }
  }, [etatPoints, associationsDossier])
  const ouvrages = useMemo(() => ouvragesManuels ?? associer(campagnes, cleDe), [ouvragesManuels, campagnes, cleDe])

  /** Comparison value of each compound across the campaigns' files: the
   *  main file's, else the ERM value in the compound's unit. */
  const guidesCampagnes = useMemo(() => {
    const g: Record<string, { valeur: number; source: string } | null> = {}
    if (!campagnes.length || !matrice || sansReference) return g
    for (const c of composes(campagnes)) {
      const principal = c.parametres[0]
      const ref = c.parametres.find((x) => x && x.unite === c.unite)!
      g[c.cle] = principal && principal.unite === c.unite ? (guides[principal.cle] ?? null) : valeurGuideEn(matrice, ref, { metaux, repere }, c.unite)
    }
    return g
  }, [campagnes, guides, matrice, metaux, repere, sansReference])

  /** A lab file for a campaign: a new one, the main one (index 0), or one
   *  of the others, merged with that campaign's earlier files. */
  async function ajouterCampagne(fs: File[], cible: number | null): Promise<string | null> {
    const { lus, erreurs } = await lireTous(fs, 'eau')
    const message = erreurs.length ? `${erreurs.join(' ')} Si ce fichier vient bien d'un laboratoire, transmettez-le pour que son format soit pris en charge.` : null
    if (!lus.length) return message
    try {
      if (cible === 0) {
        reunir([...fichiers, ...lus])
        return message
      }
      const actuelle = cible === null ? null : autres[cible - 1]
      // Files chosen together make one campaign.
      const bruts = [...(actuelle?.bruts ?? []), ...lus]
      const l = finaliser(fusionnerLectures(bruts).lecture, 'eau')
      const q = qualifierAuto(l.points)
      // Blanks and duplicates: what was set aside stays so; the new samples by name.
      const controles = [...new Set([...(actuelle?.controles ?? []), ...l.points.filter((p) => !actuelle?.lecture.points.some((x) => x.nom === p.nom) && estControle(q[p.nom])).map((p) => p.nom)])]
      const campagne: AutreCampagne = { date: actuelle?.date ?? '', regime: actuelle?.regime ?? null, lecture: l, fichier: bruts.map((x) => x.nom).join(' + '), controles, bruts }
      setAutres((a) => (cible === null ? [...a, campagne] : a.map((c, k) => (k === cible - 1 ? campagne : c))))
      setOuvragesManuels(null)
      return message
    } catch (e) {
      return `${lus.map((x) => x.nom).join(', ')} : ${(e as Error).message}`
    }
  }

  /** The soil gas quality sheet, when sampling sheets with readings are loaded. */
  function qualiteGazExport() {
    if (!conversion || !fichesGaz || !fichesGaz.fiches.some((f) => f.mesures.length)) return undefined
    const points = fichesGaz.fiches.map((f) => evaluerQualite(f, sourceDuree, sourceDebit))
    return { points, synthese: syntheseQualite(points), references: REFERENCES_QUALITE }
  }

  /** What goes in the exported tables: the retained samples the user ticked at the Export step. */
  const retenusSortie = useMemo(() => retenus.filter((p) => !horsSortie[p.nom]), [retenus, horsSortie])
  // Every campaign compared, and the wells of the comparison sheets: only what was ticked.
  const campagnesSortie = useMemo(
    () => campagnes.map((c, i) => ({ ...c, lecture: { ...c.lecture, points: c.lecture.points.filter((p) => !horsSortie[cleSortie(i, p.nom)]) } })),
    [campagnes, horsSortie],
  )
  const ouvragesSortie = useMemo(
    () =>
      ouvrages
        .map((o) => ({ ...o, echantillons: o.echantillons.map((n, i) => (n !== null && !horsSortie[cleSortie(i, n)] ? n : null)) }))
        .filter((o) => o.echantillons.some((n) => n !== null)),
    [ouvrages, horsSortie],
  )
  /** Results above their comparison value, by sample (the filter of the Export step). */
  const depassementsParEchantillon = useMemo(() => {
    const d: Record<string, number> = {}
    if (!lecture || conversion || sansReference) return d
    for (const p of lecture.parametres.CM) {
      const g = guides[p.cle]
      if (!g) continue
      for (const pt of lecture.points) {
        const m = lecture.valeurs.CM[pt.nom]?.[p.cle]
        if (m && !m.inferieur && m.valeur !== null && m.valeur > g.valeur) d[pt.nom] = (d[pt.nom] ?? 0) + 1
      }
    }
    return d
  }, [lecture, conversion, sansReference, guides])

  async function exporter(expert: boolean) {
    if (!lecture || !matrice) return
    setExport(expert ? 'expert' : 'standard')
    try {
      await telechargerClasseur(
        { ...lecture, points: retenusSortie },
        {
          libelleMatrice: libelle,
          conversion,
          titre: titre || titreParDefaut,
          sousTitre,
          unite,
          prelevements,
          guides,
          libelleGuide: matrice === 'air' ? `Valeur repère ${repere.toUpperCase()}` : 'Valeur de comparaison',
          sansReference,
          qualiteGaz: qualiteGazExport(),
          nappe: matrice === 'eau' ? (rapportNappe ?? undefined) : undefined,
          legende: legendeGuides(matrice, options),
          qualifications,
          seuilDoublon,
          expert,
          positions: matrice === 'eau' ? positions : undefined,
          facteurAmontAval,
          campagnes: campagnes.length > 1 ? { campagnes: campagnesSortie, ouvrages: ouvragesSortie, facteur: facteurEvolution, guides: guidesCampagnes } : undefined,
        },
        `Tableau X - Résultats ${libelle}${campagnes.length > 1 ? ' - comparaison campagnes' : ''}${expert ? ' - expert' : ''}.xlsx`,
      )
    } finally {
      setExport(null)
    }
  }

  // ---- Results at a glance -------------------------------------------------

  /** Volets the user opened: all folded at first. */
  const [ouverts, setOuverts] = useState<Set<string>>(new Set())
  const basculer = (id: string) =>
    setOuverts((o) => {
      const suite = new Set(o)
      if (suite.has(id)) suite.delete(id)
      else suite.add(id)
      return suite
    })
  /** From a summary tile: open its volet and bring it into view. */
  function ouvrir(id: string) {
    setOuverts((o) => new Set(o).add(id))
    requestAnimationFrame(() => document.getElementById(`volet-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
  }

  const retenusAnalyse = useMemo(() => retenus.filter((p) => !estControle(qualifications[p.nom])), [retenus, qualifications])
  const controlesCampagne = retenus.length - retenusAnalyse.length
  const resume = useMemo(
    () =>
      lecture
        ? resumer(lecture, retenusAnalyse.map((p) => p.nom), sansReference ? {} : guides, conversion ? { prelevements, unite } : null)
        : { composes: 0, quantifies: 0, depassements: 0, composesDepasses: [], max: null },
    [lecture, retenusAnalyse, guides, sansReference, conversion, prelevements, unite],
  )
  const anomaliesQualite = useMemo(() => {
    if (!lecture) return { total: 0, detail: '' }
    const blancs = controleBlancs(lecture, qualifications).filter((b) => b.composes.length).length
    const doublons = controleDoublons(lecture, qualifications, seuilDoublon).filter((d) => d.ecarts.some((e) => e.conforme === false)).length
    const percee = conversion ? controlePercee(lecture).filter((p) => p.perceeGlobale || p.composes.some((c) => c.percee)).length : 0
    const parts = [
      blancs ? `${blancs} blanc${blancs > 1 ? 's' : ''} avec détection` : '',
      doublons ? `${doublons} doublon${doublons > 1 ? 's' : ''} hors tolérance` : '',
      percee ? `percée sur ${percee} tube${percee > 1 ? 's' : ''}` : '',
    ].filter(Boolean)
    return { total: blancs + doublons + percee, detail: parts.join(' · ') }
  }, [lecture, qualifications, seuilDoublon, conversion])
  const qualiteGaz = useMemo(() => {
    if (!conversion || !fichesGaz || !fichesGaz.fiches.some((f) => f.mesures.length)) return null
    return { points: fichesGaz.fiches.map((f) => evaluerQualite(f, sourceDuree, sourceDebit)) }
  }, [conversion, fichesGaz, sourceDuree, sourceDebit])

  /** Wells with a hydraulic head on their sheet, for the cross-section. */
  const ouvragesHydro = useMemo((): OuvrageHydro[] => {
    if (matrice !== 'eau' || !rapportNappe) return []
    const analyses = new Set(retenusAnalyse.map((p) => p.nom))
    return rapportNappe.evaluations
      .filter((e) => e.ouvrage.fiche?.charge !== null && e.ouvrage.fiche?.charge !== undefined)
      .map((e) => ({
        nom: e.ouvrage.nom,
        echantillons: e.ouvrage.echantillons.filter((x) => analyses.has(x)),
        repere: e.ouvrage.fiche!.altitudeRepere,
        niveau: e.ouvrage.fiche!.niveauStatique,
        charge: e.ouvrage.fiche!.charge!,
      }))
      .filter((o) => o.echantillons.length)
  }, [matrice, rapportNappe, retenusAnalyse])

  /** Field parameters of each sample, for the families of wells. */
  const terrainFamilles = useMemo((): { variables: VariableFamille[]; mesures: Record<string, Record<string, MesureFamille>> } | null => {
    const mesures: Record<string, Record<string, MesureFamille>> = {}
    const mettre = (e: string, cle: string, v: number | null | undefined) => {
      if (v === null || v === undefined || !Number.isFinite(v)) return
      ;(mesures[e] ??= {})[cle] = { valeur: v, inferieur: false }
    }
    if (matrice === 'eau' && rapportNappe) {
      for (const ev of rapportNappe.evaluations) {
        const t = rapportNappe.jeu.valeurs[ev.ouvrage.cle] ?? {}
        for (const e of ev.ouvrage.echantillons) {
          mettre(e, 't:ph', t.ph?.valeur)
          mettre(e, 't:orp', t.orp?.valeur)
          mettre(e, 't:od', t.od?.valeur)
          mettre(e, 't:ce', t.ce?.valeur)
          mettre(e, 't:t', t.t?.valeur)
        }
      }
      return {
        variables: [
          { cle: 't:ph', libelle: 'pH', groupe: 'terrain', unite: '', log: false },
          { cle: 't:orp', libelle: 'Redox', groupe: 'terrain', unite: 'mV', log: false },
          { cle: 't:od', libelle: 'O₂ dissous', groupe: 'terrain', unite: 'mg/l', log: false },
          { cle: 't:ce', libelle: 'Conductivité', groupe: 'terrain', unite: 'µS/cm', log: true },
          { cle: 't:t', libelle: 'Température', groupe: 'terrain', unite: '°C', log: false },
        ],
        mesures,
      }
    }
    if (qualiteGaz && fichesGaz) {
      for (const p of retenusAnalyse) {
        const i = associationFiches[p.nom] ?? -1
        const q = i >= 0 ? qualiteGaz.points[i] : null
        if (!q) continue
        mettre(p.nom, 't:o2', q.o2)
        mettre(p.nom, 't:co2', q.co2)
        mettre(p.nom, 't:pid', q.pidMax === null ? null : q.pidMax + 0.1)
      }
      return {
        variables: [
          { cle: 't:o2', libelle: 'O₂', groupe: 'terrain', unite: '%', log: false },
          { cle: 't:co2', libelle: 'CO₂', groupe: 'terrain', unite: 'ppm', log: true },
          { cle: 't:pid', libelle: 'PID', groupe: 'terrain', unite: 'ppm', log: true },
        ],
        mesures,
      }
    }
    return null
  }, [matrice, rapportNappe, qualiteGaz, fichesGaz, retenusAnalyse, associationFiches])

  // ---- Sampling sheets, chosen at step 2 -------------------------------------

  const [chargementFiches, setChargementFiches] = useState(false)
  const [erreurFiches, setErreurFiches] = useState<string | null>(null)
  /** Groundwater sheets: handed to Conditions de la nappe, which reads them. */
  const [fichesNappeACharger, setFichesNappeACharger] = useState<File[] | null>(null)
  const [fichiersNappe, setFichiersNappe] = useState<string[]>([])
  const [retraitNappe, setRetraitNappe] = useState(0)
  /** What Conditions de la nappe holds (sheets read, entries), for the dossier. */
  const [etatNappe, setEtatNappe] = useState<EtatNappe | null>(null)
  const [restaurationNappe, setRestaurationNappe] = useState<{ n: number; etat: EtatNappe } | null>(null)
  /** Groundwater: each sample's sampling depth from its sampling sheet (as Conditions de la nappe matches them). */
  const profondeursFiches = useMemo(() => {
    const d: Record<string, { haut: number; bas: number; note: string }> = {}
    if (matrice !== 'eau' || !etatNappe?.fiches.length) return d
    for (const p of points) {
      const cle = etatNappe.association[p.nom] ?? associationAuto(p.nom, etatNappe.fiches)
      const f = etatNappe.fiches.find((x) => cleFiche(x.ouvrage) === cle)
      if (f?.prelevement) d[p.nom] = { ...f.prelevement, note: f.notePrelevement ? `fiche : ${f.notePrelevement}` : 'fiche de prélèvement' }
    }
    return d
  }, [matrice, etatNappe, points])
  const echantillonsSortie = useMemo(() => {
    const plusieurs = campagnes.length > 1
    const principal = decrireEchantillons(retenus, qualifications, matrice === 'eau' ? positions : {}, depassementsParEchantillon, profondeursFiches, {
      ...(plusieurs ? { libelle: libelleCourt(campagnes[0], 0) } : {}),
      date: infoPrincipale.date,
    })
    if (!plusieurs || !matrice) return principal
    // The other campaigns' samples (not their blanks and duplicates), their exceedances against the ERM values.
    const autresListe = campagnes.slice(1).flatMap((c, k) => {
      const depasse: Record<string, number> = {}
      if (!sansReference)
        for (const p of c.lecture.parametres.CM) {
          const g = valeurGuideEn(matrice, p, { metaux, repere }, p.unite)
          if (!g) continue
          for (const pt of c.lecture.points) {
            const m = c.lecture.valeurs.CM[pt.nom]?.[p.cle]
            if (m && !m.inferieur && m.valeur !== null && m.valeur > g.valeur) depasse[pt.nom] = (depasse[pt.nom] ?? 0) + 1
          }
        }
      const points = c.lecture.points.filter((p) => !c.controles.includes(p.nom))
      return decrireEchantillons(points, {}, {}, depasse, {}, { prefixe: `${k + 1}|`, libelle: libelleCourt(c, k + 1), date: c.date })
    })
    // One well across the campaigns, as the comparison matches them ("Pz 01" and "PZ1"): named as in the latest file that has it.
    const groupe = new Map<string, string>()
    for (const o of ouvrages) {
      const nom = ouvrageDuNom(o.echantillons.find((n) => n !== null) ?? o.nom)
      o.echantillons.forEach((n, i) => n !== null && groupe.set(cleSortie(i, n), nom))
    }
    return [...principal, ...autresListe].map((e) => (groupe.has(e.cle) ? { ...e, ouvrage: groupe.get(e.cle)!, type: typeOuvrage(groupe.get(e.cle)!) } : e))
  }, [campagnes, ouvrages, retenus, qualifications, matrice, positions, depassementsParEchantillon, profondeursFiches, infoPrincipale.date, sansReference, metaux, repere])

  // ---- Kept in the open dossier: the files read and every entry made on them ----
  const sauve = useMemo(
    () => ({
      matrice,
      milieu,
      lecture,
      fichier,
      fichiers,
      notesFusion,
      saisies,
      exclus,
      horsSortie,
      unite,
      metaux,
      repere,
      sansReference,
      surcharges,
      parFamille,
      qualifications,
      seuilDoublon,
      positions,
      positionsDetectees,
      facteurAmontAval,
      infoPrincipale,
      autres,
      ouvragesManuels,
      facteurEvolution,
      titre,
      sousTitre,
      fichesGaz,
      assocManuelle,
      sourceDuree,
      sourceDebit,
      coucheApercu,
      fichiersNappe,
      etatNappe,
    }),
    [matrice, milieu, lecture, fichier, fichiers, notesFusion, saisies, exclus, horsSortie, unite, metaux, repere, sansReference, surcharges, parFamille, qualifications, seuilDoublon, positions, positionsDetectees, facteurAmontAval, infoPrincipale, autres, ouvragesManuels, facteurEvolution, titre, sousTitre, fichesGaz, assocManuelle, sourceDuree, sourceDebit, coucheApercu, fichiersNappe, etatNappe],
  )
  useSynchroDossier({
    outil: 'resultats-labo',
    version: 1,
    etat: sauve,
    estVide: matrice === null,
    appliquer: (d) => {
      setMatrice(d.matrice)
      setMilieu(d.milieu)
      setLecture(d.lecture)
      setFichier(d.fichier)
      setFichiers(d.fichiers)
      setNotesFusion(d.notesFusion)
      setSaisies(d.saisies)
      setExclus(d.exclus)
      setHorsSortie(d.horsSortie ?? {})
      setUnite(d.unite)
      // The dossier's settings win over the ones saved with the tool: they may have changed since.
      const r = reglagesDossier()
      setMetaux(r?.metaux ?? d.metaux)
      setRepere(r?.repere ?? d.repere)
      setSansReference(d.sansReference)
      setSurcharges(d.surcharges)
      setParFamille(d.parFamille)
      setQualifications(d.qualifications)
      setSeuilDoublon(d.seuilDoublon)
      setPositions(d.positions)
      setPositionsDetectees(d.positionsDetectees)
      setFacteurAmontAval(d.facteurAmontAval)
      setInfoPrincipale(d.infoPrincipale)
      setAutres(d.autres)
      setOuvragesManuels(d.ouvragesManuels)
      setFacteurEvolution(d.facteurEvolution)
      setTitre(d.titre)
      setSousTitre(d.sousTitre)
      setFichesGaz(d.fichesGaz)
      setAssocManuelle(d.assocManuelle)
      setSourceDuree(d.sourceDuree)
      setSourceDebit(d.sourceDebit)
      setCoucheApercu(d.coucheApercu)
      setFichiersNappe(d.fichiersNappe)
      setEtatNappe(d.etatNappe)
      const nappe = d.etatNappe
      setRestaurationNappe((r) => (nappe ? { n: (r?.n ?? 0) + 1, etat: nappe } : null))
      setFichesNappeACharger(null)
      setSelection({})
      setAAppliquer(vide)
      setErreur(null)
      setErreurFiches(null)
    },
  })

  async function chargerFichesPrelevement(fs: File[]) {
    if (!fs.length || !matrice) return
    setErreurFiches(null)
    if (matrice === 'eau') {
      setFichesNappeACharger(fs)
      setFichiersNappe((n) => [...new Set([...n, ...fs.map((f) => f.name)])])
      return
    }
    setChargementFiches(true)
    try {
      const lu = await lireClasseurs(fs)
      if (!lu.fiches.length) {
        setErreurFiches(
          `Aucune fiche de prélèvement reconnue dans ${fs.map((f) => f.name).join(', ')} : chaque onglet doit porter le débit d'échantillonnage ou le tableau de purge et d'échantillonnage (colonnes « Étape » et « Débit »).`,
        )
        return
      }
      chargerFiches(lu)
    } catch {
      setErreurFiches("Le fichier n'a pas pu être lu. Vérifiez qu'il s'agit d'un classeur Excel (.xlsx, .xls).")
    } finally {
      setChargementFiches(false)
    }
  }

  function retirerFiches() {
    setErreurFiches(null)
    if (matrice === 'eau') {
      setFichesNappeACharger(null)
      setFichiersNappe([])
      setRetraitNappe((n) => n + 1)
      return
    }
    setFichesGaz(null)
    setAssocManuelle({})
  }

  const [exportNappe, setExportNappe] = useState<'rapport' | 'recap' | null>(null)
  async function exporterNappe(quoi: 'rapport' | 'recap') {
    if (!rapportNappe) return
    setExportNappe(quoi)
    try {
      const { telechargerRapport, telechargerRecap } = await import('../lib/nappe/export')
      if (quoi === 'rapport') await telechargerRapport(rapportNappe, 'Conditions nappe.xlsx')
      else if (rapportNappe.recap) await telechargerRecap('Récapitulatif des paramètres de terrain', rapportNappe.recap, 'Recap parametres terrain.xlsx')
    } finally {
      setExportNappe(null)
    }
  }

  const avertissement = matrice && lecture ? avertissementMatrice(matrice, lecture) : null

  // Files handed by the dossier ("Analyser et exporter"): the matrix is set
  // first, then the main campaign, the earlier ones and the sampling sheets.
  const [transmis, setTransmis] = useState<Transmission<OptionsResultats> | null>(null)
  useTransmission<OptionsResultats>('resultats-labo', (t) => {
    // The dossier's settings (Réglages): reference values and subtitle.
    const r = dossierOuvert()?.fiche.reglages
    if (r?.metaux) setMetaux(r.metaux)
    if (r?.repere) setRepere(r.repere)
    if (r?.sousTitre) setSousTitre(r.sousTitre)
    if (t.options.milieu) setMilieu(t.options.milieu)
    setAssociationsDossier(t.options.associations ?? {})
    choisirMatrice(t.options.matrice)
    setTransmis(t)
  })
  useEffect(() => {
    if (!transmis || matrice !== transmis.options.matrice) return
    const t = transmis
    setTransmis(null)
    const o = t.options
    const fichiersDe = (indices: number[]) => indices.map((i) => t.fichiers[i]).filter(Boolean)
    void (async () => {
      setAutres([])
      await charger(fichiersDe(o.principale.indices))
      const amont = dossierOuvert()?.fiche.reglages?.amont
      if (amont?.length) {
        const cles = new Set(amont.map(cleOuvrageDossier))
        const pts = lireEtatPoints()
        const ref = pts.etat === 'pret' ? pts.points : []
        const choix = o.associations ?? {}
        const pointDu = (nom: string) => choix[nom] || (choix[nom] === undefined ? associerAuPoint(nom, 'eau', ref)?.point : undefined) || ouvrageDeEchantillon(nom)
        setPositions((p) => Object.fromEntries(Object.entries(p).map(([nom, pos]) => [nom, cles.has(cleOuvrageDossier(pointDu(nom))) ? 'amont' : pos])))
      }
      setInfoPrincipale({ date: o.principale.date, regime: o.principale.regime })
      for (const a of o.autres) await ajouterCampagne(fichiersDe(a.indices), null)
      if (o.autres.length) setAutres((liste) => liste.map((c, k) => ({ ...c, date: c.date || o.autres[k]?.date || '', regime: c.regime ?? o.autres[k]?.regime ?? null })))
      if (o.fiches.length) await chargerFichesPrelevement(fichiersDe(o.fiches))
      if (o.nappe) {
        setOuverts((v) => new Set([...v, 'nappe']))
        setTimeout(() => document.getElementById('volet-nappe')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 300)
      }
    })()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [transmis, matrice])

  return (
    <>
      <section className="section">
        <div className="container">
          <p className="eyebrow">Résultats de laboratoire</p>
          <h1 style={{ maxWidth: '24ch' }}>
            Mise en forme des résultats d'analyses
          </h1>
          <Chapo>
            Chargez le fichier transmis par le laboratoire : les résultats sont restitués dans un tableau Excel au format des rapports
            ERM, avec un onglet mis en forme et un onglet comparé aux valeurs guides ERM. Pour les gaz du sol et l'air, les masses par
            support sont converties en concentrations.
          </Chapo>

          <h2 className="etape">
            <span>1</span> Matrice
          </h2>
          <div className="grid grid--3 choix" role="radiogroup" aria-label="Matrice">
            {MATRICES.map((m) => (
              <button
                key={m.id}
                type="button"
                role="radio"
                aria-checked={matrice === m.id}
                className={`card choix__option${matrice === m.id ? ' choix__option--actif' : ''}`}
                onClick={() => choisirMatrice(m.id)}
              >
                <strong>{m.titre}</strong>
                <span>{m.detail}</span>
              </button>
            ))}
          </div>
          {matrice === 'air' && (
            <div className="grid grid--4" style={{ marginTop: '1rem', alignItems: 'end' }}>
              <label className="champ">
                Milieu
                <select value={milieu} onChange={(e) => setMilieu(e.target.value as MilieuAir)}>
                  <option value="gaz du sol">Gaz du sol</option>
                  <option value="air ambiant">Air ambiant</option>
                  <option value="air intérieur">Air intérieur</option>
                </select>
              </label>
              {lecture?.mode !== 'concentration' && (
                <label className="champ">
                  Unité de sortie
                  <select value={unite} onChange={(e) => setUnite(e.target.value as UniteSortie)}>
                    <option value="µg/m³">µg/m³</option>
                    <option value="mg/m³">mg/m³</option>
                  </select>
                </label>
              )}
            </div>
          )}

          {matrice && (
            <>
              <h2 className="etape">
                <span>2</span> Fichier du laboratoire
              </h2>
              <ZoneDepot
                titre="Déposez ici le ou les fichiers du laboratoire"
                aide={
                  <>
                    Excel (.xlsx, .xls) ou CSV — la disposition est reconnue automatiquement. Une campagne rendue en plusieurs fichiers :
                    sélectionnez-les ensemble (Ctrl ou Maj + clic), ils sont réunis dans un même tableau. Les fichiers sont lus dans votre
                    navigateur et ne sont envoyés nulle part.
                  </>
                }
                chargement={chargement}
                libelleChargement="Lecture…"
                multiple
                onFichiers={(fs) => void charger(fs)}
                actions={(choisir) => (
                  <button type="button" className="btn" onClick={choisir} disabled={chargement}>
                    Choisir un ou plusieurs fichiers
                  </button>
                )}
              />
            </>
          )}

          {erreur && (
            <p role="alert" className="alerte">
              {erreur}
            </p>
          )}

          {lecture && (
            <div className="card" style={{ marginTop: '1.5rem', maxWidth: '40rem' }}>
              {fichiers.length > 1 ? (
                <>
                  <strong>{fichiers.length} fichiers réunis dans un même tableau</strong>
                  <ul style={{ margin: '0.35rem 0 0', paddingLeft: '1.1rem', fontSize: '0.9rem' }}>
                    {fichiers.map((x, i) => (
                      <li key={`${i}-${x.nom}`} style={{ marginBottom: '0.2rem' }}>
                        {x.nom}{' '}
                        <span style={{ color: 'var(--color-muted)' }}>
                          ({x.lecture.points.length} échantillon{x.lecture.points.length > 1 ? 's' : ''}, {x.lecture.parametres.CM.length} paramètres)
                        </span>{' '}
                        <button type="button" className="btn btn--ghost btn--petit" onClick={() => reunir(fichiers.filter((_, k) => k !== i))}>
                          Retirer
                        </button>
                      </li>
                    ))}
                  </ul>
                </>
              ) : (
                <strong>{fichier}</strong>
              )}
              <p style={{ margin: '0.35rem 0 0', fontSize: '0.9rem', color: 'var(--color-muted)' }}>
                {lecture.feuille && <>Feuille{lecture.feuille.includes(', ') ? 's' : ''} « {lecture.feuille} » · </>}
                {points.length} échantillon{points.length > 1 ? 's' : ''} · {lecture.parametres.CM.length} paramètres
                {lecture.coucheControle ? ' · couche de mesure et couche de contrôle' : ''} · unités : {lecture.unites.join(', ')}
              </p>
              {lecture.mode === 'concentration' && (
                <p style={{ margin: '0.35rem 0 0', fontSize: '0.85rem' }}>
                  Résultats fournis directement en concentration dans l'air par le laboratoire (canister, sac, Radiello…) : l'étape de
                  conversion est sautée. Les masses par support et les colonnes en ppbV éventuelles ne sont pas reprises.
                </p>
              )}
              {conversion && lecture.lignesIgnorees.length > 0 && (
                <p style={{ margin: '0.35rem 0 0', fontSize: '0.85rem', color: 'var(--color-muted)' }}>
                  Lignes non converties (unité autre qu'une masse par support) : {lecture.lignesIgnorees.join(', ')}
                </p>
              )}
              {multi && (
                <div style={{ margin: '0.75rem 0 0', fontSize: '0.9rem' }}>
                  <label>
                    Export multi-campagnes : {multi.campagnes.length} campagnes dans ce fichier. Campagne mise en forme{' '}
                    <select value={multi.choisie} disabled={chargement} onChange={(e) => void charger([multi.fichier], e.target.value)}>
                      {multi.campagnes.map((c) => (
                        <option key={c.extrait} value={c.extrait}>
                          {c.libelle} — {c.lecture.points.length} échantillon{c.lecture.points.length > 1 ? 's' : ''}
                        </option>
                      ))}
                    </select>
                  </label>
                  <p style={{ margin: '0.35rem 0 0', fontSize: '0.85rem', color: 'var(--color-muted)' }}>
                    {matrice === 'eau' && autres.length > 0
                      ? `Elle est comparée ${autres.length > 1 ? `aux ${autres.length} campagnes précédentes` : 'à la campagne précédente'} (volet Campagnes). `
                      : ''}
                    Pour suivre toutes les campagnes dans le temps, ouvrez ce fichier dans Suivi temporel ; dans un dossier d’étude, chaque campagne
                    du fichier est rangée à sa date.
                  </p>
                </div>
              )}
              {notesFusion.map((n) => (
                <p key={n} style={{ margin: '0.35rem 0 0', fontSize: '0.85rem' }}>
                  {n}
                </p>
              ))}
              {avertissement && <p className="alerte" style={{ margin: '0.75rem 0 0' }}>{avertissement}</p>}
              <input
                ref={inputAjout}
                type="file"
                multiple
                accept=".xlsx,.xlsm,.xls,.csv"
                style={{ display: 'none' }}
                onChange={(e) => {
                  void ajouterFichier([...(e.target.files ?? [])])
                  e.target.value = ''
                }}
              />
              <p style={{ margin: '0.75rem 0 0', fontSize: '0.85rem', color: 'var(--color-muted)' }}>
                Le laboratoire a rendu la campagne en plusieurs fichiers ? Ajoutez les autres : échantillons et paramètres sont réunis dans un
                même tableau (un échantillon présent dans deux fichiers garde une seule colonne).
              </p>
              <button type="button" className="btn btn--petit" style={{ marginTop: '0.5rem' }} onClick={() => inputAjout.current?.click()} disabled={chargement}>
                {chargement ? 'Lecture…' : 'Ajouter des fichiers de la même campagne'}
              </button>
            </div>
          )}

          {lecture && (matrice === 'air' || matrice === 'eau') && (
            <DepotFiches
              matrice={matrice}
              chargement={chargementFiches}
              noms={matrice === 'air' ? (fichesGaz?.fichiers ?? []) : fichiersNappe}
              resume={
                matrice === 'air'
                  ? fichesGaz && `${fichesGaz.fiches.length} fiche${fichesGaz.fiches.length > 1 ? 's' : ''} lue${fichesGaz.fiches.length > 1 ? 's' : ''}${fichesGaz.ignores.length ? ` · onglets ignorés : ${fichesGaz.ignores.join(', ')}` : ''}`
                  : rapportNappe && `${rapportNappe.evaluations.filter((e) => e.ouvrage.fiche).length} ouvrage${rapportNappe.evaluations.filter((e) => e.ouvrage.fiche).length > 1 ? 's' : ''} avec fiche`
              }
              erreur={erreurFiches}
              onFichiers={chargerFichesPrelevement}
              onRetirer={retirerFiches}
            />
          )}
        </div>
      </section>

      {lecture && matrice && (
        <section className="section section--muted">
          <div className="container">
            <h2 className="etape">
              <span>3</span> Résultats et interprétation
            </h2>
            <p className="lede" style={{ marginBottom: '0.5rem' }}>
              Les chiffres clés de la campagne : cliquez une tuile pour ouvrir son détail, ou dépliez les volets ci-dessous. Les graphiques
              sont interactifs — un clic sur un point, une case ou un échantillon en donne la lecture.
            </p>
            <div className="grid grid--2" style={{ margin: '1.25rem 0 0.75rem', alignItems: 'end', maxWidth: '52rem' }}>
              <label className="champ">
                Valeurs de comparaison
                <select
                  value={sansReference ? 'aucune' : matrice === 'sol' ? metaux : matrice === 'air' ? repere : 'erm'}
                  onChange={(e) => {
                    const v = e.target.value
                    setSansReference(v === 'aucune')
                    if (matrice === 'sol' && v !== 'aucune') setMetaux(v as ContexteMetaux)
                    if (matrice === 'air' && v !== 'aucune') setRepere(v as Repere)
                    const reglage = matrice === 'sol' && v !== 'aucune' ? { metaux: v as ContexteMetaux } : matrice === 'air' && v !== 'aucune' ? { repere: v as Repere } : null
                    setReglageEnregistre(false)
                    if (reglage) void enregistrerReglages(reglage).then(setReglageEnregistre).catch(() => undefined)
                  }}
                >
                  {matrice === 'eau' && <option value="erm">Valeurs indicatives ERM — eaux souterraines</option>}
                  {matrice === 'sol' && (
                    <>
                      <option value="sur site">Valeurs ERM sols — métaux : bruit de fond (réutilisation sur site)</option>
                      <option value="hors site">Valeurs ERM sols — métaux : seuil de vigilance (usage hors site)</option>
                    </>
                  )}
                  {matrice === 'air' && (
                    <>
                      <option value="r1">Valeurs repères R1 — air intérieur</option>
                      <option value="r2">Valeurs repères R2 — air intérieur</option>
                      <option value="r3">Valeurs repères R3 — air intérieur</option>
                    </>
                  )}
                  <option value="aucune">Aucune valeur de comparaison</option>
                </select>
              </label>
            </div>
            <p style={{ fontSize: '0.85rem', color: 'var(--color-muted)', maxWidth: '52rem' }}>
              {sansReference
                ? "Résultats restitués sans comparaison : pas de colonne de valeur de comparaison, pas d'onglet « Valeurs guides ERM » dans l'export."
                : "Les valeurs de comparaison sont retrouvées par n° CAS ou par nom. Chacune peut être corrigée dans le tableau ci-dessous : une valeur saisie remplace la valeur ERM (« - » pour n'en retenir aucune)."}
              {reglagesDossier() && matrice !== 'eau' && !sansReference && (
                <> {reglageEnregistre ? 'Choix enregistré dans les réglages du dossier, ' : 'Choix des réglages du dossier, '}repris par la fiche des ouvrages, les livrables et le modèle 3D.</>
              )}
            </p>

            <div className="tuiles">
              <Tuile teinte="ardoise" valeur={retenusAnalyse.length} libelle={`échantillon${retenusAnalyse.length > 1 ? 's' : ''} interprété${retenusAnalyse.length > 1 ? 's' : ''}`} detail={controlesCampagne ? `+ ${controlesCampagne} de contrôle (blancs, doublons)` : undefined} onClick={() => ouvrir('qualite')} />
              <Tuile teinte="bleu" valeur={`${resume.quantifies}/${resume.composes}`} libelle="composés quantifiés" detail={resume.quantifies ? 'au moins une fois' : 'aucun composé quantifié'} onClick={() => ouvrir('carte')} />
              {!sansReference && (
                <Tuile
                  teinte="brique"
                  etat={resume.depassements ? 'alerte' : 'ok'}
                  valeur={resume.depassements}
                  libelle={`dépassement${resume.depassements > 1 ? 's' : ''} de la valeur de comparaison`}
                  detail={
                    resume.max && resume.max.ratio > 1
                      ? `${resume.composesDepasses.length} composé${resume.composesDepasses.length > 1 ? 's' : ''} · jusqu’à ${resume.max.ratio >= 10 ? Math.round(resume.max.ratio).toLocaleString('fr-FR') : fr(resume.max.ratio, 1)} fois la valeur de comparaison (${acronyme(resume.max.compose)}, ${resume.max.echantillon})`
                      : 'tous les résultats sous la valeur de comparaison'
                  }
                  onClick={() => ouvrir('carte')}
                />
              )}
              <Tuile
                teinte="violet"
                etat={anomaliesQualite.total ? 'vigilance' : 'ok'}
                valeur={anomaliesQualite.total}
                libelle={`point${anomaliesQualite.total > 1 ? 's' : ''} de contrôle qualité à voir`}
                detail={anomaliesQualite.detail || 'blancs, doublons et percée conformes'}
                onClick={() => ouvrir('qualite')}
              />
              {qualiteGaz && (
                <Tuile
                  teinte="vert"
                  etat={qualiteGaz.points.every((q) => q.verdict === 'representatif') ? 'ok' : 'vigilance'}
                  valeur={`${qualiteGaz.points.filter((q) => q.verdict === 'representatif').length}/${qualiteGaz.points.length}`}
                  libelle="points de gaz du sol représentatifs"
                  detail={`${qualiteGaz.points.filter((q) => q.verdict !== 'representatif').length} à vérifier (étanchéité, mesures)`}
                  onClick={() => ouvrir('gaz')}
                />
              )}
              {matrice === 'eau' && rapportNappe && (
                <Tuile
                  teinte="vert"
                  valeur={rapportNappe.synthese.classement.length}
                  libelle="ouvrages décrits par leurs fiches"
                  detail={resumeNappe(rapportNappe)}
                  onClick={() => ouvrir('nappe')}
                />
              )}
            </div>

            <Volet
              id="carte"
              teinte="bleu"
              titre="Carte des résultats"
              resume={sansReference ? 'Chaque résultat situé dans la gamme de son composé' : 'Chaque résultat comparé à sa valeur de comparaison, échantillon par échantillon'}
              ouvert={ouverts.has('carte')}
              onBasculer={() => basculer('carte')}
              badges={!sansReference && resume.depassements > 0 ? <span className="badge badge--elevee">{resume.depassements} dépassement{resume.depassements > 1 ? 's' : ''}</span> : undefined}
            >
              <CarteResultats
                lecture={lecture}
                echantillons={retenusAnalyse.map((p) => p.nom)}
                guides={guides}
                conversion={conversion ? { prelevements, unite } : null}
                avecReference={!sansReference}
              />
              <AnalyseApercu
                lecture={lecture}
                qualifications={qualifications}
                guides={guides}
                conversion={conversion ? { prelevements, unite } : null}
              />
            </Volet>

            {conversion && (
              <Volet
                id="prelevement"
                teinte="ocre"
                titre="Conditions de prélèvement"
                resume="Durée, débits et volume de chaque échantillon : la base de la conversion µg/support → µg/m³"
                ouvert={ouverts.has('prelevement')}
                onBasculer={() => basculer('prelevement')}
                badges={sansVolume.length ? <span className="badge badge--moderee">{sansVolume.length} sans volume</span> : <span className="badge badge--faible">volumes complets</span>}
              >
              <p className="lede" style={{ marginBottom: '1.25rem' }}>
                Volume prélevé = débit × durée ; avec un débit de début et de fin, le débit retenu est leur moyenne. Les fiches de
                prélèvement chargées à l’étape 2 renseignent durée et débits de chaque échantillon. Sinon, cochez des échantillons,
                saisissez durée et débit sur la ligne « Valeurs à appliquer », puis appliquez-les à la sélection ; une colonne copiée
                depuis Excel peut aussi être collée directement dans la première case.
              </p>

              <FichesGaz
                points={points}
                etat={fichesGaz}
                association={associationFiches}
                sourceDuree={sourceDuree}
                sourceDebit={sourceDebit}
                onAssocier={associerFiche}
                onSourceDuree={(s) => {
                  setSourceDuree(s)
                  if (fichesGaz) remplirDepuisFiches(fichesGaz, assocManuelle, s, sourceDebit)
                }}
                onSourceDebit={(s) => {
                  setSourceDebit(s)
                  if (fichesGaz) remplirDepuisFiches(fichesGaz, assocManuelle, sourceDuree, s)
                }}
              />

              <ExempleConversion lecture={lecture} prelevements={prelevements} unite={unite} />

              <TableauPrelevements
                points={points}
                prelevements={prelevements}
                saisies={saisies}
                setSaisies={setSaisies}
                exclus={exclus}
                setExclus={setExclus}
                selection={selection}
                setSelection={setSelection}
                aAppliquer={aAppliquer}
                setAAppliquer={setAAppliquer}
              />
              </Volet>
            )}

            {qualiteGaz && (
              <Volet
                id="gaz"
                teinte="vert"
                titre="Qualité des gaz du sol captés"
                resume="Étanchéité et représentativité d’après O₂, CO₂, H₂S, CO, LIE et PID des fiches (guide BRGM / INERIS 2016)"
                ouvert={ouverts.has('gaz')}
                onBasculer={() => basculer('gaz')}
                badges={<span className="badge badge--faible">{qualiteGaz.points.filter((q) => q.verdict === 'representatif').length} représentatifs</span>}
              >
                <NuageGaz points={qualiteGaz.points} />
                <details className="sous-volet">
                  <summary>Lecture point par point et synthèse</summary>
                  <QualiteGaz fiches={fichesGaz!.fiches} sourceDuree={sourceDuree} sourceDebit={sourceDebit} />
                </details>
              </Volet>
            )}

            {matrice === 'eau' && (
              <Volet
                id="nappe"
                teinte="vert"
                titre="Conditions de la nappe et qualité des purges"
                resume={rapportNappe ? 'États physico-chimiques, purges, déchloration réductrice et processus redox, ouvrage par ouvrage' : 'Chargez les fiches de prélèvement à l’étape 2'}
                ouvert={ouverts.has('nappe')}
                onBasculer={() => basculer('nappe')}
                badges={rapportNappe ? <span className="badge badge--faible">{rapportNappe.synthese.classement.length} ouvrages</span> : undefined}
              >
                <ConditionsNappe
                  labo={laboNappe}
                  aCharger={fichesNappeACharger}
                  retrait={retraitNappe}
                  onRapport={setRapportNappe}
                  restauration={restaurationNappe}
                  onEtat={setEtatNappe}
                />
              </Volet>
            )}

            {matrice === 'eau' && (
              <Volet
                id="campagnes"
                teinte="violet"
                titre="Comparaison de campagnes"
                resume={campagnes.length > 1 ? `${campagnes.length} campagnes comparées, ouvrage par ouvrage` : 'Ajoutez les résultats de campagnes antérieures pour suivre les évolutions'}
                ouvert={ouverts.has('campagnes')}
                onBasculer={() => basculer('campagnes')}
              >
                <Campagnes
                campagnes={
                  campagnes.length
                    ? campagnes
                    : [
                        {
                          lecture,
                          fichier,
                          ...infoPrincipale,
                          controles: lecture.points.filter((p) => estControle(qualifications[p.nom])).map((p) => p.nom),
                        },
                      ]
                }
                ouvrages={ouvrages}
                onInfo={(i, info) => (i === 0 ? setInfoPrincipale((x) => ({ ...x, ...info })) : setAutres((a) => a.map((c, k) => (k === i - 1 ? { ...c, ...info } : c))))}
                onAjouter={ajouterCampagne}
                onRetirer={(i) => {
                  setAutres((a) => a.filter((_, k) => k !== i - 1))
                  // The other campaigns' ticks are by rank: they no longer match.
                  setHorsSortie((h) => Object.fromEntries(Object.entries(h).filter(([k]) => !k.includes('|'))))
                  setOuvragesManuels(null)
                }}
                onOuvrages={setOuvragesManuels}
                facteur={facteurEvolution}
                onFacteur={setFacteurEvolution}
              />
              </Volet>
            )}

            {matrice === 'eau' && (
              <Volet
                id="positions"
                teinte="ardoise"
                titre="Positions hydrauliques"
                resume={
                  ouvragesHydro.length >= 2
                    ? `Profil des ${ouvragesHydro.length} ouvrages d’après leurs charges, concentrations de l’amont à l’aval, contribution du site`
                    : 'Ouvrages amont, aval et dans le panache : contribution du site (export expert)'
                }
                ouvert={ouverts.has('positions')}
                onBasculer={() => basculer('positions')}
                badges={ouvragesHydro.length >= 2 ? <span className="badge badge--faible">{ouvragesHydro.length} cotes NGF</span> : undefined}
              >
                <ProfilHydraulique ouvrages={ouvragesHydro} lecture={lecture} guides={sansReference ? {} : guides} positions={positions} onPositions={setPositions} />
              <PositionsHydrauliques
                points={lecture.points.filter((p) => !estControle(qualifications[p.nom]))}
                positions={positions}
                auto={positionsDetectees}
                onPositions={setPositions}
                facteur={facteurAmontAval}
                onFacteur={setFacteurAmontAval}
              />
              </Volet>
            )}

            <Volet
              id="qualite"
              teinte="violet"
              titre="Contrôle qualité"
              resume="Blancs, doublons et percée des tubes ; qualification des échantillons"
              ouvert={ouverts.has('qualite')}
              onBasculer={() => basculer('qualite')}
              badges={anomaliesQualite.total ? <span className="badge badge--moderee">{anomaliesQualite.total} à voir</span> : <span className="badge badge--faible">conforme</span>}
            >
              <ControleQualite
                lecture={lecture}
                qualifications={qualifications}
                onQualifier={(nom, q) => setQualifications({ ...qualifications, [nom]: q })}
                seuilDoublon={seuilDoublon}
                onSeuilDoublon={setSeuilDoublon}
                conversion={conversion}
              />
            </Volet>

            <Volet
              id="tableau"
              teinte="ocre"
              titre="Tableau des résultats et valeurs de comparaison"
              resume="L’aperçu du tableau Excel ; chaque valeur de comparaison peut y être corrigée"
              ouvert={ouverts.has('tableau')}
              onBasculer={() => basculer('tableau')}
            >
            <ApercuResultats
              lecture={lecture}
              matrice={matrice}
              retenus={retenus}
              conversion={conversion}
              prelevements={prelevements}
              unite={unite}
              repere={repere}
              sansReference={sansReference}
              guides={guides}
              surcharges={surcharges}
              setSurcharges={setSurcharges}
              parFamille={parFamille}
              setParFamille={setParFamille}
              famillesSansValeur={famillesSansValeur}
              coucheApercu={coucheApercu}
              setCoucheApercu={setCoucheApercu}
            />
            </Volet>

            <Volet
              id="signatures"
              teinte="brique"
              titre="Signatures et familles de points"
              resume={`Points qui se ressemblent d’après tous les composés analysés${terrainFamilles ? ' et les paramètres de terrain' : ''} ; signature de chaque point`}
              ouvert={ouverts.has('signatures')}
              onBasculer={() => basculer('signatures')}
            >
              <FamillesOuvrages
                lecture={lecture}
                echantillons={retenusAnalyse.map((p) => p.nom)}
                conversion={conversion ? { prelevements, unite } : null}
                terrain={terrainFamilles}
              />
              <SignaturesApercu lecture={lecture} qualifications={qualifications} metaux={matrice === 'sol'} />
            </Volet>
          </div>
        </section>
      )}

      {lecture && matrice && (
        <section className="section">
          <div className="container">
            <h2 className="etape">
              <span>4</span> Export
            </h2>
            <p className="lede" style={{ marginBottom: '0.75rem' }}>
              Les fichiers Excel de la campagne, prêts pour le rapport.
            </p>
            <div className="grid grid--4" style={{ margin: '1.25rem 0 1.5rem', alignItems: 'end' }}>
              <label className="champ" style={{ gridColumn: 'span 2' }}>
                Titre du tableau
                <input value={titre} placeholder={titreParDefaut} onChange={(e) => setTitre(e.target.value)} />
              </label>
              <label className="champ" style={{ gridColumn: 'span 2' }}>
                Sous-titre
                <input value={sousTitre} onChange={(e) => setSousTitre(e.target.value)} />
              </label>
            </div>
            {echantillonsSortie.length > 1 && (
              <SelectionSortie
                echantillons={echantillonsSortie}
                horsSortie={horsSortie}
                onHorsSortie={setHorsSortie}
                avecPositions={matrice === 'eau'}
                avecDepassements={!conversion && !sansReference}
              />
            )}
            <div className="exports-liste">
              <FichierExport
                teinte="bleu"
                titre="Tableau des résultats"
                nom={`Tableau X - Résultats ${libelle}.xlsx`}
                description={`Mis en forme${sansReference ? '' : ', comparé aux valeurs de comparaison'}, analyse par composé, contrôle qualité${matrice === 'eau' && rapportNappe ? ', conditions physico-chimiques et qualité des purges' : ''}${qualiteGaz ? ', qualité des gaz du sol captés' : ''}.`}
                enCours={export_ === 'standard'}
                desactive={!!export_ || !retenusSortie.length}
                onTelecharger={() => exporter(false)}
              />
              <FichierExport
                teinte="violet"
                titre="Export expert"
                nom={`Tableau X - Résultats ${libelle} - expert.xlsx`}
                description={`Le tableau des résultats, plus : dégradation des COHV, HAP, hydrocarbures et BTEX, signatures${matrice === 'eau' ? ', amont / aval' : ''}${matrice === 'eau' && rapportNappe ? ', atténuation naturelle (synthèse par ouvrage, criblage USEPA 1998)' : ''}${matrice === 'sol' ? ', admissibilité ISDI' : ''}, références des méthodes.`}
                enCours={export_ === 'expert'}
                desactive={!!export_ || !retenusSortie.length}
                onTelecharger={() => exporter(true)}
              />
              {matrice === 'eau' && rapportNappe && (
                <FichierExport
                  teinte="vert"
                  titre="Conditions de la nappe"
                  nom="Conditions nappe.xlsx"
                  description="Rapport complet : synthèse générale, récapitulatif terrain, synthèse par ouvrage, criblage USEPA 1998, paramètres de terrain, données, méthode et sources."
                  enCours={exportNappe === 'rapport'}
                  desactive={!!exportNappe}
                  onTelecharger={() => exporterNappe('rapport')}
                />
              )}
              {matrice === 'eau' && rapportNappe?.recap && (
                <FichierExport
                  teinte="ardoise"
                  titre="Récapitulatif des paramètres de terrain"
                  nom="Recap parametres terrain.xlsx"
                  description="Minimum, maximum et moyenne de chaque paramètre de terrain, avec la synthèse en quelques phrases."
                  enCours={exportNappe === 'recap'}
                  desactive={!!exportNappe}
                  onTelecharger={() => exporterNappe('recap')}
                />
              )}
            </div>
            {sansVolume.length > 0 && (
              <p style={{ fontSize: '0.88rem', color: 'var(--color-muted)', marginTop: '1rem' }}>
                Sans débit ni durée, aucune concentration pour : {sansVolume.map((p) => p.nom).join(', ')}.
              </p>
            )}
          </div>
        </section>
      )}
    </>
  )
}

/** The groundwater conditions in a line, for the summary tile. */
function resumeNappe(rp: RapportNappe): string {
  const n = new Map<string, number>()
  for (const c of rp.synthese.classement) n.set(LIBELLES_ETAT[c.etat].toLowerCase(), (n.get(LIBELLES_ETAT[c.etat].toLowerCase()) ?? 0) + 1)
  const fiches = rp.evaluations.map((e) => e.ouvrage.fiche).filter((f) => f && !f.vide)
  const stables = fiches.filter((f) => {
    const st = Object.values(f!.stabilite)
    return st.length && st.every((x) => x === 'stable')
  }).length
  return `${[...n.entries()].map(([e, k]) => `${k} ${e}`).join(' · ')} — purges stabilisées : ${stables}/${fiches.length}`
}
