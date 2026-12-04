/**
 * The groundwater plume in depth: each result placed where the water was
 * sampled, then kriged in three dimensions within the saturated zone.
 *
 * Sampling depth of a result, in this order:
 * 1. the depth written in the sample's name ("MW1 (5-9 m)", association.ts),
 *    below ground — and the other levels of a well sampled at several depths;
 * 2. the pump's depth of the sampling sheet of that campaign (within
 *    20 days), below the measuring point;
 * 3. the well's screen, below the water table of that campaign;
 * 4. else the top of the saturated zone at the well (2 m under the water
 *    level): said as such.
 *
 * Interpolation: ordinary kriging of log10 of the concentrations (half the
 * LQ when not quantified) with an anisotropic distance — a vertical metre
 * weighs `anisotropie` horizontal ones, as layered aquifers vary far more
 * downwards than sideways (Goovaerts 1997, § 2.5; Chilès & Delfiner 2012,
 * § 2.5.2) — its variogram fitted on those distances; inverse distance in
 * the same metric when the system cannot be solved. A block is estimated
 * within the site, within the horizontal reach of a sampled well, over the
 * whole saturated zone (below the water table, down to the base of the model and at least to the
 * depths sampled around — the model's blocks go down to the deepest sample, below the logs).
 * Within a few metres of the depths sampled by the wells around, it is
 * interpolated and classed; above or below them no measure constrains it:
 * a block still at or above the value there is shown apart, as extrapolated
 * (class 6), and counted on its own.
 *
 * Pure.
 */

import { cleOuvrage } from '../resultats/campagnes.ts'
import type { Base } from '../suivi/modele.ts'
import type { Placement } from './types.ts'
import type { FicheEau, ProfondeurEau } from './assemblage.ts'
import type { Palier } from './couleurs.ts'
import { ajusterVariogramme, gamma, inverser, type Variogramme } from './krigeage.ts'
import { espacementMedian, valeurEn, type Grille } from './interpolation.ts'
import { indexBloc, predicatEmprise, type Modele } from './modele.ts'

export type OrigineProfondeur = 'nom' | 'pompe' | 'crepine-fiche' | 'crepine' | 'nappe'

export const LIBELLES_ORIGINE_PROFONDEUR: Record<OrigineProfondeur, string> = {
  nom: "nom de l'échantillon",
  pompe: 'profondeur de prélèvement de la fiche',
  'crepine-fiche': 'crépine notée sur la fiche de prélèvement',
  crepine: "crépine de l'ouvrage d'après le log",
  nappe: 'haut de la nappe (profondeur inconnue)',
}

export interface PointEau3D {
  cle: string
  nom: string
  x: number
  y: number
  /** Sampled interval, elevations (m NGF, or from the ground in a relative model). */
  zHaut: number
  zBas: number
  /** Depths below ground (m), for the reader. */
  profHaut: number
  profBas: number
  valeur: number
  inferieur: boolean
  /** log10 of the concentration (half the LQ when not quantified). */
  v: number
  origine: OrigineProfondeur
}

/** What became of a sample of the campaign, for the plume in depth: the report shown under it. */
export type StatutEchantillon3D = 'utilise' | 'exclu' | 'hors-modele' | 'sans-coordonnees' | 'sans-profondeur' | 'doublon' | 'ecarte'

export interface LigneBilan3D {
  /** The lab's sample name when known, else the well's. */
  echantillon: string
  ouvrage: string | null
  fichier: string
  /** Concentration as the lab gave it, or null (sample set aside before the monitoring). */
  valeur: string | null
  statut: StatutEchantillon3D
  detail: string
  /** What the sampling sheet of the campaign gave for the well, or that there is none. */
  fiche?: string
  /** An inconsistency to check (pump outside the screen, name and sheet disagreeing). */
  alerte?: string
}

export const LIBELLES_STATUT_3D: Record<StatutEchantillon3D, string> = {
  utilise: 'utilisé',
  exclu: 'exclu par vous',
  'hors-modele': 'ouvrage absent du modèle',
  'sans-coordonnees': 'ouvrage sans coordonnées',
  'sans-profondeur': 'profondeur inconnue',
  doublon: 'doublon écarté',
  ecarte: 'écarté',
}

