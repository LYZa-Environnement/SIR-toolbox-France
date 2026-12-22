/**
 * The 2D results map drawn as SVG text, for the screen and the exports
 * alike: site limit, water table contours, a chart per point (curve over
 * time or pie), title, legend, north cross, scale and sources. The images
 * of the public maps go under it (fonds.ts).
 *
 * Coordinates: metres (Lambert 93) for the data, sheet units for the
 * drawing — the sheet is an A4 page, so that the printed scale is known.
 */

import { nombreFr } from '../format.ts'
import { echapper } from '../suivi/graphique.ts'
import { boitesParAnnee, type Camembert, type GroupeAxe, type MesureCarto, type ParametreCarto, type PointCarto } from './donnees.ts'
import type { Emprise } from './fonds.ts'
import type { Isopiezes } from './isopiezes.ts'

export type Format = 'paysage' | 'portrait'
/** Sheet in drawing units: A4, 4 units per millimetre. */
export const FORMATS: Record<Format, { l: number; h: number; libelle: string }> = {
  paysage: { l: 1188, h: 840, libelle: 'A4 paysage' },
  portrait: { l: 840, h: 1188, libelle: 'A4 portrait' },
}
const UNITES_PAR_METRE_PAPIER = 4000

export interface Vue {
  /** Centre of the sheet (m). */
  cx: number
  cy: number
  /** Metres per drawing unit. */
  mpp: number
}

export const ECHELLES = [100, 200, 250, 500, 750, 1000, 1250, 1500, 2000, 2500, 3000, 4000, 5000, 7500, 10000, 15000, 25000]
export const denominateur = (v: Vue) => v.mpp * UNITES_PAR_METRE_PAPIER
export const mppPour = (denom: number) => denom / UNITES_PAR_METRE_PAPIER

/** Slices: fixed order; red is kept for the exceedances. */
export const COULEURS_PARTS = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2']
export const MAX_PARTS = COULEURS_PARTS.length
export const ROUGE = '#c62828'
const BLEU = '#257de0'
const ENCRE = '#191919'
const GRIS = '#5b5b5b'
const POLICE = 'font-family="Figtree, Arial, Helvetica, sans-serif"'

const f1 = (x: number) => (Math.round(x * 10) / 10).toString()
export const nombre = (x: number) => nombreFr(x, 6)
const largeurTexte = (t: string, corps: number) => t.length * corps * 0.56

export const versFeuille = (v: Vue, f: Format, x: number, y: number): [number, number] => [(x - v.cx) / v.mpp + FORMATS[f].l / 2, FORMATS[f].h / 2 - (y - v.cy) / v.mpp]
export const versTerrain = (v: Vue, f: Format, X: number, Y: number): [number, number] => [v.cx + (X - FORMATS[f].l / 2) * v.mpp, v.cy - (Y - FORMATS[f].h / 2) * v.mpp]

export function empriseVue(v: Vue, f: Format): Emprise {
  const [w, h] = [(FORMATS[f].l / 2) * v.mpp, (FORMATS[f].h / 2) * v.mpp]
  return { xmin: v.cx - w, xmax: v.cx + w, ymin: v.cy - h, ymax: v.cy + h }
}

/** The view that shows every point and the site; `part`: share of the sheet they take, the rest for the charts around. */
export function cadrer(points: { x: number; y: number }[], parcelles: [number, number][][], f: Format, part = 0.7): Vue {
  const xs = [...points.map((p) => p.x), ...parcelles.flat().map((p) => p[0])]
  const ys = [...points.map((p) => p.y), ...parcelles.flat().map((p) => p[1])]
  if (!xs.length) return { cx: 0, cy: 0, mpp: 0.25 }
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
  const mpp = Math.max((x1 - x0) / (FORMATS[f].l * part), (y1 - y0) / (FORMATS[f].h * part), 0.02)
  // A usual scale, the first one that holds everything.
  const denom = ECHELLES.find((e) => mppPour(e) >= mpp)
  return { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, mpp: denom ? mppPour(denom) : mpp }
}

// ---- Boxes and placement -----------------------------------------------------------------------

export interface Boite {
  x: number
  y: number
  l: number
  h: number
}

const recouvrement = (a: Boite, b: Boite) => Math.max(0, Math.min(a.x + a.l, b.x + b.l) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y))

export interface Decalage {
  dx: number
  dy: number
}

const dansAnneaux = (anneaux: [number, number][][], X: number, Y: number) => {
  let dedans = false
  for (const a of anneaux)
    for (let i = 0, j = a.length - 1; i < a.length; j = i++) if (a[i][1] > Y !== a[j][1] > Y && X < ((a[j][0] - a[i][0]) * (Y - a[i][1])) / (a[j][1] - a[i][1]) + a[i][0]) dedans = !dedans
  return dedans
}

/** Share of a box inside the rings, on a 6 × 6 grid of its points. */
function partDans(b: Boite, anneaux: [number, number][][]): number {
  let n = 0
  for (let i = 0; i < 6; i++) for (let j = 0; j < 6; j++) if (dansAnneaux(anneaux, b.x + (b.l * i) / 5, b.y + (b.h * j) / 5)) n++
  return n / 36
}

/** Convex outline of the points: the site, when no parcel is known. */
export function contour(points: [number, number][]): [number, number][] {
  const l = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1])
  const moitie = (pts: [number, number][]) => {
    const h: [number, number][] = []
    for (const p of pts) {
      while (h.length > 1 && (h[h.length - 1][0] - h[h.length - 2][0]) * (p[1] - h[h.length - 2][1]) - (h[h.length - 1][1] - h[h.length - 2][1]) * (p[0] - h[h.length - 2][0]) <= 0) h.pop()
      h.push(p)
    }
    return h.slice(0, -1)
  }
  return l.length < 3 ? [] : [...moitie(l), ...moitie([...l].reverse())]
}

type Trait = [number, number, number, number]
const cote = (a: Trait, X: number, Y: number) => Math.sign((a[2] - a[0]) * (Y - a[1]) - (a[3] - a[1]) * (X - a[0]))
const croise = (a: Trait, b: Trait) => cote(a, b[0], b[1]) !== cote(a, b[2], b[3]) && cote(b, a[0], a[1]) !== cote(b, a[2], a[3])
/** Whether a leader line goes under a box. */
const passeSous = (t: Trait, b: Boite) => {
  // Part of the segment within the box, one axis after the other.
  let [de, a] = [0, 1]
  for (const [p, d, min, max] of [
    [t[0], t[2] - t[0], b.x, b.x + b.l],
    [t[1], t[3] - t[1], b.y, b.y + b.h],
  ]) {
    if (Math.abs(d) < 1e-9) {
      if (p <= min || p >= max) return false
      continue
    }
    const [u, v] = [(min - p) / d, (max - p) / d]
    de = Math.max(de, Math.min(u, v))
    a = Math.min(a, Math.max(u, v))
  }
  return a - de > 1e-6
}

