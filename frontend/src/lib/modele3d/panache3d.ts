/**
 * The groundwater plume in volume, over the whole saturated thickness: each
 * result placed where the water was sampled, then kriged in three
 * dimensions from the water table of the date down to the base of the
 * model.
 *
 * Sampling depth of a result, in this order:
 * 1. the depth written in the sample's name ("MW1 (15-18 m)", another level
 *    of a well sampled at several depths), or the one its name gave before
 *    it was renamed after its well (assemblage.ts), below ground;
 * 2. the pump's depth of the sampling sheet of that campaign (within 20
 *    days), below the measuring point;
 * 3. the well's screen, below the water table of that campaign;
 * 4. else the top of the saturated zone at the well (2 m under the water
 *    level): said as such.
 *
 * Interpolation: ordinary kriging of log10 of the concentrations (half the
 * LQ when not quantified) with an anisotropic distance — a vertical metre
 * weighs `anisotropie` horizontal ones, as layered aquifers vary far more
 * downwards than sideways (Goovaerts 1997, § 2.5; Chilès & Delfiner 2012,
 * § 2.5.2) — its variogram fitted on those distances; inverse distance in
 * the same metric when the system cannot be solved or the data are too
 * many. Dual form: the weights solved once, each block a single sum.
 *
 * Every block of the saturated zone within the horizontal reach of a
 * sampled well is estimated, whatever its depth — beyond the site's
 * parcels too: a plume does not stop at the cadastre. A block between the
 * shallowest and the deepest sampled depths of the wells around it (with a
 * margin of `MARGE` m) is interpolated; above or below, nothing was sampled:
 * the estimate is an extrapolation, drawn apart and counted apart. The
 * depth profile (volume above the threshold slice by slice below ground)
 * tells where the plume is and where the data stop.
 *
 * Pure.
 */

import type { Base } from '../suivi/modele.ts'
import type { ProfondeurEau } from './assemblage.ts'
import { ajusterVariogramme, gamma, inverser, type Variogramme } from './krigeage.ts'
import { espacementMedian, valeurEn, type Grille } from './interpolation.ts'
import { indexBloc, type Modele } from './modele.ts'
import { cleOuvrage } from '../resultats/campagnes.ts'

export type OrigineProfondeur = 'nom' | 'pompe' | 'crepine' | 'nappe'

export const LIBELLES_ORIGINE_PROFONDEUR: Record<OrigineProfondeur, string> = {
  nom: "nom de l'échantillon",
  pompe: 'fiche de prélèvement (pompe)',
  crepine: "crépine de l'ouvrage",
  nappe: 'haut de la nappe (profondeur inconnue)',
}

/** Block classes: none, at or above the threshold, at or above ten times it, at or above it but extrapolated. */
export const HORS = 0
export const SEUIL = 1
export const DIX_FOIS = 2
export const EXTRAPOLE = 3

/** Vertical margin (m) around the sampled depths within which a block is said interpolated. */
export const MARGE = 2

/** Above this many data, inverse distance (the kriging system would be too long to solve). */
const MAX_KRIGEAGE = 250

