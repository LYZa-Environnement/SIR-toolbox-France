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
 * within the site, within the horizontal reach of a sampled well, in the
 * saturated zone (below the water table, above the base of the model) and
 * within a few metres of the sampled depths: a sample speaks for its
 * surroundings, not for the whole aquifer.
 *
 * Pure.
 */

import type { Base } from '../suivi/modele.ts'
import type { ProfondeurEau } from './assemblage.ts'
import { ajusterVariogramme, gamma, inverser, type Variogramme } from './krigeage.ts'
import { espacementMedian, valeurEn, type Grille } from './interpolation.ts'
import { indexBloc, predicatEmprise, type Modele } from './modele.ts'

export type OrigineProfondeur = 'nom' | 'pompe' | 'crepine' | 'nappe'

export const LIBELLES_ORIGINE_PROFONDEUR: Record<OrigineProfondeur, string> = {
  nom: "nom de l'échantillon",
  pompe: 'fiche de prélèvement (pompe)',
  crepine: "crépine de l'ouvrage",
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

const JOURS = 86_400_000
const ecartJours = (a: string, b: string) => Math.abs(Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / JOURS
const log = (valeur: number, inferieur: boolean) => Math.log10(Math.max(1e-9, inferieur ? valeur / 2 : valeur))

/** The results of a compound at a campaign, each at its sampling depth. */
export function pointsEau3D(m: Modele, base: Base, profondeurs: ProfondeurEau[], compose: string, campagne: string): { points: PointEau3D[]; ignores: string[] } {
  const c = base.campagnes.find((x) => x.id === campagne)
  const points: PointEau3D[] = []
  const ignores: string[] = []
  if (!c) return { points, ignores }
  const fichiers = new Set(c.fichiers)
  const deLaCampagne = (p: ProfondeurEau) => fichiers.has(p.fichier) || (p.date && c.date ? ecartJours(p.date, c.date) <= 20 : false)
  const charges = new Map(base.niveaux.filter((n) => n.campagne === campagne && n.charge !== null).map((n) => [n.ouvrage, n.charge!]))
  for (const r of base.resultats) {
    if (r.compose !== compose || r.campagne !== campagne || r.exclu) continue
    const p = m.points.find((x) => x.cle === r.ouvrage)
    if (!p?.place) continue
    const sol = p.zSol
    const nappe = charges.get(p.cle) ?? null
    let haut: number | null = null
    let bas: number | null = null
    let origine: OrigineProfondeur = 'nappe'
    const parNom = profondeurs.find((d) => d.origine === 'nom' && !d.valeurs && d.ouvrage === p.cle && deLaCampagne(d))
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
    if (haut === null || bas === null) {
      ignores.push(p.nom)
      continue
    }
    points.push({ cle: p.cle, nom: p.nom, x: p.x, y: p.y, zHaut: haut, zBas: bas, profHaut: sol - haut, profBas: sol - bas, valeur: r.valeur, inferieur: r.inferieur, v: log(r.valeur, r.inferieur), origine })
  }
  // The other levels of the wells sampled at several depths.
  for (const d of profondeurs) {
    if (!d.valeurs || !deLaCampagne(d)) continue
    const val = d.valeurs[compose]
    const p = m.points.find((x) => x.cle === d.ouvrage)
    if (!val || !p?.place) continue
    points.push({ cle: p.cle, nom: d.nom ?? p.nom, x: p.x, y: p.y, zHaut: p.zSol - d.haut, zBas: p.zSol - d.bas, profHaut: d.haut, profBas: d.bas, valeur: val.valeur, inferieur: val.inferieur, v: log(val.valeur, val.inferieur), origine: 'nom' })
  }
  return { points, ignores }
}

export interface Panache3D {
  /** By block: 0 below the threshold or not estimated, 1 at or above it, 2 at or above ten times it. */
  valeurs: Uint8Array
  blocs: number
  /** Volume of aquifer at or above the threshold (m³). */
  volume: number
  seuil: number | null
  points: PointEau3D[]
  /** Wells sampled whose depth cannot be told (no name depth, sheet, screen or water level). */
  ignores: string[]
  methode: 'krigeage' | 'idw'
  variogramme: Variogramme | null
  anisotropie: number
}

/**
 * The plume in the aquifer's blocks. `seuil`: the comparison value (else the
 * lowest quantified result: the extent of what was found); `nappe`: the water
 * table of the campaign on the ground grid, else the sampled depths bound
 * the saturated zone.
 */
export function panache3d(m: Modele, pts: PointEau3D[], seuil: number | null, nappe: Grille | null, anisotropie = 10, ignores: string[] = []): Panache3D {
  const g = m.blocs
  const valeurs = new Uint8Array(g.nx * g.ny * g.nz)
  const quantifies = pts.filter((p) => !p.inferieur)
  const s = seuil && seuil > 0 ? seuil : quantifies.length ? Math.min(...quantifies.map((p) => p.valeur)) : null
  const vide: Panache3D = { valeurs, blocs: 0, volume: 0, seuil: s, points: pts, ignores, methode: 'idw', variogramme: null, anisotropie }
  if (!pts.length || !s || !quantifies.some((p) => p.valeur >= s)) return vide

  // One datum per well and depth (the mean of duplicates): a singular system otherwise.
  const parPosition = new Map<string, { x: number; y: number; z: number; v: number[] }>()
  for (const p of pts) {
    const z = (p.zHaut + p.zBas) / 2
    const k = `${p.cle}|${z.toFixed(2)}`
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
  // Vertical reach around the sampled depths.
  const marge = 3
  const dedans = predicatEmprise(m)
  const ls = Math.log10(s)
  const ls10 = ls + 1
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
      const haut = Math.min(Number.isFinite(toit) ? toit : Math.max(...proches.map((p) => p.zHaut)), Number.isFinite(sol) ? sol : Infinity, Math.max(...proches.map((p) => p.zHaut)) + marge)
      const bas = Math.max(Number.isFinite(fond) ? fond : -Infinity, Math.min(...proches.map((p) => p.zBas)) - marge)
      for (let k = 0; k < g.nz; k++) {
        const z = g.z0 + (k + 0.5) * g.dz
        if (z > haut || z < bas) continue
        const v = estimer(x, y, z)
        if (v >= ls) {
          valeurs[indexBloc(g, i, j, k)] = v >= ls10 ? 2 : 1
          n++
        }
      }
    }
  }
  return { valeurs, blocs: n, volume: n * g.dx * g.dy * g.dz, seuil: s, points: pts, ignores, methode, variogramme, anisotropie }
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
export function calculerPanache3D(m: Modele, base: Base, profondeurs: ProfondeurEau[], compose: string, campagne: string, seuil: number | null, nappe: Grille | null, anisotropie = 10): Panache3D {
  const { points, ignores } = pointsEau3D(m, base, profondeurs, compose, campagne)
  return panache3d(m, points, seuil, nappe, anisotropie, ignores)
}