type Place = { cle: string; X: number; Y: number; l: number; h: number }
const boiteDe = (v: Place, d: Decalage): Boite => ({ x: v.X + d.dx - v.l / 2, y: v.Y + d.dy - v.h / 2, l: v.l, h: v.h })
const traitDe = (v: Place, d: Decalage): Trait => [v.X, v.Y, v.X + d.dx, v.Y + d.dy]

/** Number of pairs of leader lines that cross. */
export function croisements(vignettes: Place[], decalages: Record<string, Decalage>): number {
  const t = vignettes.map((v) => traitDe(v, decalages[v.cle]))
  return t.reduce((n, a, i) => n + t.slice(0, i).filter((b) => croise(a, b)).length, 0)
}

/**
 * Leader lines that do not cross. Two charts of the same size whose lines
 * cross swap their places: the two lines are then shorter together, so this
 * always ends, with no crossing left among them. The lines still in the way
 * (under a chart, over another point, across that of a chart of another size)
 * then take a free place or another swap, never at the price of a crossing.
 */
function demeler(vignettes: Place[], places: Record<string, Decalage>, points: [number, number][], obstacles: Boite[], feuille: { l: number; h: number }, eviter: [number, number][][] | null) {
  const out = { ...places }
  const echange = (a: Place, b: Place): [Decalage, Decalage] => {
    const [p, q] = [out[a.cle], out[b.cle]]
    return [{ dx: b.X + q.dx - a.X, dy: b.Y + q.dy - a.Y }, { dx: a.X + p.dx - b.X, dy: a.Y + p.dy - b.Y }]
  }
  const memeTaille = (a: Place, b: Place) => Math.abs(a.l - b.l) < 0.01 && Math.abs(a.h - b.h) < 0.01
  const longueur = (d: Decalage) => Math.hypot(d.dx, d.dy)

  for (let encore = true; encore; ) {
    encore = false
    vignettes.forEach((a, i) => {
      for (const b of vignettes.slice(0, i)) {
        if (!memeTaille(a, b) || !croise(traitDe(a, out[a.cle]), traitDe(b, out[b.cle]))) continue
        const [da, db] = echange(a, b)
        if (longueur(da) + longueur(db) > longueur(out[a.cle]) + longueur(out[b.cle]) - 1e-6) continue
        out[a.cle] = da
        out[b.cle] = db
        encore = true
      }
    })
  }

  /** What is wrong with a chart's line at `d`, crossings first. */
  const gene = (v: Place, d: Decalage, sauf?: Place) => {
    const [t, b] = [traitDe(v, d), boiteDe(v, d)]
    let g = 0
    for (const w of vignettes) {
      if (w === v || w === sauf) continue
      const u = traitDe(w, out[w.cle])
      if (croise(t, u)) g += 1000
      if (passeSous(t, boiteDe(w, out[w.cle]))) g++
      if (passeSous(u, b)) g++
    }
    for (const [X, Y] of points) if (Math.hypot(X - v.X, Y - v.Y) > 1 && passeSous(t, { x: X - 7, y: Y - 7, l: 14, h: 14 })) g++
    return g
  }
  const place = (v: Place, d: Decalage) => {
    const b = boiteDe(v, d)
    return (
      !vignettes.some((w) => w !== v && recouvrement(b, boiteDe(w, out[w.cle]))) &&
      !obstacles.some((x) => recouvrement(b, x)) &&
      !points.some(([X, Y]) => X > b.x - 6 && X < b.x + b.l + 6 && Y > b.y - 6 && Y < b.y + b.h + 6) &&
      !(eviter && partDans(b, eviter))
    )
  }
  for (let tour = 0; tour < 6; tour++) {
    let change = false
    for (const v of vignettes) {
      const avant = gene(v, out[v.cle])
      if (!avant) continue
      // A finer search for a crossing than for a line in the way.
      const pas = avant >= 1000 ? 12 : 24
      let gain = 0
      let long = Infinity
      let faire: (() => void) | null = null
      const proposer = (g: number, l: number, f: () => void) => {
        if (g > gain || (g === gain && g > 0 && l < long)) [gain, long, faire] = [g, l, f]
      }
      for (let y = v.h / 2 + 8; y <= feuille.h - v.h / 2 - 22; y += pas)
        for (let x = v.l / 2 + 8; x <= feuille.l - v.l / 2 - 8; x += pas) {
          const d = { dx: x - v.X, dy: y - v.Y }
          if (place(v, d)) proposer(avant - gene(v, d), longueur(d), () => (out[v.cle] = d))
        }
      for (const w of vignettes) {
        if (w === v || !memeTaille(v, w)) continue
        const [dv, dw] = echange(v, w)
        const entre = (a: Decalage, b: Decalage) => {
          const [ta, tb] = [traitDe(v, a), traitDe(w, b)]
          return (croise(ta, tb) ? 1000 : 0) + (passeSous(ta, boiteDe(w, b)) ? 1 : 0) + (passeSous(tb, boiteDe(v, a)) ? 1 : 0)
        }
        const g = gene(v, out[v.cle], w) + gene(w, out[w.cle], v) + entre(out[v.cle], out[w.cle]) - gene(v, dv, w) - gene(w, dw, v) - entre(dv, dw)
        proposer(g, longueur(dv), () => {
          out[v.cle] = dv
          out[w.cle] = dw
        })
      }
      if (faire) {
        ;(faire as () => void)()
        change = true
      }
    }
    if (!change) break
  }
  return out
}

/**
 * Where each chart goes: the offset of its centre from its point, near it,
 * without covering another chart, a point or the map's own boxes. The most
 * crowded points choose first. `eviter`: the
 * site's outline on the sheet, which the charts leave free when there is
 * room around it.
 */
