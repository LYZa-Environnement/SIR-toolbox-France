/**
 * Geometries of the 3D model, in model units (scene X = x east, Y = z
 * elevation, Z = −y): surfaces of a grid, formations between their top and
 * base, blocks reduced to their visible faces. Materials are two-sided:
 * the winding does not matter, the normals are computed per face.
 */

import * as THREE from 'three'
import { dansAnneaux, type Grille } from '../../lib/modele3d/interpolation.ts'
import { indexBloc, type GrilleBlocs } from '../../lib/modele3d/modele.ts'

/** A grid as a triangulated surface; cells with an invalid corner left out. */
export function grilleEnGeometrie(g: Grille, z: (i: number, j: number) => number, valide: (i: number, j: number) => boolean = () => true): THREE.BufferGeometry {
  const pos = new Float32Array(g.nx * g.ny * 3)
  for (let j = 0; j < g.ny; j++)
    for (let i = 0; i < g.nx; i++) {
      const v = z(i, j)
      pos.set([g.x0 + i * g.dx, Number.isFinite(v) ? v : 0, -(g.y0 + j * g.dy)], (j * g.nx + i) * 3)
    }
  const index: number[] = []
  for (let j = 0; j < g.ny - 1; j++)
    for (let i = 0; i < g.nx - 1; i++) {
      const a = j * g.nx + i
      const b = a + 1
      const c = a + g.nx
      const d = c + 1
      if (valide(i, j) && valide(i + 1, j) && valide(i, j + 1)) index.push(a, b, c)
      if (valide(i + 1, j) && valide(i + 1, j + 1) && valide(i, j + 1)) index.push(b, d, c)
    }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  geo.setIndex(index)
  geo.computeVertexNormals()
  return geo
}

export interface CoupeZ {
  valeur: number
  /** Keep what lies below the plane (else above). */
  dessous: boolean
}

/**
 * A formation as a closed volume over the cells kept: its top, its base
 * and walls where a kept cell meets one that is not (edge of the site, the
 * cut). A horizontal cut clamps top and base to the plane, which then
 * shows as the formation's section.
 */
export function geometrieFormation(
  sol: Grille,
  toit: Float64Array,
  mur: Float64Array,
  garde: (i: number, j: number) => boolean,
  coupeZ: CoupeZ | null,
): THREE.BufferGeometry | null {
  const nxC = sol.nx - 1
  const nyC = sol.ny - 1
  const t = new Float64Array(toit.length)
  const b = new Float64Array(mur.length)
  for (let q = 0; q < toit.length; q++) {
    let h = toit[q]
    let l = mur[q]
    if (coupeZ) {
      if (coupeZ.dessous) [h, l] = [Math.min(h, coupeZ.valeur), Math.min(l, coupeZ.valeur)]
      else [h, l] = [Math.max(h, coupeZ.valeur), Math.max(l, coupeZ.valeur)]
    }
    t[q] = h
    b[q] = l
  }
  const noeud = (i: number, j: number) => j * sol.nx + i
  const epais = (i: number, j: number) => [noeud(i, j), noeud(i + 1, j), noeud(i, j + 1), noeud(i + 1, j + 1)].some((q) => t[q] - b[q] > 1e-3)
  const inclus = new Uint8Array(nxC * nyC)
  for (let j = 0; j < nyC; j++) for (let i = 0; i < nxC; i++) inclus[j * nxC + i] = garde(i, j) && epais(i, j) ? 1 : 0
  const dedans = (i: number, j: number) => i >= 0 && j >= 0 && i < nxC && j < nyC && inclus[j * nxC + i] === 1
  const pos: number[] = []
  const X = (i: number) => sol.x0 + i * sol.dx
  const Z = (j: number) => -(sol.y0 + j * sol.dy)
  const tri = (a: number[], c: number[], d: number[]) => pos.push(...a, ...c, ...d)
  const sommet = (i: number, j: number, v: Float64Array) => [X(i), v[noeud(i, j)], Z(j)]
  for (let j = 0; j < nyC; j++)
    for (let i = 0; i < nxC; i++) {
      if (!dedans(i, j)) continue
      for (const v of [t, b]) {
        tri(sommet(i, j, v), sommet(i + 1, j, v), sommet(i + 1, j + 1, v))
        tri(sommet(i, j, v), sommet(i + 1, j + 1, v), sommet(i, j + 1, v))
      }
      // Walls on the edges facing a cell left out.
      const aretes: [number, number, number, number, number, number][] = [
        [i, j, i + 1, j, i, j - 1],
        [i + 1, j, i + 1, j + 1, i + 1, j],
        [i + 1, j + 1, i, j + 1, i, j + 1],
        [i, j + 1, i, j, i - 1, j],
      ]
      for (const [i1, j1, i2, j2, vi, vj] of aretes) {
        if (dedans(vi, vj)) continue
        const h1 = sommet(i1, j1, t)
        const h2 = sommet(i2, j2, t)
        const l1 = sommet(i1, j1, b)
        const l2 = sommet(i2, j2, b)
        tri(l1, l2, h2)
        tri(l1, h2, h1)
      }
    }
  if (!pos.length) return null
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  geo.computeVertexNormals()
  return geo
}

