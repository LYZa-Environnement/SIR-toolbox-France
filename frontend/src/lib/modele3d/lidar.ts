/**
 * IGN's LiDAR HD elevation models, through the Géoplateforme WMS-R in raw
 * values: GetMap in `image/x-bil;bits=32` gives one 32-bit little-endian
 * float per pixel, rows from north to south, −9999 where there is no data
 * (layers `IGNF_LIDAR-HD_{MNT,MNS,MNH}_ELEVATION.ELEVATIONGRIDCOVERAGE.LAMB93`,
 * EPSG:2154; served from 1:1 786, i.e. 50 cm per pixel, up).
 *
 * - MNT (digital terrain model, ground without buildings nor vegetation):
 *   the ground of the model, preferred to the RGE ALTI® when it covers the
 *   extent (ign.ts);
 * - MNH (height model, MNS − MNT: height above the ground of whatever stands
 *   on it): the height of each building, read inside its footprint.
 *
 * Pure except `chargerLidar`.
 */

import { requete } from '../reseau.ts'
import { dansAnneaux, nouvelleGrille, type Grille } from './interpolation.ts'

const WMS = 'https://data.geopf.fr/wms-r'

export type CoucheLidar = 'MNT' | 'MNS' | 'MNH'

export const SOURCES_LIDAR: Record<CoucheLidar, string> = {
  MNT: 'IGN, LiDAR HD, modèle numérique de terrain',
  MNS: 'IGN, LiDAR HD, modèle numérique de surface',
  MNH: 'IGN, LiDAR HD, modèle numérique de hauteur',
}

/** A raster over a Lambert 93 box, pixel (i, j) centred at (xmin + (i + ½)·dx, ymax − (j + ½)·dy): row 0 is the north. */
export interface RasterLidar {
  xmin: number
  ymin: number
  xmax: number
  ymax: number
  nx: number
  ny: number
  /** NaN where the LiDAR gives nothing. */
  valeurs: Float32Array
  /** Share of the pixels with a value (0–1). */
  couverture: number
}

export function urlLidar(couche: CoucheLidar, xmin: number, ymin: number, xmax: number, ymax: number, nx: number, ny: number): string {
  return (
    `${WMS}?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&LAYERS=IGNF_LIDAR-HD_${couche}_ELEVATION.ELEVATIONGRIDCOVERAGE.LAMB93&STYLES=normal` +
    `&CRS=EPSG:2154&BBOX=${xmin.toFixed(2)},${ymin.toFixed(2)},${xmax.toFixed(2)},${ymax.toFixed(2)}&WIDTH=${nx}&HEIGHT=${ny}&FORMAT=image/x-bil;bits=32`
  )
}

/** Values of a BIL 32-bit float image (little-endian), no-data (−9999 and the like) as NaN. */
export function lireBil(buf: ArrayBuffer, n: number): Float32Array {
  const v = new DataView(buf)
  const out = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    const x = v.getFloat32(i * 4, true)
    out[i] = x > -9000 && x < 9000 ? x : Number.NaN
  }
  return out
}

/** The raster dimensions for a box: pixels of `pas` metres at least 50 cm, at most `maxPx` on a side. */
export function dimensions(xmin: number, ymin: number, xmax: number, ymax: number, pas: number, maxPx = 1024): { nx: number; ny: number } {
  const p = Math.max(0.5, pas, Math.max(xmax - xmin, ymax - ymin) / maxPx)
  return { nx: Math.max(2, Math.round((xmax - xmin) / p)), ny: Math.max(2, Math.round((ymax - ymin) / p)) }
}

/** A LiDAR HD layer over a Lambert 93 box. */
export async function chargerLidar(couche: CoucheLidar, xmin: number, ymin: number, xmax: number, ymax: number, pas: number, maxPx = 1024): Promise<RasterLidar> {
  const { nx, ny } = dimensions(xmin, ymin, xmax, ymax, pas, maxPx)
  const r = await requete(urlLidar(couche, xmin, ymin, xmax, ymax, nx, ny), {}, 30000)
  if (!r.ok) throw new Error(`LiDAR HD : erreur ${r.status}`)
  if (!/bil/i.test(r.headers.get('content-type') ?? '')) throw new Error('LiDAR HD : réponse inattendue du service')
  const buf = await r.arrayBuffer()
  if (buf.byteLength < nx * ny * 4) throw new Error('LiDAR HD : image incomplète')
  return raster(xmin, ymin, xmax, ymax, nx, ny, lireBil(buf, nx * ny))
}

