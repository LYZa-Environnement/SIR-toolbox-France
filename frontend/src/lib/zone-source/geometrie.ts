/**
 * Planar geometry for the Thiessen polygons, in metres (local frame or
 * Lambert 93): half-plane clipping, areas, the extent of the
 * investigations. Pure, no dependency.
 *
 * A Thiessen (Voronoi) cell is the set of points closer to its site than to
 * any other: the intersection of the half-planes bounded by the
 * perpendicular bisectors with every other site. Clipping the extent by
 * those half-planes one after the other (Sutherland–Hodgman) gives the cell
 * within the extent, whatever its shape: each clip is by a convex region,
 * so a non-convex extent (parcels) is clipped exactly, the result possibly
 * carrying zero-width bridges that add no area.
 */

export type Pt = [number, number]
export type Anneau = Pt[]

/** Keeps the part of the ring where a·x + b·y ≤ c. */
export function decouperDemiPlan(anneau: Anneau, a: number, b: number, c: number): Anneau {
  const n = anneau.length
  if (!n) return []
  const sortie: Anneau = []
  const f = (p: Pt) => a * p[0] + b * p[1] - c
  for (let i = 0; i < n; i++) {
    const p = anneau[i]
    const q = anneau[(i + 1) % n]
    const fp = f(p)
    const fq = f(q)
    if (fp <= 0) sortie.push(p)
    if ((fp < 0 && fq > 0) || (fp > 0 && fq < 0)) {
      const t = fp / (fp - fq)
      sortie.push([p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1])])
    }
  }
  return sortie.length >= 3 ? sortie : []
}

/** Signed area (shoelace): positive counter-clockwise. */
export function aireSignee(anneau: Anneau): number {
  let s = 0
  for (let i = 0, j = anneau.length - 1; i < anneau.length; j = i++) s += (anneau[j][0] - anneau[i][0]) * (anneau[j][1] + anneau[i][1])
  return s / 2
}

export const aire = (anneau: Anneau) => Math.abs(aireSignee(anneau))

/** Inside a ring (crossing rule). */
export function dansAnneau(anneau: Anneau, x: number, y: number): boolean {
  let dedans = false
  for (let i = 0, j = anneau.length - 1; i < anneau.length; j = i++) {
    const [xi, yi] = anneau[i]
    const [xj, yj] = anneau[j]
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) dedans = !dedans
  }
  return dedans
}

/**
 * An extent: rings with their sign, +1 for an outline, −1 for a hole (a ring
 * inside an odd number of others), as the even–odd rule reads parcels.
 */
export interface Emprise {
  anneaux: { anneau: Anneau; signe: 1 | -1 }[]
}

export function empriseDe(anneaux: Anneau[]): Emprise {
  const propres = anneaux.map((a) => (a.length > 1 && a[0][0] === a[a.length - 1][0] && a[0][1] === a[a.length - 1][1] ? a.slice(0, -1) : a)).filter((a) => a.length >= 3)
  return {
    anneaux: propres.map((a, i) => {
      const profondeur = propres.filter((b, j) => j !== i && dansAnneau(b, a[0][0], a[0][1])).length
      return { anneau: a, signe: profondeur % 2 ? -1 : 1 }
    }),
  }
}

export function aireEmprise(e: Emprise): number {
  return e.anneaux.reduce((s, r) => s + r.signe * aire(r.anneau), 0)
}

export function dansEmprise(e: Emprise, x: number, y: number): boolean {
  let n = 0
  for (const r of e.anneaux) if (dansAnneau(r.anneau, x, y)) n++
  return n % 2 === 1
}

/** A regular polygon around a point, counter-clockwise: the reach of a sample. */
export function cercle(cx: number, cy: number, r: number, cotes = 48): Anneau {
  // Circumscribed so that the polygon contains the circle's area to within 0.3 % at 48 sides.
  const R = r / Math.cos(Math.PI / cotes)
  return Array.from({ length: cotes }, (_, k) => {
    const t = (2 * Math.PI * k) / cotes
    return [cx + R * Math.cos(t), cy + R * Math.sin(t)] as Pt
  })
}