/** Blocks of one category reduced to their visible faces, and the block behind each triangle. */
export interface Faces {
  geometrie: THREE.BufferGeometry
  /** Index of the block of each triangle. */
  blocs: Uint32Array
}

// Face of each direction: neighbour offset (i, j, k) and the scene corners of the face, in half-sizes.
const DIRECTIONS: { d: [number, number, number]; coins: [number, number, number][] }[] = [
  { d: [1, 0, 0], coins: [[1, -1, -1], [1, 1, -1], [1, 1, 1], [1, -1, 1]] },
  { d: [-1, 0, 0], coins: [[-1, -1, -1], [-1, -1, 1], [-1, 1, 1], [-1, 1, -1]] },
  // Model north (j + 1) is scene −Z.
  { d: [0, 1, 0], coins: [[-1, -1, -1], [-1, 1, -1], [1, 1, -1], [1, -1, -1]] },
  { d: [0, -1, 0], coins: [[-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]] },
  // Up (k + 1) is scene +Y.
  { d: [0, 0, 1], coins: [[-1, 1, -1], [-1, 1, 1], [1, 1, 1], [1, 1, -1]] },
  { d: [0, 0, -1], coins: [[-1, -1, -1], [1, -1, -1], [1, -1, 1], [-1, -1, 1]] },
]

/**
 * Block geometries by category: only the faces between a shown block and
 * an empty, hidden or cut-away one — a few per cent of the faces of a full
 * block model.
 */
export function facesBlocs(g: GrilleBlocs, categorie: (idx: number) => number, montre: (cat: number) => boolean, garde: (x: number, y: number, z: number) => boolean): Map<number, Faces> {
  const N = g.nx * g.ny * g.nz
  const visible = new Uint8Array(N)
  for (let k = 0; k < g.nz; k++)
    for (let j = 0; j < g.ny; j++)
      for (let i = 0; i < g.nx; i++) {
        const idx = indexBloc(g, i, j, k)
        const c = categorie(idx)
        if (c && montre(c) && garde(g.x0 + (i + 0.5) * g.dx, g.y0 + (j + 0.5) * g.dy, g.z0 + (k + 0.5) * g.dz)) visible[idx] = 1
      }
  const parCat = new Map<number, { pos: number[]; blocs: number[] }>()
  const hx = g.dx / 2
  const hy = g.dz / 2
  const hz = g.dy / 2
  for (let k = 0; k < g.nz; k++)
    for (let j = 0; j < g.ny; j++)
      for (let i = 0; i < g.nx; i++) {
        const idx = indexBloc(g, i, j, k)
        if (!visible[idx]) continue
        const c = categorie(idx)
        const cx = g.x0 + (i + 0.5) * g.dx
        const cy = g.z0 + (k + 0.5) * g.dz
        const cz = -(g.y0 + (j + 0.5) * g.dy)
        let e = parCat.get(c)
        if (!e) parCat.set(c, (e = { pos: [], blocs: [] }))
        for (const { d, coins } of DIRECTIONS) {
          const [ni, nj, nk] = [i + d[0], j + d[1], k + d[2]]
          const dedans = ni >= 0 && nj >= 0 && nk >= 0 && ni < g.nx && nj < g.ny && nk < g.nz
          // Between two shown blocks the face is hidden, whatever their categories (no coplanar faces).
          if (dedans && visible[indexBloc(g, ni, nj, nk)]) continue
          const p = coins.map(([a, b2, c2]) => [cx + a * hx, cy + b2 * hy, cz + c2 * hz])
          e.pos.push(...p[0], ...p[1], ...p[2], ...p[0], ...p[2], ...p[3])
          e.blocs.push(idx, idx)
        }
      }
  const out = new Map<number, Faces>()
  for (const [c, e] of parCat) {
    const geometrie = new THREE.BufferGeometry()
    geometrie.setAttribute('position', new THREE.Float32BufferAttribute(e.pos, 3))
    geometrie.computeVertexNormals()
    out.set(c, { geometrie, blocs: Uint32Array.from(e.blocs) })
  }
  return out
}

/**
 * Elevation of the drawn ground at (x, y): the plane of the triangle of the
 * grid's surface (grilleEnGeometrie splits each cell along the diagonal from
 * (i + 1, j) to (i, j + 1)), clamped to the grid's edges. Unlike the
 * bilinear value, what the scene shows.
 */
export function solDessine(g: Grille, x: number, y: number): number {
  if (g.nx < 2 || g.ny < 2) return g.valeurs[0]
  const fi = Math.min(g.nx - 1, Math.max(0, (x - g.x0) / g.dx))
  const fj = Math.min(g.ny - 1, Math.max(0, (y - g.y0) / g.dy))
  const i = Math.min(g.nx - 2, Math.floor(fi))
  const j = Math.min(g.ny - 2, Math.floor(fj))
  const u = fi - i
  const w = fj - j
  const v = (ii: number, jj: number) => g.valeurs[jj * g.nx + ii]
  const a = v(i, j)
  const b = v(i + 1, j)
  const c = v(i, j + 1)
  const d = v(i + 1, j + 1)
  return u + w <= 1 ? a + u * (b - a) + w * (c - a) : d + (1 - u) * (c - d) + (1 - w) * (b - d)
}