export function placerVignettes(
  /** `centre`: height of the pie's centre in its box, to be set right on the point. */
  vignettes: { cle: string; X: number; Y: number; l: number; h: number; centre?: number }[],
  points: [number, number][],
  obstacles: Boite[],
  feuille: { l: number; h: number },
  o: { surPoint: boolean; eviter?: [number, number][][] },
): Record<string, Decalage> {
  const poses: Boite[] = []
  const traits: Trait[] = []
  const eviter = o.eviter?.length ? o.eviter : null
  const trait = (v: { X: number; Y: number }, d: Decalage): Trait => [v.X, v.Y, v.X + d.dx, v.Y + d.dy]
  const out: Record<string, Decalage> = {}
  const boite = (v: { X: number; Y: number; l: number; h: number }, d: Decalage): Boite => ({ x: v.X + d.dx - v.l / 2, y: v.Y + d.dy - v.h / 2, l: v.l, h: v.h })
  const voisin = (v: { cle: string; X: number; Y: number }) => Math.min(...vignettes.filter((w) => w.cle !== v.cle).map((w) => Math.hypot(w.X - v.X, w.Y - v.Y)), 1e9)
  const ordre = vignettes.map((v) => ({ v, d: voisin(v) })).sort((a, b) => a.d - b.d)
  for (const { v } of ordre) {
    let mieux: Decalage = { dx: 0, dy: 0 }
    let cout = Infinity
    const essayer = (d: Decalage, distance: number) => {
      const b = boite(v, d)
      let c = distance * 6
      if (c >= cout) return
      // Around the site, a chart goes far rather than over another one.
      const poids = eviter ? 12 : 4
      for (const p of poses) c += recouvrement(b, p) * poids
      for (const p of obstacles) c += recouvrement(b, p) * poids
      if (c >= cout) return
      const large = { x: b.x - 6, y: b.y - 6, l: b.l + 12, h: b.h + 12 }
      for (const [X, Y] of points) if ((X !== v.X || Y !== v.Y || !o.surPoint) && X > large.x && X < large.x + large.l && Y > large.y && Y < large.y + large.h) c += 2500
      c += (b.l * b.h - recouvrement(b, { x: 6, y: 6, l: feuille.l - 12, h: feuille.h - 12 })) * 8
      // Already worse: the finer checks are not needed.
      if (c >= cout) return
      if (eviter) c += partDans(b, eviter) * b.l * b.h * 12
      if (distance) {
        const t = trait(v, d)
        for (const u of traits) if (croise(t, u)) c += 3000
        // A line over another point would seem to be that point's.
        for (const [X, Y] of points) if (Math.hypot(X - v.X, Y - v.Y) > 1 && passeSous(t, { x: X - 7, y: Y - 7, l: 14, h: 14 })) c += 3000
        for (const p of poses) if (passeSous(t, p)) c += 6000
        for (const u of traits) if (passeSous(u, b)) c += 6000
      }
      if (c < cout) {
        cout = c
        mieux = d
      }
    }
    if (o.surPoint) essayer({ dx: 0, dy: v.h / 2 - (v.centre ?? v.h / 2) }, 0)
    for (let k = 0; k < (eviter ? 20 : 9); k++) {
      const marge = 16 + k * 32
      for (let a = 0; a < 16; a++) {
        const t = (a * Math.PI) / 8
        // The nearest edge of the chart at `marge` from the point, whatever the side.
        const [ux, uy] = [Math.cos(t), Math.sin(t)]
        const bord = Math.min(Math.abs(ux) > 1e-6 ? v.l / 2 / Math.abs(ux) : Infinity, Math.abs(uy) > 1e-6 ? v.h / 2 / Math.abs(uy) : Infinity)
        essayer({ dx: ux * (bord + marge), dy: uy * (bord + marge) }, marge)
      }
    }
    // Anywhere on the sheet, when the surroundings of the point are taken.
    if (eviter)
      for (let y = v.h / 2 + 8; y <= feuille.h - v.h / 2 - 22; y += 24)
        for (let x = v.l / 2 + 8; x <= feuille.l - v.l / 2 - 8; x += 24) essayer({ dx: x - v.X, dy: y - v.Y }, Math.max(1, Math.hypot(Math.max(0, Math.abs(x - v.X) - v.l / 2), Math.max(0, Math.abs(y - v.Y) - v.h / 2))))
    out[v.cle] = mieux
    poses.push(boite(v, mieux))
    traits.push(trait(v, mieux))
  }
  return demeler(vignettes, out, points, obstacles, feuille, eviter)
}

/** Surface of the charts over one another, the sheet's boxes, its edges or the site, and lines that cross: nil when all has found its place. */
export function defautsPlacement(
  vignettes: { cle: string; X: number; Y: number; l: number; h: number }[],
  decalages: Record<string, Decalage>,
  obstacles: Boite[],
  feuille: { l: number; h: number },
  eviter: [number, number][][],
): number {
  const b = vignettes.map((v) => ({ x: v.X + decalages[v.cle].dx - v.l / 2, y: v.Y + decalages[v.cle].dy - v.h / 2, l: v.l, h: v.h }))
  let s = croisements(vignettes, decalages) * 1000
  b.forEach((x, i) => {
    for (let j = 0; j < i; j++) s += recouvrement(x, b[j])
    for (const o of obstacles) s += recouvrement(x, o)
    s += x.l * x.h - recouvrement(x, { x: 0, y: 0, l: feuille.l, h: feuille.h }) + (eviter.length ? partDans(x, eviter) * x.l * x.h : 0)
  })
  // Edges that touch by a fraction of a pixel do not count.
  return s < 10 ? 0 : s
}

/** Sizes tried when the size is automatic: the largest at which every chart finds its place. */
export const GRANDEURS_AUTO = [1, 0.85, 0.72, 0.62, 0.54]

/** The size at which the charts fit around the site; the least crowded one when none does. */
export function grandeurAuto(placer: (k: number) => number): number {
  let mieux = GRANDEURS_AUTO[0]
  let defaut = Infinity
  for (const k of GRANDEURS_AUTO) {
    const d = placer(k)
    if (!d) return k
    if (d < defaut) [mieux, defaut] = [k, d]
  }
  return mieux
}

// ---- Charts ------------------------------------------------------------------------------------

/** A curve over the campaigns, or a box plot for each year. */
export type Forme = 'courbe' | 'boites'

export interface OptionsCourbe {
  forme: Forme
  /** The parameters drawn, in one unit; a colour each when there are several. */
  series: TrancheCarte[]
  log: boolean
  /** The measurements the vertical axis is made for: the point's own, or those of all the points sharing it. */
  axe: MesureCarto[]
  /** Which of the two axes, when the map has two. */
  groupe: GroupeAxe | null
  /** Time axis, the same for every point (ISO dates). */
  debut: string
  fin: string
}

export const DIMENSIONS_COURBE = { l: 176, h: 112, corps: 10 }
const CAMEMBERT = { r: 32, corps: 10.5 }

const temps = (iso: string) => Date.parse(`${iso}T12:00:00Z`)
const moisCourt = (iso: string) => `${iso.slice(5, 7)}/${iso.slice(0, 4)}`