/** Convex hull (monotone chain), counter-clockwise. */
export function enveloppe(points: Pt[]): Anneau {
  const p = [...new Map(points.map((q) => [`${q[0]},${q[1]}`, q])).values()].sort((a, b) => a[0] - b[0] || a[1] - b[1])
  if (p.length < 3) return p
  const croix = (o: Pt, a: Pt, b: Pt) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
  const bas: Pt[] = []
  for (const q of p) {
    while (bas.length >= 2 && croix(bas[bas.length - 2], bas[bas.length - 1], q) <= 0) bas.pop()
    bas.push(q)
  }
  const haut: Pt[] = []
  for (let i = p.length - 1; i >= 0; i--) {
    const q = p[i]
    while (haut.length >= 2 && croix(haut[haut.length - 2], haut[haut.length - 1], q) <= 0) haut.pop()
    haut.push(q)
  }
  return [...bas.slice(0, -1), ...haut.slice(0, -1)]
}

/** The convex hull of the boreholes widened by a margin (hull of a disc around each). */
export function enveloppeElargie(points: Pt[], marge: number): Anneau {
  if (!points.length) return []
  return enveloppe(points.flatMap(([x, y]) => (marge > 0 ? cercle(x, y, marge, 24) : [[x, y] as Pt])))
}

/** Clips every ring of the extent by a convex polygon given as half-planes. */
function decouperEmprise(e: Emprise, demiPlans: [number, number, number][]): Emprise {
  const anneaux: Emprise['anneaux'] = []
  for (const r of e.anneaux) {
    let a = r.anneau
    for (const [pa, pb, pc] of demiPlans) {
      a = decouperDemiPlan(a, pa, pb, pc)
      if (!a.length) break
    }
    if (a.length) anneaux.push({ anneau: a, signe: r.signe })
  }
  return { anneaux }
}

/** Half-planes of a convex counter-clockwise polygon (inside on the left of each edge). */
function demiPlansConvexe(poly: Anneau): [number, number, number][] {
  return poly.map((p, i) => {
    const q = poly[(i + 1) % poly.length]
    // Left of p→q: (q−p) × (x−p) ≥ 0, i.e. a·x + b·y ≤ c with a = (qy−py), b = −(qx−px).
    const a = q[1] - p[1]
    const b = -(q[0] - p[0])
    return [a, b, a * p[0] + b * p[1]] as [number, number, number]
  })
}

export interface Cellule {
  /** Index of the site in the list given. */
  site: number
  /** The cell within the extent (and the reach), its rings with their sign. */
  emprise: Emprise
  aire: number
}

/**
 * Thiessen polygons of the sites within the extent, each limited to a disc
 * of radius `portee` around its site (beyond, the ground is not
 * characterised). Sites closer than a centimetre to each other must be
 * merged beforehand.
 */
export function thiessen(sites: Pt[], e: Emprise, portee = Number.POSITIVE_INFINITY): Cellule[] {
  const disque = Number.isFinite(portee) && portee > 0 ? (s: Pt) => demiPlansConvexe(cercle(s[0], s[1], portee)) : () => []
  return sites.map((s, i) => {
    const demiPlans: [number, number, number][] = []
    for (let j = 0; j < sites.length; j++) {
      if (j === i) continue
      const t = sites[j]
      // Closer to s than to t: (t − s)·p ≤ (|t|² − |s|²) / 2.
      const a = t[0] - s[0]
      const b = t[1] - s[1]
      demiPlans.push([a, b, (t[0] ** 2 + t[1] ** 2 - s[0] ** 2 - s[1] ** 2) / 2])
    }
    const cellule = decouperEmprise(e, [...disque(s), ...demiPlans])
    return { site: i, emprise: cellule, aire: Math.max(0, aireEmprise(cellule)) }
  })
}

/** SVG path of an extent (even–odd fill), through a projection to the drawing. */
export function cheminSvg(e: Emprise, proj: (p: Pt) => Pt): string {
  return e.anneaux
    .map((r) =>
      r.anneau
        .map((p, i) => {
          const [x, y] = proj(p)
          return `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`
        })
        .join('') + 'Z',
    )
    .join('')
}