const JOURS = 86_400_000
const ecartJours = (a: string, b: string) => Math.abs(Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / JOURS
const log = (valeur: number, inferieur: boolean) => Math.log10(Math.max(1e-9, inferieur ? valeur / 2 : valeur))

/** The results of a compound at a campaign, each at its sampling depth. */
export function pointsEau3D(
  m: Modele,
  base: Base,
  profondeurs: ProfondeurEau[],
  compose: string,
  campagne: string,
  placements: Placement[] = [],
  fiches: FicheEau[] = [],
): { points: PointEau3D[]; ignores: string[]; bilan: LigneBilan3D[] } {
  const c = base.campagnes.find((x) => x.id === campagne)
  const points: PointEau3D[] = []
  const ignores: string[] = []
  const bilan: LigneBilan3D[] = []
  if (!c) return { points, ignores, bilan }
  const nomOuvrage = new Map(base.ouvrages.map((o) => [o.cle, o.nom]))
  // The lab's name of the sample put on a well, by file and well.
  const echantillonDe = new Map(placements.filter((x) => x.matrice === 'eau' && x.statut === 'place' && x.ouvrage).map((x) => [`${x.fichier}|${cleOuvrage(x.ouvrage!)}`, x.echantillon]))
  const ligne = (r: { ouvrage: string; fichier: string; brut: string }, statut: StatutEchantillon3D, detail: string, plus: { fiche?: string; alerte?: string } = {}) =>
    bilan.push({ echantillon: echantillonDe.get(`${r.fichier}|${r.ouvrage}`) ?? nomOuvrage.get(r.ouvrage) ?? r.ouvrage, ouvrage: nomOuvrage.get(r.ouvrage) ?? r.ouvrage, fichier: r.fichier, valeur: r.brut, statut, detail, ...plus })
  const nb = (v: number) => v.toLocaleString('fr-FR', { maximumFractionDigits: 1 })
  const prof = (h: number, b: number) => (Math.abs(h - b) < 0.01 ? `à ${nb(h)} m` : `de ${nb(h)} à ${nb(b)} m`)
  // The sheet of the well closest to the campaign, within 20 days.
  const ficheDe = (cle: string) =>
    fiches
      .filter((f) => f.ouvrage === cle && f.date && c.date && ecartJours(f.date, c.date) <= 20)
      .sort((a, b) => ecartJours(a.date, c.date) - ecartJours(b.date, c.date))[0] ?? null
  const decrireFiche = (f: FicheEau | null) => {
    if (!f) return 'aucune fiche de prélèvement de cet ouvrage à moins de 20 jours'
    const pompe = f.pompe
      ? `prélèvement ${prof(f.pompe.haut, f.pompe.bas)}${f.note ? ` (${f.note})` : ''}`
      : typeof f.sousFond === 'number'
        ? `pompe à ${nb(f.sousFond)} m du fond (« ${f.note ?? 'fond'} »), profondeur prise sur le log`
        : 'pas de profondeur de prélèvement lisible'
    const lu = [pompe, f.crepine ? `crépine ${prof(f.crepine.haut, f.crepine.bas)}` : null].filter(Boolean)
    return `fiche du ${f.date.split('-').reverse().join('/')} : ${lu.join(', ')} sous le repère`
  }
  const fichiers = new Set(c.fichiers)
  const deLaCampagne = (p: ProfondeurEau) => fichiers.has(p.fichier) || (p.date && c.date ? ecartJours(p.date, c.date) <= 20 : false)
  const charges = new Map(base.niveaux.filter((n) => n.campagne === campagne && n.charge !== null).map((n) => [n.ouvrage, n.charge!]))
  for (const r of base.resultats) {
    if (r.compose !== compose || r.campagne !== campagne) continue
    if (r.exclu) {
      ligne(r, 'exclu', 'résultat écarté dans le suivi')
      continue
    }
    const p = m.points.find((x) => x.cle === r.ouvrage)
    if (!p) {
      ligne(r, 'hors-modele', 'aucun point du dossier ni log de ce nom : associez l’échantillon à un ouvrage dans les contrôles du dossier, ou ajoutez l’ouvrage aux points')
      continue
    }
    if (!p.place) {
      ligne(r, 'sans-coordonnees', 'ouvrage sans coordonnées : complétez-les dans les points du dossier')
      continue
    }
    const sol = p.zSol
    const nappe = charges.get(p.cle) ?? null
    let haut: number | null = null
    let bas: number | null = null
    let origine: OrigineProfondeur = 'nappe'
    const parNom = profondeurs.find((d) => d.origine === 'nom' && !d.valeurs && d.ouvrage === p.cle && deLaCampagne(d))
    const fiche = ficheDe(p.cle)
    // Depths of the sheet are below its measuring point: as elevations.
    const repere = fiche?.repere ?? p.ouvrage?.repere ?? sol
    // "fond - 1 m" with no well depth on the sheet: the log's depth (below ground) less the offset.
    const fondLog = typeof fiche?.sousFond === 'number' && p.forage?.profondeur ? sol - p.forage.profondeur + fiche.sousFond : null
    const pompeZ = fiche?.pompe ? { haut: repere - fiche.pompe.haut, bas: repere - fiche.pompe.bas } : fondLog !== null ? { haut: fondLog, bas: fondLog } : null
    const crepineZ = fiche?.crepine ? { haut: repere - fiche.crepine.haut, bas: repere - fiche.crepine.bas } : p.crepine ? { haut: sol - p.crepine.de, bas: sol - p.crepine.a } : null
    const alertes: string[] = []
    // Without the measuring point's elevation, the sheet's depths are counted from the ground: off by the casing's height.
    if ((fiche?.pompe || fiche?.crepine) && fiche?.repere == null && p.ouvrage?.repere == null)
      alertes.push('cote du repère inconnue : profondeurs de la fiche comptées depuis le sol (écart = hauteur du tube hors sol) ; saisissez-la dans les points du dossier')
    if (pompeZ && crepineZ) {
      const milieu = (pompeZ.haut + pompeZ.bas) / 2
      if (milieu > crepineZ.haut + 0.5 || milieu < crepineZ.bas - 0.5)
        alertes.push(`prélèvement à ${nb(sol - milieu)} m sous le sol, hors de la crépine (${prof(sol - crepineZ.haut, sol - crepineZ.bas)}${fiche?.crepine ? ', fiche' : ', log'})`)
    }
    if (parNom && pompeZ) {
      const ecart = Math.abs((parNom.haut + parNom.bas) / 2 - (sol - (pompeZ.haut + pompeZ.bas) / 2))
      if (ecart > 1) alertes.push(`le nom donne ${prof(parNom.haut, parNom.bas)}, la fiche ${prof(sol - pompeZ.haut, sol - pompeZ.bas)} sous le sol`)
    }
    if (parNom) {
      ;[haut, bas, origine] = [sol - parNom.haut, sol - parNom.bas, 'nom']
    } else if (pompeZ) {
      // One depth: half a metre either side of the pump.
      const un = Math.abs(pompeZ.haut - pompeZ.bas) < 0.01
      ;[haut, bas, origine] = [pompeZ.haut + (un ? 0.5 : 0), pompeZ.bas - (un ? 0.5 : 0), 'pompe']
    } else if (fiche?.crepine && crepineZ) {
      haut = nappe !== null ? Math.min(crepineZ.haut, nappe) : crepineZ.haut
      bas = crepineZ.bas
      origine = 'crepine-fiche'
      if (bas >= haut) haut = bas + 0.5
    } else if (p.crepine) {
      haut = sol - p.crepine.de
      bas = sol - p.crepine.a
      if (nappe !== null) haut = Math.min(haut, nappe)
      origine = 'crepine'
      if (bas >= haut) haut = bas + 0.5
    } else if (nappe !== null) {
      ;[haut, bas] = [nappe, nappe - 2]
    } else if (p.forage?.niveauEau !== null && p.forage?.niveauEau !== undefined) {
      ;[haut, bas] = [sol - p.forage.niveauEau, sol - p.forage.niveauEau - 2]
    }
    if (haut === null || bas === null) {
      ignores.push(p.nom)
      ligne(r, 'sans-profondeur', 'ni profondeur dans le nom, ni fiche de prélèvement, ni crépine, ni niveau d’eau', { fiche: decrireFiche(fiche) })
      continue
    }
    points.push({ cle: p.cle, nom: p.nom, x: p.x, y: p.y, zHaut: haut, zBas: bas, profHaut: sol - haut, profBas: sol - bas, valeur: r.valeur, inferieur: r.inferieur, v: log(r.valeur, r.inferieur), origine })
    ligne(r, 'utilise', `${prof(sol - haut, sol - bas)} sous le sol (${LIBELLES_ORIGINE_PROFONDEUR[origine]})`, { fiche: decrireFiche(fiche), ...(alertes.length ? { alerte: alertes.join(' ; ') } : {}) })
  }
  // The other levels of the wells sampled at several depths.
  for (const d of profondeurs) {
    if (!d.valeurs || !deLaCampagne(d)) continue
    const val = d.valeurs[compose]
    const p = m.points.find((x) => x.cle === d.ouvrage)
    if (!val) continue
    const r = { ouvrage: d.ouvrage, fichier: d.fichier, brut: `${val.inferieur ? '< ' : ''}${val.valeur}` }
    if (!p?.place) {
      bilan.push({ echantillon: d.nom ?? d.ouvrage, ouvrage: nomOuvrage.get(d.ouvrage) ?? d.ouvrage, fichier: d.fichier, valeur: r.brut, statut: p ? 'sans-coordonnees' : 'hors-modele', detail: p ? 'ouvrage sans coordonnées' : 'ouvrage absent du modèle' })
      continue
    }
    bilan.push({ echantillon: d.nom ?? p.nom, ouvrage: p.nom, fichier: d.fichier, valeur: r.brut, statut: 'utilise', detail: `${prof(d.haut, d.bas)} sous le sol (autre profondeur de l’ouvrage, ${LIBELLES_ORIGINE_PROFONDEUR.nom})` })
    points.push({ cle: p.cle, nom: d.nom ?? p.nom, x: p.x, y: p.y, zHaut: p.zSol - d.haut, zBas: p.zSol - d.bas, profHaut: d.haut, profBas: d.bas, valeur: val.valeur, inferieur: val.inferieur, v: log(val.valeur, val.inferieur), origine: 'nom' })
  }
  // Samples set aside when put on the wells, in the campaign's files.
  const fichiers2 = new Set(c.fichiers)
  for (const x of placements) {
    if (x.matrice !== 'eau' || !fichiers2.has(x.fichier) || (x.statut !== 'doublon' && x.statut !== 'ecarte')) continue
    bilan.push({ echantillon: x.echantillon, ouvrage: x.ouvrage, fichier: x.fichier, valeur: null, statut: x.statut, detail: x.motif ?? '' })
  }
  return { points, ignores, bilan }
}

/** Class of the blocks at or above the value, above or below the depths sampled around. */
export const EXTRAPOLE = 6

/**
 * Classes of the plume in depth, from the widest extent to the potential source: a tenth of the
 * comparison value (where the contamination still shows), the value, ten and a hundred times it,
 * then the potential source — the plume's core, within a third of the highest estimate.
 */
export const CLASSES_PANACHE3D = [
  { niveau: 1, facteur: 0.1, couleur: '#efd98a', opacite: 0.16, nom: 'étendue élargie' },
  { niveau: 2, facteur: 1, couleur: '#f4a259', opacite: 0.3, nom: 'au-dessus de la valeur' },
  { niveau: 3, facteur: 10, couleur: '#e2672f', opacite: 0.42, nom: 'au-dessus de 10 fois la valeur' },
  { niveau: 4, facteur: 100, couleur: '#b8302a', opacite: 0.58, nom: 'au-dessus de 100 fois la valeur' },
  { niveau: 5, facteur: null, couleur: '#5c1230', opacite: 0.82, nom: 'source potentielle' },
  { niveau: EXTRAPOLE, facteur: 1, couleur: '#b9a7c9', opacite: 0.18, nom: 'extrapolé, au-delà des profondeurs prélevées' },
] as const

/** Vertical reach (m) of the sampled depths: beyond, the estimate is extrapolated. */
export const MARGE_VERTICALE = 3

/** Steps set by hand: at most as many as the default classes (the extrapolated blocks keep their own number). */
export const MAX_PALIERS = EXTRAPOLE - 1

/** Lower bounds set by hand, kept when usable: positive, increasing, at most MAX_PALIERS; else null. */
export function bornesValides(bornes: readonly number[] | null | undefined): number[] | null {
  if (!bornes) return null
  const b = [...new Set(bornes.filter((x) => Number.isFinite(x) && x > 0))].sort((a, c) => a - c).slice(0, MAX_PALIERS)
  return b.length ? b : null
}

/**
 * The default classes as steps, from the comparison value: a tenth of it, the value, ten and a
 * hundred times it, then the potential source (else a thousand times the value).
 */
export function paliersDepuisValeur(valeur: number, source: number | null = null): Palier[] {
  const p = CLASSES_PANACHE3D.filter((c) => c.niveau !== EXTRAPOLE && c.facteur !== null).map((c) => ({ min: arrondi(valeur * c.facteur!), couleur: c.couleur as string }))
  const cinq = source && source > valeur * 100 ? source : valeur * 1000
  return [...p, { min: arrondi(cinq), couleur: CLASSES_PANACHE3D[4].couleur }]
}

/** Five steps spread on the logarithm of the results measured (no comparison value). */
export function paliersDepuisDonnees(min: number, max: number): Palier[] {
  const a = Math.log10(Math.max(min, 1e-9))
  const b = Math.log10(Math.max(max, min * 10, 1e-9))
  return CLASSES_PANACHE3D.slice(0, MAX_PALIERS).map((c, i) => ({ min: arrondi(10 ** (a + ((b - a) * i) / MAX_PALIERS)), couleur: c.couleur }))
}

const arrondi = (x: number) => Number(x.toPrecision(2))

/** Colour, opacity and name of a class of the plume, the steps set by hand first. */
export function styleClasse3D(p: Pick<Panache3D, 'bornes' | 'paliers'> | null | undefined, niveau: number): { couleur: string; opacite: number; nom: string } {
  const c = CLASSES_PANACHE3D.find((x) => x.niveau === niveau) ?? CLASSES_PANACHE3D[0]
  if (!p?.bornes || niveau === EXTRAPOLE) return { couleur: c.couleur, opacite: c.opacite, nom: c.nom }
  return { couleur: p.paliers?.[niveau - 1]?.couleur ?? c.couleur, opacite: c.opacite, nom: `palier ${niveau}` }
}

/** The lower bound of a class (in the compound's unit), or null. */
export function seuilClasse(p: Pick<Panache3D, 'seuil' | 'source' | 'bornes'>, niveau: number): number | null {
  if (p.bornes && niveau !== EXTRAPOLE) return p.bornes[niveau - 1] ?? null
  const c = CLASSES_PANACHE3D.find((x) => x.niveau === niveau)
  if (!c || !p.seuil) return null
  return c.facteur === null ? (p.source?.seuil ?? null) : p.seuil * c.facteur
}

/** The class of a concentration (0: below the widest extent, or below the first step set by hand). */
export function classeConcentration3D(p: Pick<Panache3D, 'seuil' | 'source' | 'bornes'>, valeur: number): number {
  if (p.bornes) {
    for (let i = p.bornes.length - 1; i >= 0; i--) if (valeur >= p.bornes[i]) return i + 1
    return 0
  }
  if (!p.seuil) return 0
  if (p.source && valeur >= p.source.seuil && valeur >= p.seuil) return 5
  for (const c of [...CLASSES_PANACHE3D].reverse()) if (c.niveau !== EXTRAPOLE && c.facteur !== null && valeur >= p.seuil * c.facteur) return c.niveau
  return 0
}

export interface Panache3D {
  /** Lower bounds of the classes set by hand (compound's unit), in place of the default ones; null: default. */
  bornes?: number[] | null
  /** Their colours (page side: a colour changed does not compute the plume again). */
  paliers?: Palier[] | null
  /** By block: its class (CLASSES_PANACHE3D), 0 below the widest extent or not estimated. */
  valeurs: Uint8Array
  /** Blocks at or above the threshold (class 2 and up). */
  blocs: number
  /** Volume of aquifer at or above the threshold (m³). */
  volume: number
  /** Volume of each class (m³), by class number (EXTRAPOLE: at or above the value, beyond the sampled depths). */
  volumes?: number[]
  /** Depths below ground (m) sampled, and the deepest estimated (the base of the model). */
  profondeurs?: { de: number; a: number; fond: number } | null
  /** The potential source: blocks within a third of the highest estimate (`seuil`), and the highest result measured. */
  source?: { seuil: number; max: number; ouvrage: string; profondeur: string } | null
  seuil: number | null
  points: PointEau3D[]
  /** Wells sampled whose depth cannot be told (no name depth, sheet, screen or water level). */
  ignores: string[]
  methode: 'krigeage' | 'idw'
  variogramme: Variogramme | null
  anisotropie: number
  /** Every sample of the compound at the campaign, used or not and why (calculerPanache3D). */
  bilan?: LigneBilan3D[]
  /** Campaigns where the compound has results (ids), to point to another when this one has none. */
  campagnesAnalysees?: string[]
  /** Each sample against the blocks at its depth: shown in the plume or why not (same order as `points`). */
  diagnostic?: DiagnosticPoint3D[]
}

/** Why a sample is, or is not, found in the blocks of the plume at its depth. */
export type CauseDiagnostic3D =
  | 'represente'
  | 'non-quantifie'
  | 'sous-seuil'
  | 'panache-vide'
  | 'hors-grille'
  | 'hors-emprise'
  | 'hors-portee'
  | 'au-dessus-nappe'
  | 'sous-base'
  | 'lisse'

export const LIBELLES_CAUSE_3D: Record<CauseDiagnostic3D, string> = {
  represente: 'représenté',
  'non-quantifie': 'non quantifié',
  'sous-seuil': 'sous le dixième de la valeur',
  'panache-vide': 'aucun panache calculé',
  'hors-grille': 'hors de la grille du modèle',
  'hors-emprise': "hors de l'emprise du modèle",
  'hors-portee': 'hors de portée',
  'au-dessus-nappe': 'au-dessus de la nappe interpolée',
  'sous-base': 'sous la base du modèle',
  lisse: 'atténué par l’interpolation',
}

/** A block of the sample's column, within its sampled interval. */
export interface BlocDiagnostic3D {
  /** Layer of the block, its centre's elevation and depth below the sample's ground. */
  k: number
  z: number
  prof: number
  statut: 'classe' | 'au-dessus-nappe' | 'sous-base' | 'sous-dixieme'
  /** Class given to the block (0: none). */
  classe: number
  /** Concentration estimated at the block's centre, or null when not estimated. */
  estimation: number | null
}

export interface DiagnosticPoint3D {
  index: number
  nom: string
  profHaut: number
  profBas: number
  valeur: number
  inferieur: boolean
  /** Class of the measure itself (0: below a tenth of the value or not quantified). */
  classeMesure: number
  /** Highest class among the blocks of its sampled interval. */
  classeBlocs: number
  /** Highest concentration estimated in those blocks. */
  estimation: number | null
  /** Depths below the sample's ground, at the well: water table used, base of the model, bottom of the grid. */
  nappe: number | null
  fond: number | null
  fondGrille: number
  /** Results averaged with it (same well, same depth). */
  moyenneAvec: number
  blocs: BlocDiagnostic3D[]
  cause: CauseDiagnostic3D
  explication: string
}

/**
 * The plume in the aquifer's blocks. `seuil`: the comparison value (else the
 * lowest quantified result: the extent of what was found); `nappe`: the water
 * table of the campaign on the ground grid, else the sampled depths bound
 * the saturated zone.
 */
export function panache3d(m: Modele, pts: PointEau3D[], seuil: number | null, nappe: Grille | null, anisotropie = 10, ignores: string[] = [], bornesSaisies: readonly number[] | null = null): Panache3D {
  const bornes = bornesValides(bornesSaisies)
  const g = m.blocs
  const valeurs = new Uint8Array(g.nx * g.ny * g.nz)
  const quantifies = pts.filter((p) => !p.inferieur)
  const s = seuil && seuil > 0 ? seuil : quantifies.length ? Math.min(...quantifies.map((p) => p.valeur)) : null
  // The highest result: the potential source, when above the threshold.
  const plusFort = quantifies.reduce<PointEau3D | null>((a, p) => (!a || p.valeur > a.valeur ? p : a), null)
  const nbFr = (v: number) => v.toLocaleString('fr-FR', { maximumFractionDigits: 1 })
  // The potential source is a class of the default scale only.
  const source =
    !bornes && s && plusFort && plusFort.valeur >= s
      ? { seuil: plusFort.valeur, max: plusFort.valeur, ouvrage: m.points.find((x) => x.cle === plusFort.cle)?.nom ?? plusFort.nom, profondeur: plusFort.profHaut === plusFort.profBas ? `${nbFr(plusFort.profHaut)} m` : `${nbFr(plusFort.profHaut)}–${nbFr(plusFort.profBas)} m` }
      : null
  const vide: Panache3D = { valeurs, blocs: 0, volume: 0, volumes: [0, 0, 0, 0, 0, 0, 0], source, seuil: s, bornes, points: pts, ignores, methode: 'idw', variogramme: null, anisotropie }
  // Below the widest class (a tenth of the value, or the first step set by hand), nothing is classed.
  const plancher = bornes ? bornes[0] : s ? s / 10 : null
  if (!pts.length || !s || !plancher || !quantifies.some((p) => p.valeur >= plancher)) {
    const pourquoi = !s ? 'aucune valeur de comparaison ni résultat quantifié' : `aucun résultat quantifié n’atteint ${bornes ? 'le premier palier' : 'le dixième de la valeur'} (${nbFr(plancher ?? s / 10)})`
    vide.diagnostic = pts.map((p, index) => ({
      index,
      nom: p.nom,
      profHaut: p.profHaut,
      profBas: p.profBas,
      valeur: p.valeur,
      inferieur: p.inferieur,
      classeMesure: 0,
      classeBlocs: 0,
      estimation: null,
      nappe: null,
      fond: null,
      fondGrille: p.zHaut + p.profHaut - g.z0,
      moyenneAvec: 0,
      blocs: [],
      cause: p.inferieur ? 'non-quantifie' : 'panache-vide',
      explication: `Pas de panache en volume : ${pourquoi}.`,
    }))
    return vide
  }

  // A datum at the middle of the saturated part of its interval: a screen "5–9 m" under a water
  // table at 7 m is water from 7 to 9 m, not at 7 m (where the anisotropy would set it apart from the
  // blocks below the water table).
  const zDonnee = (p: PointEau3D) => {
    const toit = nappe ? valeurEn(nappe, p.x, p.y) : Number.NaN
    const haut = Number.isFinite(toit) && toit < p.zHaut && toit > p.zBas ? toit : p.zHaut
    return (haut + p.zBas) / 2
  }
  const cleDe = (p: PointEau3D) => `${p.cle}|${zDonnee(p).toFixed(2)}`
  // One datum per well and depth (the mean of duplicates): a singular system otherwise.
  const parPosition = new Map<string, { x: number; y: number; z: number; v: number[] }>()
  for (const p of pts) {
    const z = zDonnee(p)
    const k = cleDe(p)
    if (!parPosition.has(k)) parPosition.set(k, { x: p.x, y: p.y, z, v: [] })
    parPosition.get(k)!.v.push(p.v)
  }
  const donnees = [...parPosition.values()].map((d) => ({ x: d.x, y: d.y, z: d.z, v: d.v.reduce((a, b) => a + b, 0) / d.v.length }))
  const distance = (a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }) => Math.hypot(a.x - b.x, a.y - b.y, anisotropie * (a.z - b.z))

  let estimer: (x: number, y: number, z: number) => number
  let methode: Panache3D['methode'] = 'idw'
  let variogramme: Variogramme | null = null
  const idw3 = (x: number, y: number, z: number) => {
    let sw = 0
    let sv = 0
    for (const d of donnees) {
      const h = distance(d, { x, y, z })
      if (h < 1e-6) return d.v
      const w = 1 / (h * h)
      sw += w
      sv += w * d.v
    }
    return sv / sw
  }
  if (donnees.length >= 3) {
    variogramme = ajusterVariogramme(donnees, distance)
    const duale = krigeageDual(donnees, variogramme, distance)
    if (duale) {
      estimer = duale
      methode = 'krigeage'
    } else estimer = idw3
  } else estimer = idw3

  const puits = [...new Map(pts.map((p) => [p.cle, { x: p.x, y: p.y }])).values()]
  const portee = Math.max(20, m.portee, 0.75 * (espacementMedian(puits) || 0))
  const marge = MARGE_VERTICALE
  const dedans = predicatEmprise(m)
  const ls = Math.log10(s)
  const lPlancher = Math.log10(plancher)
  const lBornes = bornes?.map(Math.log10) ?? null
  // First the estimates (log10), then the classes: the source is read on the estimated field.
  const estimes = new Float32Array(valeurs.length).fill(Number.NaN)
  const extrapoles = new Uint8Array(valeurs.length)
  let vMax = -Infinity
  let fondProf = 0
  const compte = [0, 0, 0, 0, 0, 0, 0]
  let n = 0
  for (let j = 0; j < g.ny; j++) {
    const y = g.y0 + (j + 0.5) * g.dy
    for (let i = 0; i < g.nx; i++) {
      const x = g.x0 + (i + 0.5) * g.dx
      if (!dedans(x, y)) continue
      const proches = pts.filter((p) => Math.hypot(p.x - x, p.y - y) <= portee)
      if (!proches.length) continue
      const sol = valeurEn(m.sol, x, y)
      const fond = valeurEn(m.base, x, y)
      const toit = nappe ? valeurEn(nappe, x, y) : Number.NaN
      // Interpolated between the sampled depths of the wells around (with the margin)...
      const hautPreleve = Math.max(...proches.map((p) => p.zHaut)) + marge
      const basPreleve = Math.min(...proches.map((p) => p.zBas)) - marge
      // ...estimated over the whole saturated zone: water table (else the sampled depths) to the base.
      const haut = Math.min(Number.isFinite(toit) ? toit : hautPreleve, Number.isFinite(sol) ? sol : Infinity)
      // Down to the base of the model, and at least to the depths sampled around (below the deepest log).
      const bas = Number.isFinite(fond) ? Math.min(fond, basPreleve) : basPreleve
      if (Number.isFinite(sol) && Number.isFinite(bas)) fondProf = Math.max(fondProf, sol - bas)
      for (let k = 0; k < g.nz; k++) {
        const z = g.z0 + (k + 0.5) * g.dz
        if (z > haut || z < bas) continue
        const v = estimer(x, y, z)
        const q = indexBloc(g, i, j, k)
        if (z > hautPreleve || z < basPreleve) {
          // No measure constrains it: only what still reaches the value, apart.
          if (v >= ls) extrapoles[q] = 1
          continue
        }
        // Estimated from the lowest class or the value down: the volume above the value is counted whatever the steps.
        if (v < Math.min(lPlancher, ls)) continue
        estimes[q] = v
        if (v > vMax) vMax = v
      }
    }
  }
  // The potential source: within half an order of magnitude of the highest estimate (a third of
  // it), when that is above the threshold — the hottest part of the plume, around the highest result.
  const lsSource = source && vMax >= ls ? Math.max(ls, vMax - 0.5) : Infinity
  if (source) source.seuil = Number.isFinite(lsSource) ? Number((10 ** lsSource).toPrecision(3)) : source.seuil
  for (let q = 0; q < estimes.length; q++) {
    const v = estimes[q]
    if (Number.isNaN(v)) continue
    let niveau = 0
    if (lBornes) for (let i = lBornes.length - 1; i >= 0 && !niveau; i--) niveau = v >= lBornes[i] ? i + 1 : 0
    else niveau = v >= lsSource ? 5 : v >= ls + 2 ? 4 : v >= ls + 1 ? 3 : v >= ls ? 2 : 1
    if (niveau) {
      valeurs[q] = niveau
      compte[niveau]++
    }
    // The volume above the comparison value, whatever the classes.
    if (v >= ls) n++
  }
  for (let q = 0; q < extrapoles.length; q++) {
    if (!extrapoles[q]) continue
    valeurs[q] = EXTRAPOLE
    compte[EXTRAPOLE]++
  }
  // Depths below ground: the sampled ones, and the deepest estimated.
  const profondeurs = { de: Math.min(...pts.map((p) => p.profHaut)), a: Math.max(...pts.map((p) => p.profBas)), fond: Math.max(fondProf, ...pts.map((p) => p.profBas)) }
  const v1 = g.dx * g.dy * g.dz
  const sourceClasse = source && Number.isFinite(lsSource) ? { seuil: 10 ** lsSource } : null
  const diagnostic = pts.map((p, index) =>
    diagnostiquerPoint(p, index, { m, nappe, pts, portee, dedans, estimer, valeurs, ls, lsSource, seuil: s, plancher, bornes, source: sourceClasse, cleDe }),
  )
  return { valeurs, blocs: n, volume: n * v1, volumes: compte.map((c) => c * v1), profondeurs, source, seuil: s, bornes, points: pts, ignores, methode, variogramme, anisotropie, diagnostic }
}