/** Header of the charts of each axis group. */
const BANDEAUX: Record<GroupeAxe, { fond: string; bord: string }> = { fort: { fond: '#c3d4e6', bord: '#24405c' }, faible: { fond: '#ffffff', bord: '#8a9693' } }

/** Round top of an axis from zero, at or above `max`. */
export function hautRond(max: number): number {
  if (!(max > 0)) return 1
  const p = 10 ** Math.floor(Math.log10(max))
  const k = [1, 1.2, 1.6, 2, 2.4, 3, 4, 5, 6, 8, 10].find((x) => x * p >= max * 0.9999)!
  return Number((k * p).toPrecision(3))
}

/** Vertical domain of a curve, and the comparison values that are on it (left off when far above the values). */
export function domaine(valeurs: number[], refs: number[], o: { log: boolean; zero: boolean }): { min: number; max: number; refs: number[] } {
  const haut = Math.max(...valeurs)
  const log = o.log && Math.min(...valeurs) > 0
  const vues = refs.filter((r) => (log ? r > 0 : r <= haut * 5))
  const min = Math.min(...valeurs, ...vues)
  const max = Math.max(haut, ...vues)
  if (log) {
    if (max / min < 1.5) return { min: min / 2, max: max * 2, refs: vues }
    return { min: min / 1.25, max: max * 1.25, refs: vues }
  }
  if (o.zero) return { min: 0, max: hautRond(max), refs: vues }
  const marge = (max - min) * 0.12 || Math.abs(max) * 0.05 || 1
  return { min: min - marge, max: max + marge, refs: vues }
}