export interface GeometrieBatiment {
  /** Scene units around the anchor: group 0 the roof, group 1 the walls. */
  geometrie: THREE.BufferGeometry
  /** Anchor: the footprint's centre, at the highest ground under it. */
  cx: number
  cy: number
  zRef: number
}

/**
 * A building standing on the ground, never cut by it: walls from the ground
 * (followed along every edge, `pas` metres apart, with the scene's vertical
 * exaggeration) up to a flat roof `hauteur` metres (not exaggerated) above
 * the highest ground under the footprint — its edge or its inside, sampled
 * and at the `noeuds` given (the ground mesh's nodes: a surface of
 * triangles peaks at one of them). `drape`: a slab `hauteur` thick laid on
 * the ground instead (a flat footprint). Null for a ring of fewer than three
 * points.
 */
export function geometrieBatiment(
  anneau: [number, number][],
  sol: (x: number, y: number) => number,
  hauteur: number,
  exag: number,
  pas: number,
  drape = false,
  noeuds: [number, number][] = [],
): GeometrieBatiment | null {
  const ring = anneau.slice()
  while (ring.length > 1 && ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1]) ring.pop()
  if (ring.length < 3) return null
  // Counter-clockwise in plan (x east, y north): the walls face out.
  let aire = 0
  for (let k = 0; k < ring.length; k++) {
    const [x1, y1] = ring[k]
    const [x2, y2] = ring[(k + 1) % ring.length]
    aire += x1 * y2 - x2 * y1
  }
  if (Math.abs(aire) < 1e-6) return null
  if (aire < 0) ring.reverse()
  const cx = ring.reduce((s, p) => s + p[0], 0) / ring.length
  const cy = ring.reduce((s, p) => s + p[1], 0) / ring.length
  // The outline every `pas` metres, so that the walls follow the ground between the corners.
  const contour: [number, number][] = []
  for (let k = 0; k < ring.length; k++) {
    const [x1, y1] = ring[k]
    const [x2, y2] = ring[(k + 1) % ring.length]
    const n = Math.max(1, Math.ceil(Math.hypot(x2 - x1, y2 - y1) / pas))
    for (let t = 0; t < n; t++) contour.push([x1 + ((x2 - x1) * t) / n, y1 + ((y2 - y1) * t) / n])
  }
  const zs = contour.map(([x, y]) => sol(x, y))
  let zRef = Math.max(...zs)
  // The inside too: a hump of the ground within the footprint.
  let x0 = Infinity
  let x1 = -Infinity
  let y0 = Infinity
  let y1 = -Infinity
  for (const [x, y] of ring) [x0, x1, y0, y1] = [Math.min(x0, x), Math.max(x1, x), Math.min(y0, y), Math.max(y1, y)]
  const pasInterieur = Math.max(pas, (x1 - x0) / 40, (y1 - y0) / 40)
  for (let y = y0 + pasInterieur / 2; y < y1; y += pasInterieur)
    for (let x = x0 + pasInterieur / 2; x < x1; x += pasInterieur) if (dansAnneaux([ring], x, y)) zRef = Math.max(zRef, sol(x, y))
  for (const [x, y] of noeuds) if (x >= x0 && x <= x1 && y >= y0 && y <= y1 && dansAnneaux([ring], x, y)) zRef = Math.max(zRef, sol(x, y))
  const marge = 0.03
  const bas = zs.map((z) => (z - zRef) * exag - marge)
  const haut = drape ? zs.map((z) => (z - zRef) * exag + hauteur) : zs.map(() => hauteur + marge)
  const X = (k: number) => contour[k][0] - cx
  const Z = (k: number) => -(contour[k][1] - cy)
  const pos: number[] = []
  const triangle = (a: number[], b: number[], c: number[], haut: boolean) => {
    // Facing up for the roof (its normal's y > 0); the walls are built facing out.
    const ny = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2])
    if (haut && ny < 0) pos.push(...a, ...c, ...b)
    else pos.push(...a, ...b, ...c)
  }
  const faces = THREE.ShapeUtils.triangulateShape(
    contour.map(([x, y]) => new THREE.Vector2(x, y)),
    [],
  )
  for (const [a, b, c] of faces) triangle([X(a), haut[a], Z(a)], [X(b), haut[b], Z(b)], [X(c), haut[c], Z(c)], true)
  const toit = pos.length / 3
  for (let k = 0; k < contour.length; k++) {
    const l = (k + 1) % contour.length
    const ab = [X(k), bas[k], Z(k)]
    const bb = [X(l), bas[l], Z(l)]
    const bt = [X(l), haut[l], Z(l)]
    const at = [X(k), haut[k], Z(k)]
    triangle(ab, bb, bt, false)
    triangle(ab, bt, at, false)
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  geo.addGroup(0, toit, 0)
  geo.addGroup(toit, pos.length / 3 - toit, 1)
  geo.computeVertexNormals()
  return { geometrie: geo, cx, cy, zRef }
}