interface ContexteDiagnostic {
  m: Modele
  nappe: Grille | null
  pts: PointEau3D[]
  portee: number
  dedans: (x: number, y: number) => boolean
  estimer: (x: number, y: number, z: number) => number
  valeurs: Uint8Array
  ls: number
  lsSource: number
  seuil: number
  plancher: number
  bornes: number[] | null
  source: { seuil: number } | null
  cleDe: (p: PointEau3D) => string
}

/**
 * One sample against the blocks of its column within its sampled interval, with the same tests as
 * the plume (extent, reach, water table, base, a tenth of the value), the estimate at each block's
 * centre, and the first reason it does not show at its own class.
 */
function diagnostiquerPoint(p: PointEau3D, index: number, c: ContexteDiagnostic): DiagnosticPoint3D {
  const g = c.m.blocs
  const nb = (v: number) => v.toLocaleString('fr-FR', { maximumFractionDigits: 2 })
  // Depths below the sample's own ground (its well's collar).
  const solPt = p.zHaut + p.profHaut
  const prof = (z: number) => solPt - z
  const classeMesure = p.inferieur ? 0 : classeConcentration3D({ seuil: c.seuil, bornes: c.bornes, source: c.source && { seuil: c.source.seuil, max: 0, ouvrage: '', profondeur: '' } }, p.valeur)
  const cle = c.cleDe(p)
  const moyenneAvec = c.pts.filter((q) => q !== p && c.cleDe(q) === cle).length
  const toit = c.nappe ? valeurEn(c.nappe, p.x, p.y) : Number.NaN
  const fond = valeurEn(c.m.base, p.x, p.y)
  const base: Omit<DiagnosticPoint3D, 'cause' | 'explication'> = {
    index,
    nom: p.nom,
    profHaut: p.profHaut,
    profBas: p.profBas,
    valeur: p.valeur,
    inferieur: p.inferieur,
    classeMesure,
    classeBlocs: 0,
    estimation: null,
    nappe: Number.isFinite(toit) ? prof(toit) : null,
    fond: Number.isFinite(fond) ? prof(fond) : null,
    fondGrille: prof(g.z0),
    moyenneAvec,
    blocs: [],
  }
  const fin = (cause: CauseDiagnostic3D, explication: string, plus: Partial<DiagnosticPoint3D> = {}): DiagnosticPoint3D => ({ ...base, ...plus, cause, explication })

  const i = Math.floor((p.x - g.x0) / g.dx)
  const j = Math.floor((p.y - g.y0) / g.dy)
  if (i < 0 || j < 0 || i >= g.nx || j >= g.ny) return fin('hors-grille', 'L’ouvrage est hors de l’emprise horizontale de la grille de blocs.')
  const xc = g.x0 + (i + 0.5) * g.dx
  const yc = g.y0 + (j + 0.5) * g.dy
  // The layers whose block meets the sampled interval (at least the nearest one).
  const zHautGrille = g.z0 + g.nz * g.dz
  if (p.zBas >= zHautGrille || p.zHaut <= g.z0) {
    const dessous = p.zHaut <= g.z0
    return fin(
      'hors-grille',
      dessous
        ? `Prélevé de ${nb(p.profHaut)} à ${nb(p.profBas)} m, sous le fond de la grille de blocs (${nb(prof(g.z0))} m sous le sol ici) : la profondeur de ce prélèvement n’a pas été transmise au modèle (nom ou fiche de prélèvement non rattachés à l’ouvrage).`
        : `Prélevé au-dessus du haut de la grille de blocs (${nb(prof(zHautGrille))} m sous le sol ici).`,
    )
  }
  if (!c.dedans(xc, yc))
    return fin(
      'hors-emprise',
      c.m.parcelles
        ? 'L’ouvrage est hors des parcelles du site : le modèle, et donc le panache en volume, s’arrête aux parcelles du dossier. Ajoutez les parcelles voisines au dossier pour l’y inclure.'
        : 'L’ouvrage est hors de la zone couverte par les logs : aucun bloc n’y est estimé. Ajoutez son log, ou étendez la géologie au-delà des forages.',
    )
  const proches = c.pts.filter((q) => Math.hypot(q.x - xc, q.y - yc) <= c.portee)
  if (!proches.length) return fin('hors-portee', `Aucun prélèvement à moins de ${nb(c.portee)} m du centre du bloc.`)
  const hautPreleve = Math.max(...proches.map((q) => q.zHaut)) + MARGE_VERTICALE
  const basPreleve = Math.min(...proches.map((q) => q.zBas)) - MARGE_VERTICALE
  const toitC = c.nappe ? valeurEn(c.nappe, xc, yc) : Number.NaN
  const solC = valeurEn(c.m.sol, xc, yc)
  const fondC = valeurEn(c.m.base, xc, yc)
  const haut = Math.min(Number.isFinite(toitC) ? toitC : hautPreleve, Number.isFinite(solC) ? solC : Infinity)
  const bas = Number.isFinite(fondC) ? Math.min(fondC, basPreleve) : basPreleve
  let k0 = Math.floor((p.zBas - g.z0) / g.dz)
  let k1 = Math.ceil((p.zHaut - g.z0) / g.dz) - 1
  k0 = Math.max(0, Math.min(g.nz - 1, k0))
  k1 = Math.max(k0, Math.min(g.nz - 1, k1))
  const blocs: BlocDiagnostic3D[] = []
  for (let k = k1; k >= k0; k--) {
    const z = g.z0 + (k + 0.5) * g.dz
    const q = indexBloc(g, i, j, k)
    const est = 10 ** c.estimer(xc, yc, z)
    const statut: BlocDiagnostic3D['statut'] = z > haut ? 'au-dessus-nappe' : z < bas ? 'sous-base' : c.valeurs[q] ? 'classe' : 'sous-dixieme'
    blocs.push({ k, z, prof: prof(z), statut, classe: statut === 'classe' ? c.valeurs[q] : 0, estimation: statut === 'classe' || statut === 'sous-dixieme' ? est : null })
  }
  const classeBlocs = Math.max(0, ...blocs.map((b) => b.classe))
  const estimes = blocs.filter((b) => b.estimation !== null).map((b) => b.estimation!)
  const estimation = estimes.length ? Math.max(...estimes) : null
  Object.assign(base, { blocs, classeBlocs, estimation })
  const exclus = blocs.filter((b) => b.statut === 'au-dessus-nappe' || b.statut === 'sous-base')
  const partiel = exclus.length && exclus.length < blocs.length ? ` ${exclus.length} des ${blocs.length} blocs de l’intervalle prélevé sont hors de la zone saturée (nappe à ${base.nappe !== null ? `${nb(base.nappe)} m` : '—'}, base à ${base.fond !== null ? `${nb(base.fond)} m` : '—'}).` : ''

  if (p.inferieur) return fin('non-quantifie', 'Résultat non quantifié : la moitié de la LQ entre dans l’interpolation, la boule est grise.' + partiel)
  if (!classeMesure) return fin('sous-seuil', `Mesure sous ${c.bornes ? 'le premier palier' : 'le dixième de la valeur'} (${nb(c.plancher)}) : hors de toute classe, c’est normal.` + partiel)
  if (exclus.length === blocs.length) {
    const auDessus = exclus.every((b) => b.statut === 'au-dessus-nappe')
    return auDessus
      ? fin(
          'au-dessus-nappe',
          `La nappe interpolée de la campagne passe à ${base.nappe !== null ? `${nb(base.nappe)} m` : '—'} sous le sol au droit de l’ouvrage, sous l’intervalle prélevé (${nb(p.profHaut)}–${nb(p.profBas)} m) : ces blocs sont hors de la zone saturée. Vérifiez le niveau d’eau de cet ouvrage et des ouvrages voisins à cette campagne.`,
        )
      : fin(
          'sous-base',
          `La base du modèle passe à ${base.fond !== null ? `${nb(base.fond)} m` : '—'} sous le sol au droit de l’ouvrage, au-dessus de l’intervalle prélevé (${nb(p.profHaut)}–${nb(p.profBas)} m) : la base suit les forages les plus profonds (logs) et ne descend pas jusqu’à ce prélèvement. Complétez la profondeur du forage (log ou coupe saisie).`,
        )
  }
  if (classeBlocs >= classeMesure) {
    const nom = styleClasse3D({ bornes: c.bornes }, classeBlocs).nom
    return fin('represente', `Bloc en classe ${classeBlocs} (${nom}) à cette profondeur.` + (moyenneAvec ? ` Moyenné avec ${moyenneAvec} autre(s) résultat(s) au même ouvrage et à la même profondeur.` : '') + partiel)
  }
  const raisons = [
    `l’estimation au centre du bloc (${estimation !== null ? nb(estimation) : '—'}) est plus faible que la mesure (${nb(p.valeur)})`,
    moyenneAvec ? `elle est moyennée avec ${moyenneAvec} autre(s) résultat(s) au même ouvrage et à la même profondeur` : null,
    Math.hypot(xc - p.x, yc - p.y) > 0.5 ? `le centre du bloc est à ${nb(Math.hypot(xc - p.x, yc - p.y))} m de l’ouvrage` : null,
    'le krigeage lisse les valeurs isolées entre des ouvrages plus faibles (pépite du variogramme, anisotropie verticale)',
  ].filter(Boolean)
  return fin('lisse', `Classe ${classeMesure} mesurée, ${classeBlocs ? `classe ${classeBlocs}` : 'aucune classe'} dans les blocs : ${raisons.join(' ; ')}.` + partiel)
}