/** A point's curve over time, or its yearly box plots, from its top left corner. */
export function courbeSvg(nom: string, mesures: MesureCarto[], o: OptionsCourbe): string {
  const { l, h, corps } = DIMENSIONS_COURBE
  const p = o.series[0].parametre
  const plusieurs = o.series.length > 1
  const lignes = o.series.map((t) => ({ parametre: t.parametre, ref: t.parametre.reference?.valeur ?? null, couleur: plusieurs ? COULEURS_PARTS[t.couleur] : BLEU, mesures: mesures.filter((m) => m.parametre === t.parametre.cle) }))
  const valeurs = o.axe.map((m) => m.valeur)
  const log = o.log && p.concentration && valeurs.every((v) => v > 0)
  const d = domaine(
    valeurs,
    lignes.flatMap((x) => (x.ref === null ? [] : [x.ref])),
    { log, zero: p.concentration },
  )
  // From zero: round marks, the same on every chart of the axis; else the extreme values.
  const marques = p.concentration && !log ? [d.max, d.max / 2, 0] : [Math.max(...valeurs), Math.min(...valeurs)]
  const gauche = Math.max(...marques.map((v) => largeurTexte(nombre(v), corps * 0.9))) + 9
  const [x0, x1, y0, y1] = [gauche, l - 9, h - corps - 7, corps + 18]
  const [t0, t1] = [temps(o.debut), temps(o.fin)]
  const boites = o.forme === 'boites'
  // One band a year, the years without measurements included.
  const [a0, a1] = [Number(o.debut.slice(0, 4)), Number(o.fin.slice(0, 4))]
  const bande = (x1 - x0) / (a1 - a0 + 1)
  const milieu = (annee: number) => x0 + (annee - a0 + 0.5) * bande
  const X = (iso: string) => (boites ? milieu(Number(iso.slice(0, 4))) : t1 > t0 ? x0 + 3 + ((temps(iso) - t0) / (t1 - t0)) * (x1 - x0 - 6) : (x0 + x1) / 2)
  const Y = (v: number) => (log ? y0 - ((Math.log(v) - Math.log(d.min)) / (Math.log(d.max) - Math.log(d.min))) * (y0 - y1) : y0 - ((v - d.min) / (d.max - d.min)) * (y0 - y1))
  const axe = (v: number) => `<text x="${f1(x0 - 4)}" y="${f1(Y(v) + corps * 0.32)}" text-anchor="end" font-size="${f1(corps * 0.9)}" fill="${GRIS}">${nombre(v)}</text><line x1="${f1(x0)}" x2="${f1(x1)}" y1="${f1(Y(v))}" y2="${f1(Y(v))}" stroke="#e7e7e7" stroke-width="0.7"/>`
  const s: string[] = []
  s.push(`<rect width="${l}" height="${h}" rx="4" fill="#ffffff" fill-opacity="0.94" stroke="${o.groupe ? BANDEAUX[o.groupe].bord : '#8a9693'}" stroke-width="${o.groupe === 'fort' ? 1.8 : 0.8}"/>`)
  if (o.groupe === 'fort') s.push(`<path d="M1 ${f1(corps + 9)}V5a4 4 0 0 1 4 -4H${l - 5}a4 4 0 0 1 4 4V${f1(corps + 9)}Z" fill="${BANDEAUX.fort.fond}"/>`)
  s.push(`<text x="7" y="${f1(corps + 4)}" font-size="${f1(corps * 1.12)}" font-weight="700" fill="${ENCRE}">${echapper(nom)}</text>`)
  if (!plusieurs) {
    const dernier = mesures[mesures.length - 1]
    const { ref } = lignes[0]
    const depasse = ref !== null && !dernier.inferieur && dernier.valeur > ref
    s.push(`<text x="${l - 7}" y="${f1(corps + 4)}" text-anchor="end" font-size="${corps}" ${depasse ? `font-weight="700" fill="${ROUGE}"` : `fill="${ENCRE}"`}>${dernier.inferieur ? '&lt; ' : ''}${nombre(dernier.valeur)}</text>`)
  }
  marques.forEach((v, i) => {
    if (!i || Math.abs(Y(v) - Y(marques[i - 1])) > corps * 0.9) s.push(axe(v))
  })
  s.push(`<line x1="${f1(x0)}" x2="${f1(x1)}" y1="${f1(y0)}" y2="${f1(y0)}" stroke="#c2c2c2" stroke-width="0.8"/>`)
  if (boites) {
    // As many years written as there is room for.
    const pas = Math.ceil((largeurTexte('2020', corps * 0.88) + 3) / bande)
    for (let a = a0; a <= a1; a += pas) s.push(`<text x="${f1(milieu(a))}" y="${f1(h - 4)}" text-anchor="middle" font-size="${f1(corps * 0.88)}" fill="${GRIS}">${a}</text>`)
  } else {
    s.push(`<text x="${f1(x0)}" y="${f1(h - 4)}" font-size="${f1(corps * 0.88)}" fill="${GRIS}">${moisCourt(o.debut)}</text>`)
    if (t1 > t0) s.push(`<text x="${f1(x1)}" y="${f1(h - 4)}" text-anchor="end" font-size="${f1(corps * 0.88)}" fill="${GRIS}">${moisCourt(o.fin)}</text>`)
  }
  lignes.forEach(({ parametre, ref, couleur }, i) => {
    if (ref === null) return
    if (!d.refs.includes(ref)) {
      if (!plusieurs) s.push(`<text x="${f1(x1)}" y="${f1(y1 - 1)}" text-anchor="end" font-size="${f1(corps * 0.8)}" fill="${ROUGE}">VC ${nombre(ref)} ↑</text>`)
      return
    }
    // Compounds with the same comparison value share its line, dash by dash.
    const memes = lignes.flatMap((x, k) => (x.ref === ref ? [k] : []))
    const tirets = memes.length > 1 ? `stroke-dasharray="5 ${5 * (memes.length - 1)}" stroke-dashoffset="${-5 * memes.indexOf(i)}"` : 'stroke-dasharray="5 3"'
    s.push(`<line x1="${f1(x0)}" x2="${f1(x1)}" y1="${f1(Y(ref))}" y2="${f1(Y(ref))}" stroke="${plusieurs ? couleur : ROUGE}" stroke-width="1.2" ${tirets}><title>Valeur de comparaison${plusieurs ? `, ${echapper(parametre.nom)}` : ''} : ${nombre(ref)} ${echapper(p.unite)}</title></line>`)
    if (plusieurs) return
    // Its value above the line, or below it at the top of the chart.
    const yVc = Y(ref) - y1 < corps ? Y(ref) + corps * 0.95 : Y(ref) - 2.5
    s.push(`<text x="${f1(x1)}" y="${f1(yVc)}" text-anchor="end" font-size="${f1(corps * 0.8)}" fill="${ROUGE}" paint-order="stroke" stroke="#ffffff" stroke-width="2.4">VC ${nombre(ref)}</text>`)
  })
  // Boxes of one year side by side, one per parameter.
  const largeurBoite = (bande * 0.8) / lignes.length
  const r = (boites ? 1.6 : 2.7) * (plusieurs ? 0.85 : 1)
  lignes.forEach(({ parametre, ref, couleur, mesures: siennes }, i) => {
    const decale = boites ? (i - (lignes.length - 1) / 2) * largeurBoite : 0
    const qui = `${echapper(nom)}${plusieurs ? ` · ${echapper(parametre.nom)}` : ''}`
    if (boites) {
      const demi = Math.min(largeurBoite * 0.45, 11)
      for (const b of boitesParAnnee(siennes)) {
        if (b.mesures.length < 2) continue
        const [x, haut, bas] = [milieu(b.annee) + decale, Y(b.q3), Y(b.q1)]
        s.push(
          `<g stroke="${couleur}"><title>${qui} · ${b.annee} (${b.mesures.length} mesures) : médiane ${nombre(b.mediane)}, de ${nombre(b.min)} à ${nombre(b.max)} ${echapper(p.unite)}</title>` +
            `<path d="M${f1(x)} ${f1(Y(b.max))}V${f1(haut)}M${f1(x)} ${f1(bas)}V${f1(Y(b.min))}M${f1(x - demi / 2)} ${f1(Y(b.max))}H${f1(x + demi / 2)}M${f1(x - demi / 2)} ${f1(Y(b.min))}H${f1(x + demi / 2)}" stroke-width="1"/>` +
            `<rect x="${f1(x - demi)}" y="${f1(haut)}" width="${f1(2 * demi)}" height="${f1(Math.max(bas - haut, 0.5))}" fill="${couleur}" fill-opacity="0.2" stroke-width="1"/>` +
            `<line x1="${f1(x - demi)}" x2="${f1(x + demi)}" y1="${f1(Y(b.mediane))}" y2="${f1(Y(b.mediane))}" stroke-width="2.2"/></g>`,
        )
      }
    } else if (siennes.length > 1) s.push(`<polyline points="${siennes.map((m) => `${f1(X(m.date))},${f1(Y(m.valeur))}`).join(' ')}" fill="none" stroke="${couleur}" stroke-width="1.8" stroke-linejoin="round"/>`)
    // Narrow boxes side by side would vanish under their points: only the years of one measurement keep theirs.
    const pointees = boites && plusieurs ? boitesParAnnee(siennes).flatMap((b) => (b.mesures.length < 2 ? b.mesures : [])) : siennes
    for (const m of pointees) {
      const depasse = !(boites && plusieurs) && ref !== null && !m.inferieur && m.valeur > ref
      // Alone, an exceedance is red; among several, it keeps its colour, ringed in red.
      const fond = m.inferieur ? '#ffffff' : depasse && !plusieurs ? ROUGE : couleur
      const bord = m.inferieur ? couleur : depasse && plusieurs ? ROUGE : '#ffffff'
      s.push(
        `<circle cx="${f1(X(m.date) + decale)}" cy="${f1(Y(m.valeur))}" r="${f1(depasse ? r + 0.4 : r)}" fill="${fond}" stroke="${bord}" stroke-width="${m.inferieur || (depasse && plusieurs) ? 1.2 : 0.7}"><title>${qui} · ${moisCourt(m.date)} : ${m.inferieur ? '&lt; ' : ''}${nombre(m.valeur)} ${echapper(p.unite)}${m.detail ? ` (${echapper(m.detail)})` : ''}</title></circle>`,
      )
    }
  })
  return s.join('')
}

export interface TrancheCarte {
  parametre: ParametreCarto
  /** Slot of COULEURS_PARTS: a parameter keeps its colour when another is removed. */
  couleur: number
}

export interface OptionsCamembert {
  tranches: TrancheCarte[]
  unite: string
  /** Highest total of the map: the surfaces follow the totals; null: all alike. */
  maxTotal: number | null
}

const rayon = (c: Camembert, o: OptionsCamembert) => {
  const { r } = CAMEMBERT
  return o.maxTotal && o.maxTotal > 0 ? r * Math.max(0.45, Math.sqrt(c.total / o.maxTotal)) : r
}

export function dimensionsCamembert(nom: string, c: Camembert, o: OptionsCamembert): { l: number; h: number; r: number; centre: number } {
  const { corps } = CAMEMBERT
  const r = rayon(c, o)
  const l = Math.max(2 * r + 10, largeurTexte(nom, corps * 1.1) + 6, largeurTexte(texteTotal(c, o.unite), corps * 0.95) + 6)
  return { l, h: 2 * r + corps * 2.6 + 8, r, centre: corps * 1.2 + 4 + r }
}