export function raster(xmin: number, ymin: number, xmax: number, ymax: number, nx: number, ny: number, valeurs: Float32Array): RasterLidar {
  let n = 0
  for (const v of valeurs) if (Number.isFinite(v)) n++
  return { xmin, ymin, xmax, ymax, nx, ny, valeurs, couverture: valeurs.length ? n / valeurs.length : 0 }
}

/** The pixel's value at a Lambert 93 point (NaN outside or without data). */
export function valeurRaster(r: RasterLidar, x: number, y: number): number {
  const i = Math.floor(((x - r.xmin) / (r.xmax - r.xmin)) * r.nx)
  const j = Math.floor(((r.ymax - y) / (r.ymax - r.ymin)) * r.ny)
  return i < 0 || j < 0 || i >= r.nx || j >= r.ny ? Number.NaN : r.valeurs[j * r.nx + i]
}

/**
 * The raster as an elevation grid of the model (nodes at the pixels'
 * centres, rows from the south), holes filled with the mean of the values
 * around them (widening until found); null under `couvertureMin` of the
 * pixels with a value.
 */
export function grilleDeRaster(r: RasterLidar, couvertureMin = 0.9): Grille | null {
  if (r.couverture < couvertureMin) return null
  const dx = (r.xmax - r.xmin) / r.nx
  const dy = (r.ymax - r.ymin) / r.ny
  const g = nouvelleGrille(r.xmin + dx / 2, r.ymin + dy / 2, r.xmax - dx / 2, r.ymax - dy / 2, r.nx, r.ny)
  const brut = (i: number, j: number) => r.valeurs[(r.ny - 1 - j) * r.nx + i]
  for (let j = 0; j < r.ny; j++)
    for (let i = 0; i < r.nx; i++) {
      let v = brut(i, j)
      for (let k = 1; !Number.isFinite(v) && k < Math.max(r.nx, r.ny); k++) {
        let s = 0
        let n = 0
        for (let jj = Math.max(0, j - k); jj <= Math.min(r.ny - 1, j + k); jj++)
          for (let ii = Math.max(0, i - k); ii <= Math.min(r.nx - 1, i + k); ii++) {
            const w = brut(ii, jj)
            if (Number.isFinite(w)) [s, n] = [s + w, n + 1]
          }
        if (n) v = s / n
      }
      g.valeurs[j * g.nx + i] = v
    }
  return g
}

/** Height of a building read in the MNH: the pixels whose centre lies in its footprint. */
export interface HauteurLidar {
  /** 90th percentile of the heights (m): the top of the roof, a chimney or an antenna left out. */
  hauteur: number
  /** Median height (m). */
  mediane: number
  /** Pixels read. */
  pixels: number
}

/** Pixels needed to read a height (a few square metres at 50 cm). */
const PIXELS_MIN = 6

/**
 * The height of a footprint (Lambert 93 ring) in the MNH, or null with too
 * few pixels inside it (a small shed at the raster's resolution) or no data.
 */
export function hauteurDansEmprise(r: RasterLidar, anneau: [number, number][]): HauteurLidar | null {
  let x0 = Infinity
  let x1 = -Infinity
  let y0 = Infinity
  let y1 = -Infinity
  for (const [x, y] of anneau) {
    x0 = Math.min(x0, x)
    x1 = Math.max(x1, x)
    y0 = Math.min(y0, y)
    y1 = Math.max(y1, y)
  }
  const dx = (r.xmax - r.xmin) / r.nx
  const dy = (r.ymax - r.ymin) / r.ny
  const i0 = Math.max(0, Math.floor((x0 - r.xmin) / dx))
  const i1 = Math.min(r.nx - 1, Math.floor((x1 - r.xmin) / dx))
  const j0 = Math.max(0, Math.floor((r.ymax - y1) / dy))
  const j1 = Math.min(r.ny - 1, Math.floor((r.ymax - y0) / dy))
  const vs: number[] = []
  for (let j = j0; j <= j1; j++)
    for (let i = i0; i <= i1; i++) {
      const v = r.valeurs[j * r.nx + i]
      if (!Number.isFinite(v)) continue
      if (dansAnneaux([anneau], r.xmin + (i + 0.5) * dx, r.ymax - (j + 0.5) * dy)) vs.push(v)
    }
  if (vs.length < PIXELS_MIN) return null
  vs.sort((a, b) => a - b)
  const quantile = (q: number) => {
    const t = q * (vs.length - 1)
    const k = Math.floor(t)
    return k + 1 < vs.length ? vs[k] + (t - k) * (vs[k + 1] - vs[k]) : vs[k]
  }
  return { hauteur: Math.max(0, quantile(0.9)), mediane: Math.max(0, quantile(0.5)), pixels: vs.length }
}