export interface PointEau3D {
  /** Well key. */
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

export interface TranchePanache {
  /** Depth below ground (m). */
  de: number
  a: number
  /** Aquifer estimated in the slice (m³). */
  estime: number
  /** At or above the threshold (m³), interpolated; of which at or above ten times it. */
  volume: number
  volume10: number
  /** At or above the threshold beyond the sampled depths (m³). */
  extrapole: number
  /** Results sampled in the slice. */
  prelevements: number
}

export interface Panache3D {
  /** By block: HORS, SEUIL, DIX_FOIS or EXTRAPOLE. */
  valeurs: Uint8Array
  blocs: number
  /** Aquifer at or above the threshold (m³), interpolated, and beyond the sampled depths. */
  volume: number
  volumeExtrapole: number
  seuil: number | null
  points: PointEau3D[]
  /** Wells sampled whose depth cannot be told (no name depth, sheet, screen or water level). */
  ignores: string[]
  methode: 'krigeage' | 'idw'
  variogramme: Variogramme | null
  anisotropie: number
  profil: TranchePanache[]
  /** Shallowest and deepest sampled depths below ground (m). */
  prelevements: { de: number; a: number } | null
  /** Depth reached by the estimate below ground (m). */
  fond: number | null
}

const JOURS = 86_400_000
const ecartJours = (a: string, b: string) => Math.abs(Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / JOURS
const log = (valeur: number, inferieur: boolean) => Math.log10(Math.max(1e-9, inferieur ? valeur / 2 : valeur))

/** "MW1 (15-18 m)", "Pz3 12 à 18 m", "TPz2 (15)" → the well's name and the depths. */
export function profondeurDuNom(nom: string): { base: string; haut: number; bas: number } | null {
  const NB = String.raw`(\d+(?:[.,]\d+)?)`
  const m =
    new RegExp(String.raw`^(.*?)\s*\(\s*${NB}\s*(?:m\s*)?(?:[-–/à]|a)?\s*${NB}?\s*m?\s*\)`, 'i').exec(nom) ??
    new RegExp(String.raw`^(.*?\S)[\s_-]+${NB}\s*(?:m\s*)?[-–à]\s*${NB}\s*m\b`, 'i').exec(nom)
  if (!m || !m[1].trim()) return null
  const haut = Number(m[2].replace(',', '.'))
  const bas = m[3] ? Number(m[3].replace(',', '.')) : haut
  return bas >= haut && bas <= 300 ? { base: m[1].trim(), haut, bas } : null
}

/** The results of a compound at a campaign, each at its sampling depth. */
export function pointsEau3D(m: Modele, base: Base, profondeurs: ProfondeurEau[], compose: string, campagne: string): { points: PointEau3D[]; ignores: string[] } {
  const c = base.campagnes.find((x) => x.id === campagne)
  const points: PointEau3D[] = []
  const ignores: string[] = []
  if (!c) return { points, ignores }
  const fichiers = new Set(c.fichiers.flatMap((f) => f.split(' + ')))
  const deLaCampagne = (p: ProfondeurEau) => fichiers.has(p.fichier) || (p.date && c.date ? ecartJours(p.date, c.date) <= 20 : false)
  const charges = new Map(base.niveaux.filter((n) => n.campagne === campagne && n.charge !== null).map((n) => [n.ouvrage, n.charge!]))
  const parCle = new Map(m.points.filter((p) => p.place).map((p) => [p.cle, p]))
  const noms = new Map(base.ouvrages.map((o) => [o.cle, o.nom]))
  for (const r of base.resultats) {
    if (r.compose !== compose || r.campagne !== campagne || r.exclu) continue
    let p = parCle.get(r.ouvrage)
    let haut: number | null = null
    let bas: number | null = null
    let origine: OrigineProfondeur = 'nappe'
    let nom = p?.nom ?? noms.get(r.ouvrage) ?? r.ouvrage
    // Another level of a well: its own name carries the depth.
    const duNom = profondeurDuNom(noms.get(r.ouvrage) ?? '')
    if (!p && duNom && parCle.get(cleOuvrage(duNom.base))) {
      p = parCle.get(cleOuvrage(duNom.base))!
      nom = noms.get(r.ouvrage) ?? nom
      ;[haut, bas, origine] = [p.zSol - duNom.haut, p.zSol - duNom.bas, 'nom']
    }
    if (!p) continue
    if (haut === null) {
      const sol = p.zSol
      const nappe = charges.get(p.cle) ?? null
      const parNom = profondeurs.find((d) => d.origine === 'nom' && d.ouvrage === p.cle && deLaCampagne(d))
      const pompe = profondeurs.find((d) => d.origine === 'pompe' && d.ouvrage === p.cle && d.date && c.date && ecartJours(d.date, c.date) <= 20)
      if (parNom) {
        ;[haut, bas, origine] = [sol - parNom.haut, sol - parNom.bas, 'nom']
      } else if (pompe) {
        const repere = pompe.repere ?? p.ouvrage?.repere ?? sol
        ;[haut, bas, origine] = [repere - pompe.haut + 0.5, repere - pompe.haut - 0.5, 'pompe']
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
    }
    if (haut === null || bas === null) {
      ignores.push(nom)
      continue
    }
    points.push({ cle: p.cle, nom, x: p.x, y: p.y, zHaut: haut, zBas: bas, profHaut: p.zSol - haut, profBas: p.zSol - bas, valeur: r.valeur, inferieur: r.inferieur, v: log(r.valeur, r.inferieur), origine })
  }
  points.sort((a, b) => a.nom.localeCompare(b.nom, 'fr', { numeric: true }) || a.profHaut - b.profHaut)
  return { points, ignores }
}

type P3 = { x: number; y: number; z: number; v: number }

/** An estimator by vertical column: the horizontal distances to the data computed once per column. */
type Colonne = (x: number, y: number) => (z: number) => number

/**
 * Ordinary kriging in its dual form: the weights of the data solved once,
 * then each estimate a single sum over the data (Σ λi vi = kᵀ K⁻¹ [v; 0],
 * K symmetric).
 */
function krigeageDual(donnees: P3[], v: Variogramme, anisotropie: number): Colonne | null {
  const n = donnees.length
  const distance = (a: P3, b: P3) => Math.hypot(a.x - b.x, a.y - b.y, anisotropie * (a.z - b.z))
  const K = Array.from({ length: n + 1 }, (_, i) => Array.from({ length: n + 1 }, (_, j) => (i === n || j === n ? (i === n && j === n ? 0 : 1) : gamma(v, distance(donnees[i], donnees[j])))))
  const Ki = inverser(K)
  if (!Ki) return null
  const b = [...donnees.map((d) => d.v), 0]
  const w = Float64Array.from(Ki.map((ligne) => ligne.reduce((a, x, j) => a + x * b[j], 0)))
  if (w.some((x) => !Number.isFinite(x))) return null
  const zs = Float64Array.from(donnees, (d) => d.z)
  const h2 = new Float64Array(n)
  const { pepite, palier, portee } = v
  const c = palier - pepite
  const spherique = v.modele === 'spherique'
  return (x, y) => {
    for (let i = 0; i < n; i++) h2[i] = (donnees[i].x - x) ** 2 + (donnees[i].y - y) ** 2
    return (z) => {
      let est = w[n]
      for (let i = 0; i < n; i++) {
        const dz = anisotropie * (zs[i] - z)
        const h = Math.sqrt(h2[i] + dz * dz)
        if (h < 1e-6) return donnees[i].v
        // gamma(), inlined: millions of calls.
        const r = h / portee
        est += w[i] * (spherique ? (r >= 1 ? palier : pepite + c * (1.5 * r - 0.5 * r * r * r)) : pepite + c * (1 - Math.exp(-3 * r)))
      }
      return est
    }
  }
}

/** Inverse distance (power 2) in the same anisotropic metric. */
function idwColonne(donnees: P3[], anisotropie: number): Colonne {
  const n = donnees.length
  const h2 = new Float64Array(n)
  return (x, y) => {
    for (let i = 0; i < n; i++) h2[i] = (donnees[i].x - x) ** 2 + (donnees[i].y - y) ** 2
    return (z) => {
      let sw = 0
      let sv = 0
      for (let i = 0; i < n; i++) {
        const dz = anisotropie * (donnees[i].z - z)
        const d2 = h2[i] + dz * dz
        if (d2 < 1e-12) return donnees[i].v
        sw += 1 / d2
        sv += donnees[i].v / d2
      }
      return sv / sw
    }
  }
}

/**
 * The plume in the blocks of the saturated zone. `seuil`: the comparison
 * value (else the lowest quantified result: the extent of what was found);
 * `nappe`: the water table of the campaign on the ground grid, else the
 * highest sampled depth around bounds the saturated zone.
 */
export function panache3d(m: Modele, pts: PointEau3D[], seuil: number | null, nappe: Grille | null, anisotropie = 10, ignores: string[] = []): Panache3D {
  const g = m.blocs
  const valeurs = new Uint8Array(g.nx * g.ny * g.nz)
  const quantifies = pts.filter((p) => !p.inferieur)
  const s = seuil && seuil > 0 ? seuil : quantifies.length ? Math.min(...quantifies.map((p) => p.valeur)) : null
  const prelevements = pts.length ? { de: Math.min(...pts.map((p) => p.profHaut)), a: Math.max(...pts.map((p) => p.profBas)) } : null
  const vide: Panache3D = { valeurs, blocs: 0, volume: 0, volumeExtrapole: 0, seuil: s, points: pts, ignores, methode: 'idw', variogramme: null, anisotropie, profil: [], prelevements, fond: null }
  if (!pts.length || !s) return vide

  // One datum per well and depth (the mean of duplicates): a singular system otherwise.
  const parPosition = new Map<string, { x: number; y: number; z: number; v: number[] }>()
  for (const p of pts) {
    const z = (p.zHaut + p.zBas) / 2
    const k = `${p.cle}|${z.toFixed(2)}`
    if (!parPosition.has(k)) parPosition.set(k, { x: p.x, y: p.y, z, v: [] })
    parPosition.get(k)!.v.push(p.v)
  }
  const donnees: P3[] = [...parPosition.values()].map((d) => ({ x: d.x, y: d.y, z: d.z, v: d.v.reduce((a, b) => a + b, 0) / d.v.length }))
  const distance = (a: P3, b: P3) => Math.hypot(a.x - b.x, a.y - b.y, anisotropie * (a.z - b.z))

  let colonne = idwColonne(donnees, anisotropie)
  let methode: Panache3D['methode'] = 'idw'
  let variogramme: Variogramme | null = null
  if (donnees.length >= 3 && donnees.length <= MAX_KRIGEAGE) {
    variogramme = ajusterVariogramme(donnees, distance)
    const duale = krigeageDual(donnees, variogramme, anisotropie)
    if (duale) {
      colonne = duale
      methode = 'krigeage'
    }
  }

  // Wells sampled, with the range of their sampled elevations.
  const puits = [...pts.reduce((acc, p) => {
    const w = acc.get(p.cle) ?? { x: p.x, y: p.y, haut: -Infinity, bas: Infinity }
    w.haut = Math.max(w.haut, p.zHaut)
    w.bas = Math.min(w.bas, p.zBas)
    return acc.set(p.cle, w)
  }, new Map<string, { x: number; y: number; haut: number; bas: number }>()).values()]
  const portee = Math.max(20, m.portee, 0.75 * (espacementMedian(puits) || 0))
  const ls = Math.log10(s)
  const ls10 = ls + 1
  const vol = g.dx * g.dy * g.dz
  const pas = Math.max(1, Math.ceil(g.dz))
  const tranches = new Map<number, TranchePanache>()
  const tranche = (prof: number) => {
    const k = Math.max(0, Math.floor(prof / pas))
    let t = tranches.get(k)
    if (!t) tranches.set(k, (t = { de: k * pas, a: (k + 1) * pas, estime: 0, volume: 0, volume10: 0, extrapole: 0, prelevements: 0 }))
    return t
  }
  for (const p of pts) tranche((p.profHaut + p.profBas) / 2).prelevements++

  let n = 0
  let nExtrapole = 0
  let fond: number | null = null
  for (let j = 0; j < g.ny; j++) {
    const y = g.y0 + (j + 0.5) * g.dy
    for (let i = 0; i < g.nx; i++) {
      const x = g.x0 + (i + 0.5) * g.dx
      const proches = puits.filter((w) => Math.hypot(w.x - x, w.y - y) <= portee)
      if (!proches.length) continue
      const sol = valeurEn(m.sol, x, y)
      const base = valeurEn(m.base, x, y)
      const toit = nappe ? valeurEn(nappe, x, y) : Number.NaN
      // The whole saturated zone: from the water table (else the highest sampled depth around) to the base of the model.
      const haut = Math.min(Number.isFinite(toit) ? toit : Math.max(...proches.map((w) => w.haut)), Number.isFinite(sol) ? sol : Infinity)
      const bas = Number.isFinite(base) ? base : g.z0
      // Interpolated between the shallowest and deepest sampled depths around.
      const hautPreleve = Math.max(...proches.map((w) => w.haut)) + MARGE
      const basPreleve = Math.min(...proches.map((w) => w.bas)) - MARGE
      const surface = Number.isFinite(sol) ? sol : haut
      const estimer = colonne(x, y)
      for (let k = 0; k < g.nz; k++) {
        const z = g.z0 + (k + 0.5) * g.dz
        if (z > haut || z < bas) continue
        const t = tranche(surface - z)
        t.estime += vol
        fond = Math.max(fond ?? 0, surface - z + g.dz / 2)
        const v = estimer(z)
        if (v < ls) continue
        const extrapole = z > hautPreleve || z < basPreleve
        valeurs[indexBloc(g, i, j, k)] = extrapole ? EXTRAPOLE : v >= ls10 ? DIX_FOIS : SEUIL
        if (extrapole) {
          nExtrapole++
          t.extrapole += vol
        } else {
          n++
          t.volume += vol
          if (v >= ls10) t.volume10 += vol
        }
      }
    }
  }
  const profil = [...tranches.values()].sort((a, b) => a.de - b.de)
  return { valeurs, blocs: n + nExtrapole, volume: n * vol, volumeExtrapole: nExtrapole * vol, seuil: s, points: pts, ignores, methode, variogramme, anisotropie, profil, prelevements, fond }
}

/** Both steps, for the worker: the points of a compound at a campaign, then their plume. */
export function calculerPanache3D(m: Modele, base: Base, profondeurs: ProfondeurEau[], compose: string, campagne: string, seuil: number | null, nappe: Grille | null, anisotropie = 10): Panache3D {
  const { points, ignores } = pointsEau3D(m, base, profondeurs, compose, campagne)
  return panache3d(m, points, seuil, nappe, anisotropie, ignores)
}