const texteTotal = (c: Camembert, unite: string) => (c.total > 0 ? `${nombre(c.total)} ${unite}` : 'non quantifié')

/** A point's pie, from the top left corner of its box: name above, total below. */
export function camembertSvg(nom: string, c: Camembert, o: OptionsCamembert): string {
  const { corps } = CAMEMBERT
  const { l, h, r, centre } = dimensionsCamembert(nom, c, o)
  const cx = l / 2
  const depasse = c.parts.some((p) => p.depasse)
  const s: string[] = []
  const halo = 'paint-order="stroke" stroke="#ffffff" stroke-width="3.2" stroke-linejoin="round"'
  s.push(`<rect width="${f1(l)}" height="${f1(h)}" fill="transparent"/>`)
  s.push(`<text x="${f1(cx)}" y="${f1(corps * 1.05)}" text-anchor="middle" font-size="${f1(corps * 1.1)}" font-weight="700" fill="${ENCRE}" ${halo}>${echapper(nom)}</text>`)
  if (depasse) s.push(`<circle cx="${f1(cx)}" cy="${f1(centre)}" r="${f1(r + 2.6)}" fill="none" stroke="${ROUGE}" stroke-width="2.4"/>`)
  const fond = `<circle cx="${f1(cx)}" cy="${f1(centre)}" r="${f1(r + 0.8)}" fill="#ffffff"/>`
  if (c.total <= 0) s.push(`${fond}<circle cx="${f1(cx)}" cy="${f1(centre)}" r="${f1(r * 0.8)}" fill="#efefef" stroke="#8a9693" stroke-dasharray="3 2"/>`)
  else {
    s.push(fond)
    let a = -Math.PI / 2
    for (const t of o.tranches) {
      const part = c.parts.find((p) => p.parametre === t.parametre.cle)
      if (!part || part.valeur <= 0) continue
      const frac = part.valeur / c.total
      const b = a + frac * 2 * Math.PI
      const coul = COULEURS_PARTS[t.couleur]
      const bulle = `<title>${echapper(nom)} · ${echapper(t.parametre.nom)} : ${nombre(part.valeur)} ${echapper(o.unite)} (${nombreFr(frac * 100, 1)} %)${part.depasse ? ' — au-dessus de la valeur de comparaison' : ''}</title>`
      const P = (ang: number, ray: number) => `${f1(cx + Math.cos(ang) * ray)} ${f1(centre + Math.sin(ang) * ray)}`
      s.push(
        frac > 0.9995
          ? `<circle cx="${f1(cx)}" cy="${f1(centre)}" r="${f1(r)}" fill="${coul}">${bulle}</circle>`
          : `<path d="M${f1(cx)} ${f1(centre)}L${P(a, r)}A${f1(r)} ${f1(r)} 0 ${frac > 0.5 ? 1 : 0} 1 ${P(b, r)}Z" fill="${coul}" stroke="#ffffff" stroke-width="1.2" stroke-linejoin="round">${bulle}</path>`,
      )
      a = b
    }
  }
  s.push(`<text x="${f1(cx)}" y="${f1(centre + r + corps * 1.2 + 2)}" text-anchor="middle" font-size="${f1(corps * 0.95)}" fill="${ENCRE}" ${halo}>${echapper(texteTotal(c, o.unite))}</text>`)
  return s.join('')
}

// ---- The sheet ---------------------------------------------------------------------------------

export interface VignetteCarte {
  cle: string
  l: number
  h: number
  /** Height of the pie's centre in the box; the middle of the box when absent. */
  centre?: number
  /** Drawing from the top left corner. */
  svg: string
}

export type LigneLegende =
  | { type: 'texte'; texte: string; gras?: boolean }
  | { type: 'part'; couleur: number; texte: string }
  | { type: 'symbole'; symbole: 'courbe' | 'vide' | 'depasse' | 'reference' | 'anneau' | 'boite' | 'fort' | 'faible' | 'parcelle' | 'isopieze' | 'point' | 'ecoulement'; texte: string; azimut?: number; /** For several parameters: grey, no parameter's own colour. */ neutre?: boolean }
  | { type: 'serie'; couleur: number; texte: string }

export interface OptionsCarte {
  vue: Vue
  format: Format
  points: PointCarto[]
  vignettes: VignetteCarte[]
  decalages: Record<string, Decalage>
  parcelles: [number, number][][]
  isopiezes: Isopiezes | null
  titre: string
  sousTitre: string
  legende: LigneLegende[]
  nord: boolean
  echelle: boolean
  georef: boolean
  sources: string[]
}

const CORPS = 12

/** Long legend lines cut at the spaces. */
function couper(t: string, max: number): string[] {
  const out: string[] = []
  let l = ''
  // French punctuation stays with its word.
  for (const mot of t.replace(/ ([:;?!–])/g, '\u00a0$1').split(' ')) {
    if (l && l.length + mot.length + 1 > max) {
      out.push(l)
      l = mot
    } else l = l ? `${l} ${mot}` : mot
  }
  if (l) out.push(l)
  return out
}

interface LignePosee {
  ligne: LigneLegende
  texte: string
  tete: boolean
}
const lignesLegende = (l: LigneLegende[]): LignePosee[] => l.flatMap((x) => couper(x.texte, x.type === 'texte' ? 50 : 44).map((texte, i) => ({ ligne: x, texte, tete: i === 0 })))

/** The boxes the map writes in its corners, which the charts avoid. */
export function cartouches(o: Pick<OptionsCarte, 'format' | 'titre' | 'sousTitre' | 'legende' | 'nord' | 'echelle'>): { titre: Boite | null; legende: Boite | null; nord: Boite | null; echelle: Boite | null } {
  const { l, h } = FORMATS[o.format]
  const titres = couper(o.titre, 52)
  const sous = couper(o.sousTitre, 74)
  const lignes = lignesLegende(o.legende)
  const larg = (x: LignePosee) => largeurTexte(x.texte, CORPS) + (x.ligne.type === 'texte' ? 0 : 34)
  const hl = lignes.length * 17 + 14
  return {
    titre: titres.length ? { x: 14, y: 14, l: Math.max(...titres.map((t) => largeurTexte(t, 19)), ...sous.map((t) => largeurTexte(t, 12.5)), 60) + 24, h: titres.length * 23 + sous.length * 16 + 14 } : null,
    legende: lignes.length ? { x: 14, y: h - 26 - hl, l: Math.max(...lignes.map(larg)) + 24, h: hl } : null,
    nord: o.nord ? { x: l - 88, y: 14, l: 74, h: 90 } : null,
    echelle: o.echelle ? { x: l - 254, y: h - 26 - 48, l: 240, h: 48 } : null,
  }
}