/**
 * Ordinary kriging in its dual form: the weights of the data solved once,
 * then each estimate a single sum over the data — the plume's thousands of
 * blocks would otherwise each cost a matrix product (the estimate is the
 * same: Σ λi vi = kᵀ K⁻¹ [v; 0], K symmetric).
 */
function krigeageDual(donnees: { x: number; y: number; z: number; v: number }[], v: Variogramme, distance: (a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }) => number): ((x: number, y: number, z: number) => number) | null {
  const n = donnees.length
  const K = Array.from({ length: n + 1 }, (_, i) => Array.from({ length: n + 1 }, (_, j) => (i === n || j === n ? (i === n && j === n ? 0 : 1) : gamma(v, distance(donnees[i], donnees[j])))))
  const Ki = inverser(K)
  if (!Ki) return null
  const b = [...donnees.map((d) => d.v), 0]
  const w = Ki.map((ligne) => ligne.reduce((a, x, j) => a + x * b[j], 0))
  return (x, y, z) => {
    let est = w[n]
    for (let i = 0; i < n; i++) {
      const h = distance(donnees[i], { x, y, z })
      if (h < 1e-6) return donnees[i].v
      est += w[i] * gamma(v, h)
    }
    return est
  }
}

/** Both steps, for the worker: the points of a compound at a campaign, then their plume. */
export function calculerPanache3D(
  m: Modele,
  base: Base,
  profondeurs: ProfondeurEau[],
  compose: string,
  campagne: string,
  seuil: number | null,
  nappe: Grille | null,
  anisotropie = 10,
  placements: Placement[] = [],
  fiches: FicheEau[] = [],
  bornes: readonly number[] | null = null,
): Panache3D {
  const { points, ignores, bilan } = pointsEau3D(m, base, profondeurs, compose, campagne, placements, fiches)
  const campagnesAnalysees = [...new Set(base.resultats.filter((r) => r.compose === compose && !r.exclu).map((r) => r.campagne))]
  return { ...panache3d(m, points, seuil, nappe, anisotropie, ignores, bornes), bilan, campagnesAnalysees }
}
