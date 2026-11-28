/**
 * The concentrations in the groundwater interpolated over a parcel of the
 * site, as a map: the field of a compound at a campaign — the same
 * interpolation as the plume on the water table of the 3D view (kriging of
 * the log10 of the concentrations, half the LQ when not quantified; stretched
 * along the flow and kept within the aquifer when the page asks so), read on
 * a grid of the parcel's own (about 160 cells on its longer side) rather
 * than on the model's coarser ground grid.
 *
 * Within the parcel, a node is estimated only between the wells and within
 * the reach beyond them (`zoneInterpolee`, as the 3D view): further, the map
 * says « not estimated » rather than extending a trend nobody measured.
 * Areas: of the parcel, estimated, at or above the comparison value; the
 * isoconcentration lines at half the value, the value and ten times it (or
 * the decades of the data without a value). Pure.
 */

import type { Base } from '../suivi/modele.ts'
import { dansAnneaux, nouvelleGrille, zoneInterpolee, type Grille } from './interpolation.ts'
import { interpoler } from './krigeage.ts'
import { donneesPanache, interpolerPanache, isolignes, type Modele, type OptionsPanache, type ValeurPoint } from './modele.ts'

/** State of a node of the map. */
export const HORS_PARCELLE = 0
export const ESTIME = 1
export const NON_ESTIME = 2

export interface Isoconcentration {
  /** Concentration of the line, in the compound's unit. */
  valeur: number
  /** What the line is: half the comparison value, the value, ten times it, or a decade of the data. */
  role: 'demi' | 'reference' | 'dix' | 'decade'
  segments: [number, number, number, number][]
}

export interface CarteParcelle {
  compose: string
  /** Grid of the map, local coordinates (nodes at x0 + i·dx, y0 + j·dy). */
  grille: { x0: number; y0: number; dx: number; dy: number; nx: number; ny: number }
  /** log10 of the concentration (the value itself when `lineaire`) at the nodes; NaN where not estimated. */
  champ: Float64Array
  /** HORS_PARCELLE, ESTIME or NON_ESTIME at each node. */
  etat: Uint8Array
  lineaire: boolean
  /** Wells of the campaign with coordinates (all of them: those around the parcel shape its field). */
  valeurs: ValeurPoint[]
  reference: number | null
  /** Areas (m²): of the parcel, estimated within it, at or above the comparison value (null without one). */
  aireParcelle: number
  aireEstimee: number
  aireDepasse: number | null
  /** Highest and lowest estimated concentrations within the parcel. */
  max: number | null
  min: number | null
  isolignes: Isoconcentration[]
}

/** Extent of the rings (local coordinates), widened by a margin. */
export function emprise(anneaux: [number, number][][], marge = 0): { xmin: number; xmax: number; ymin: number; ymax: number } {
  const pts = anneaux.flat()
  return {
    xmin: Math.min(...pts.map((p) => p[0])) - marge,
    xmax: Math.max(...pts.map((p) => p[0])) + marge,
    ymin: Math.min(...pts.map((p) => p[1])) - marge,
    ymax: Math.max(...pts.map((p) => p[1])) + marge,
  }
}

export interface OptionsCarte extends OptionsPanache {
  /** Cells on the longer side of the parcel (default 160). */
  cellules?: number
}

/**
 * The map of a compound at a campaign over the parcel (`anneaux`, local
 * coordinates); null when no well with coordinates has a result then, or
 * the parcel is empty. `garder` (the aquifer's nodes) is read on the model's
 * ground grid, at the nearest node.
 */