/** Round length for the scale bar, 200 units at most. */
export function longueurEchelle(mpp: number): number {
  const max = 200 * mpp
  const p = 10 ** Math.floor(Math.log10(max))
  return max >= 5 * p ? 5 * p : max >= 2 * p ? 2 * p : p
}

function symbole(l: LigneLegende, y: number): string {
  if (l.type === 'part') return `<rect x="0" y="${y - 11}" width="22" height="14" rx="3" fill="${COULEURS_PARTS[l.couleur]}"/>`
  const m = y - 4
  if (l.type === 'serie') return `<line x1="0" x2="24" y1="${m}" y2="${m}" stroke="${COULEURS_PARTS[l.couleur]}" stroke-width="2.4"/><circle cx="12" cy="${m}" r="3.4" fill="${COULEURS_PARTS[l.couleur]}"/>`
  if (l.type !== 'symbole') return ''
  const bleu = l.neutre ? GRIS : BLEU
  switch (l.symbole) {
    case 'courbe':
      return `<line x1="0" x2="24" y1="${m}" y2="${m}" stroke="${bleu}" stroke-width="2"/><circle cx="12" cy="${m}" r="3.2" fill="${bleu}"/>`
    case 'vide':
      return `<circle cx="12" cy="${m}" r="3.4" fill="#ffffff" stroke="${bleu}" stroke-width="1.4"/>`
    case 'depasse':
      return `<circle cx="12" cy="${m}" r="3.8" ${l.neutre ? `fill="${GRIS}" stroke="${ROUGE}" stroke-width="1.6"` : `fill="${ROUGE}"`}/>`
    case 'reference':
      return `<line x1="0" x2="24" y1="${m}" y2="${m}" stroke="${l.neutre ? GRIS : ROUGE}" stroke-width="1.6" stroke-dasharray="5 3"/>`
    case 'anneau':
      return `<circle cx="12" cy="${m}" r="6" fill="none" stroke="${ROUGE}" stroke-width="2.4"/>`
    case 'boite':
      return `<path d="M12 ${m - 8}V${m + 8}M8 ${m - 8}H16M8 ${m + 8}H16" stroke="${bleu}" stroke-width="1.2"/><rect x="6" y="${m - 4.5}" width="12" height="9" fill="${bleu}" fill-opacity="0.2" stroke="${bleu}" stroke-width="1.2"/><line x1="6" x2="18" y1="${m}" y2="${m}" stroke="${bleu}" stroke-width="2.4"/>`
    case 'fort':
    case 'faible':
      return `<rect x="1" y="${m - 7}" width="22" height="14" rx="2" fill="#ffffff" stroke="${BANDEAUX[l.symbole].bord}" stroke-width="${l.symbole === 'fort' ? 1.8 : 0.8}"/><rect x="2" y="${m - 6}" width="20" height="5" fill="${BANDEAUX[l.symbole].fond}"/>`
    case 'parcelle':
      return `<rect x="1" y="${m - 6}" width="22" height="12" fill="none" stroke="#ffffff" stroke-width="4"/><rect x="1" y="${m - 6}" width="22" height="12" fill="none" stroke="#b0008e" stroke-width="2" stroke-dasharray="9 3 2 3"/>`
    case 'isopieze':
      return `<line x1="0" x2="24" y1="${m}" y2="${m}" stroke="#0b4f8a" stroke-width="1.6"/>`
    case 'point':
      return `<circle cx="12" cy="${m}" r="4" fill="${ENCRE}" stroke="#ffffff" stroke-width="1.4"/>`
    case 'ecoulement':
      return `<g transform="rotate(${Math.round(l.azimut ?? 0)} 12 ${m})"><path d="M12 ${m + 8}V${m - 6}M8 ${m - 2}L12 ${m - 8}L16 ${m - 2}" fill="none" stroke="#0b4f8a" stroke-width="2"/></g>`
  }
}