export function carteParcelle(m: Modele, base: Base, compose: string, campagne: string, anneaux: [number, number][][], reference: number | null, lineaire = false, o: OptionsCarte = {}): CarteParcelle | null {
  if (!anneaux.length || anneaux.every((a) => a.length < 3)) return null
  const { places, pts } = donneesPanache(m, base, compose, campagne, lineaire)
  if (!places.length) return null
  const interp = lineaire ? interpoler(pts, m.methode, false) : interpolerPanache(pts, m, false, o)
  const dedans = zoneInterpolee(pts, Math.max(m.portee, 20))
  const e = emprise(anneaux)
  const cote = Math.max(e.xmax - e.xmin, e.ymax - e.ymin, 1)
  const n = Math.max(20, Math.round(o.cellules ?? 160))
  const pas = cote / n
  const nx = Math.max(2, Math.round((e.xmax - e.xmin) / pas) + 1)
  const ny = Math.max(2, Math.round((e.ymax - e.ymin) / pas) + 1)
  const g: Grille = nouvelleGrille(e.xmin, e.ymin, e.xmax, e.ymax, nx, ny)
  const champ = new Float64Array(nx * ny).fill(Number.NaN)
  const etat = new Uint8Array(nx * ny)
  const s = m.sol
  const garder = o.garder && !lineaire && o.garder.length === s.nx * s.ny ? o.garder : null
  const noeudSol = (x: number, y: number) => {
    const i = Math.min(s.nx - 1, Math.max(0, Math.round((x - s.x0) / s.dx)))
    const j = Math.min(s.ny - 1, Math.max(0, Math.round((y - s.y0) / s.dy)))
    return j * s.nx + i
  }
  // Each node stands for a cell of dx × dy (half cells on the edges are not worth the bother at this resolution).
  const cellule = g.dx * g.dy
  let aireParcelle = 0
  let aireEstimee = 0
  let aireDepasse = 0
  let max = Number.NEGATIVE_INFINITY
  let min = Number.POSITIVE_INFINITY
  const seuil = reference !== null && reference > 0 ? (lineaire ? reference : Math.log10(reference)) : null
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      const x = g.x0 + i * g.dx
      const y = g.y0 + j * g.dy
      if (!dansAnneaux(anneaux, x, y)) continue
      const q = j * nx + i
      aireParcelle += cellule
      if (!dedans(x, y) || (garder && !garder[noeudSol(x, y)])) {
        etat[q] = NON_ESTIME
        continue
      }
      const v = interp.estimer(x, y).v
      champ[q] = v
      etat[q] = ESTIME
      aireEstimee += cellule
      if (seuil !== null && v >= seuil) aireDepasse += cellule
      max = Math.max(max, v)
      min = Math.min(min, v)
    }
  if (!aireParcelle) return null
  // Lines: drawn over the estimated nodes only (NaN elsewhere is skipped by the contouring).
  g.valeurs.set(champ)
  const lignes: Isoconcentration[] = []
  if (Number.isFinite(max)) {
    const niveaux: { valeur: number; role: Isoconcentration['role'] }[] =
      reference !== null && reference > 0 && !lineaire
        ? [
            { valeur: reference / 2, role: 'demi' },
            { valeur: reference, role: 'reference' },
            { valeur: reference * 10, role: 'dix' },
          ]
        : lineaire
          ? []
          : decades(min, max).map((valeur) => ({ valeur, role: 'decade' as const }))
    const traces = isolignes(
      g,
      niveaux.map((x) => Math.log10(x.valeur)),
    )
    for (const t of traces) {
      const k = niveaux.find((x) => Math.abs(Math.log10(x.valeur) - t.niveau) < 1e-9)
      if (k) lignes.push({ ...k, segments: t.segments })
    }
  }
  const vers = (v: number) => (lineaire ? v : 10 ** v)
  return {
    compose,
    grille: { x0: g.x0, y0: g.y0, dx: g.dx, dy: g.dy, nx, ny },
    champ,
    etat,
    lineaire,
    valeurs: places,
    reference,
    aireParcelle,
    aireEstimee,
    aireDepasse: seuil !== null ? aireDepasse : null,
    max: Number.isFinite(max) ? vers(max) : null,
    min: Number.isFinite(min) ? vers(min) : null,
    isolignes: lignes,
  }
}

/** Powers of ten strictly within a log10 range (min, max). */
function decades(min: number, max: number): number[] {
  const out: number[] = []
  for (let k = Math.ceil(min); k <= Math.floor(max); k++) if (k > min && k < max) out.push(10 ** k)
  return out
}

/** One compound of the maps: its key, its comparison value, read on the values (field readings) or their logarithm. */
export interface ComposeCarte {
  cle: string
  reference: number | null
  lineaire: boolean
}

/** The maps of several compounds at a campaign over the parcel (in the worker). */
export function cartesParcelle(m: Modele, base: Base, composes: ComposeCarte[], campagne: string, anneaux: [number, number][][], o: OptionsCarte = {}): CarteParcelle[] {
  return composes.flatMap((c) => {
    const k = carteParcelle(m, base, c.cle, campagne, anneaux, c.reference, c.lineaire, c.lineaire ? { cellules: o.cellules } : o)
    return k ? [k] : []
  })
}

/**
 * Compounds worth a map at a campaign: the one shown first, then those
 * whose result exceeds their comparison value at a well, the highest ratio
 * first; `n` at most.
 */
export function composesADessiner(
  base: Base,
  campagne: string,
  reference: (cle: string) => number | null,
  premier: string | null,
  n = 4,
): string[] {
  const ratios = new Map<string, number>()
  for (const r of base.resultats) {
    if (r.campagne !== campagne || r.exclu || r.inferieur) continue
    const c = base.composes.find((x) => x.cle === r.compose)
    if (!c || c.terrain) continue
    const ref = reference(r.compose)
    if (!ref || r.valeur < ref) continue
    ratios.set(r.compose, Math.max(ratios.get(r.compose) ?? 0, r.valeur / ref))
  }
  const liste = [...ratios].sort((a, b) => b[1] - a[1]).map(([k]) => k)
  return [...new Set([...(premier ? [premier] : []), ...liste])].slice(0, n)
}