/** Everything over the public maps. Each chart is a group `data-vignette`. */
export function contenuSvg(o: OptionsCarte): string {
  const { l, h } = FORMATS[o.format]
  const P = (x: number, y: number) => versFeuille(o.vue, o.format, x, y)
  const s: string[] = []

  if (o.parcelles.length) {
    const d = o.parcelles.map((a) => `M${a.map(([x, y]) => P(x, y).map(f1).join(' ')).join('L')}Z`).join('')
    s.push(`<path d="${d}" fill="none" stroke="#ffffff" stroke-width="5" stroke-opacity="0.8" stroke-linejoin="round"/><path d="${d}" fill="none" stroke="#b0008e" stroke-width="2.4" stroke-dasharray="14 4 3 4" stroke-linejoin="round"/>`)
  }

  for (const iso of o.isopiezes?.lignes ?? []) {
    if (!iso.segments.length) continue
    const d = iso.segments.map(([x1, y1, x2, y2]) => `M${P(x1, y1).map(f1).join(' ')}L${P(x2, y2).map(f1).join(' ')}`).join('')
    s.push(`<path d="${d}" fill="none" stroke="#ffffff" stroke-width="3.4" stroke-opacity="0.65" stroke-linecap="round"/><path d="${d}" fill="none" stroke="#0b4f8a" stroke-width="1.5" stroke-linecap="round"/>`)
    const vus = iso.segments.map((g) => P((g[0] + g[2]) / 2, (g[1] + g[3]) / 2)).filter(([X, Y]) => X > 40 && X < l - 40 && Y > 40 && Y < h - 40)
    const m = vus[Math.floor(vus.length / 2)]
    if (m) s.push(`<text x="${f1(m[0])}" y="${f1(m[1] + 4)}" text-anchor="middle" font-size="11" fill="#0b4f8a" font-weight="600" paint-order="stroke" stroke="#ffffff" stroke-width="3.5">${String(iso.niveau).replace('.', ',')}</text>`)
  }

  const places = o.points.map((p) => ({ p, c: P(p.x, p.y) })).filter(({ c: [X, Y] }) => X > -20 && X < l + 20 && Y > -20 && Y < h + 20)
  const par = new Map(o.vignettes.map((v) => [v.cle, v]))
  // Leader lines first, under the points and the charts.
  for (const { p, c } of places) {
    const d = o.decalages[p.cle]
    const v = par.get(p.cle)
    if (!v || !d) continue
    const dy = d.dy + (v.centre ?? v.h / 2) - v.h / 2
    if (Math.hypot(d.dx, dy) > 1) {
      const xy = `x1="${f1(c[0])}" y1="${f1(c[1])}" x2="${f1(c[0] + d.dx)}" y2="${f1(c[1] + dy)}"`
      s.push(`<line ${xy} stroke="#ffffff" stroke-width="3.4" stroke-opacity="0.8"/><line ${xy} stroke="${ENCRE}" stroke-width="1.1"/>`)
    }
  }
  for (const { p, c } of places) {
    s.push(`<circle cx="${f1(c[0])}" cy="${f1(c[1])}" r="4.4" fill="${ENCRE}" stroke="#ffffff" stroke-width="1.6"><title>${echapper(p.nom)}</title></circle>`)
    if (!par.has(p.cle)) s.push(`<text x="${f1(c[0] + 8)}" y="${f1(c[1] + 4)}" font-size="11" fill="${ENCRE}" paint-order="stroke" stroke="#ffffff" stroke-width="3.2">${echapper(p.nom)}</text>`)
  }
  for (const { p, c } of places) {
    const v = par.get(p.cle)
    if (!v) continue
    const d = o.decalages[p.cle] ?? { dx: 0, dy: 0 }
    s.push(`<g data-vignette="${echapper(p.cle)}" transform="translate(${f1(c[0] + d.dx - v.l / 2)} ${f1(c[1] + d.dy - v.h / 2)})">${v.svg}</g>`)
  }

  // The sheet's own boxes, over everything.
  const b = cartouches(o)
  const cadre = (x: Boite) => `<rect x="${f1(x.x)}" y="${f1(x.y)}" width="${f1(x.l)}" height="${f1(x.h)}" rx="3" fill="#ffffff" fill-opacity="0.93" stroke="#8a9693" stroke-width="0.8"/>`
  if (b.titre) {
    s.push(cadre(b.titre))
    let y = b.titre.y + 24
    for (const t of couper(o.titre, 52)) {
      s.push(`<text x="${b.titre.x + 12}" y="${y}" font-size="19" font-weight="700" fill="${ENCRE}">${echapper(t)}</text>`)
      y += 23
    }
    y -= 3
    for (const t of couper(o.sousTitre, 74)) {
      s.push(`<text x="${b.titre.x + 12}" y="${y}" font-size="12.5" fill="${GRIS}">${echapper(t)}</text>`)
      y += 16
    }
  }
  if (b.legende) {
    s.push(cadre(b.legende), `<g transform="translate(${b.legende.x + 12} ${f1(b.legende.y)})">`)
    lignesLegende(o.legende).forEach(({ ligne, texte, tete }, i) => {
      const y = 21 + i * 17
      if (tete) s.push(symbole(ligne, y))
      s.push(`<text x="${ligne.type === 'texte' ? 0 : 34}" y="${y}" font-size="${CORPS}" ${ligne.type === 'texte' && ligne.gras ? 'font-weight="700"' : ''} fill="${ENCRE}">${echapper(texte)}</text>`)
    })
    s.push('</g>')
  }
  if (b.nord) {
    const [x, y] = [b.nord.x + b.nord.l / 2, b.nord.y + 54]
    s.push(
      cadre(b.nord),
      `<g transform="translate(${f1(x)} ${f1(y)})"><path d="M-25 0H25M0 27V-25" stroke="${ENCRE}" stroke-width="1.6"/><path d="M0 -32L-7 -11L0 -16Z" fill="${ENCRE}"/><path d="M0 -32L7 -11L0 -16Z" fill="#ffffff" stroke="${ENCRE}" stroke-width="1"/><text x="0" y="-36" text-anchor="middle" font-size="14" font-weight="700" fill="${ENCRE}">N</text></g>`,
    )
  }
  if (b.echelle) {
    const m = longueurEchelle(o.vue.mpp)
    const w = m / o.vue.mpp
    const [x, y] = [b.echelle.x + 14, b.echelle.y + 24]
    s.push(cadre(b.echelle), `<rect x="${x}" y="${y}" width="${f1(w / 2)}" height="6" fill="${ENCRE}"/><rect x="${f1(x + w / 2)}" y="${y}" width="${f1(w / 2)}" height="6" fill="#ffffff" stroke="${ENCRE}" stroke-width="0.9"/>`)
    const unite = m >= 1000 ? [m / 1000, 'km'] : [m, 'm']
    s.push(`<text x="${x}" y="${y - 5}" font-size="11" fill="${ENCRE}">0</text><text x="${f1(x + w)}" y="${y - 5}" text-anchor="middle" font-size="11" fill="${ENCRE}">${nombre(unite[0] as number)} ${unite[1]}</text>`)
    s.push(`<text x="${x}" y="${y + 19}" font-size="11" fill="${GRIS}">1/${Math.round(denominateur(o.vue)).toLocaleString('fr-FR')} (imprimé en A4)</text>`)
  }
  const sources = [o.georef ? 'Lambert 93 (nord de la grille)' : 'Coordonnées locales, non géoréférencées', ...o.sources].join(' · ')
  s.push(`<rect x="0" y="${h - 18}" width="${l}" height="18" fill="#ffffff" fill-opacity="0.9"/><text x="14" y="${h - 5.5}" font-size="10" fill="${GRIS}">${echapper(sources)}</text>`)
  s.push(`<rect x="0.5" y="0.5" width="${l - 1}" height="${h - 1}" fill="none" stroke="${ENCRE}"/>`)
  return s.join('')
}

export interface ImageCarte {
  href: string
  opacite: number
  emprise: Emprise
}

/** An image of a public map placed on the sheet. */
export function cadreImage(e: Emprise, v: Vue, f: Format): Boite {
  const [x, y] = versFeuille(v, f, e.xmin, e.ymax)
  return { x, y, l: (e.xmax - e.xmin) / v.mpp, h: (e.ymax - e.ymin) / v.mpp }
}

/** The whole map as a stand-alone file, its size in millimetres. */
export function carteSvg(o: OptionsCarte, images: ImageCarte[]): string {
  const { l, h } = FORMATS[o.format]
  const im = images
    .map((i) => {
      const b = cadreImage(i.emprise, o.vue, o.format)
      return `<image href="${echapper(i.href)}" x="${f1(b.x)}" y="${f1(b.y)}" width="${f1(b.l)}" height="${f1(b.h)}" preserveAspectRatio="none" opacity="${i.opacite}"/>`
    })
    .join('')
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${l} ${h}" width="${l / 4}mm" height="${h / 4}mm" ${POLICE}><rect width="${l}" height="${h}" fill="#ffffff"/>${im}${contenuSvg(o)}</svg>`
}
