/**
 * Mass balance of a soil pollution and theoretical cut-off, after the
 * méthodologie nationale de gestion des sites et sols pollués (avril 2017),
 * § 3.2.1:
 *
 * - c) the concentrations mapped slice by slice of depth (« entre 0 et 1 m,
 *   entre 1 et 2 m… »): Thiessen polygons — each borehole stands for the
 *   ground closer to it than to any other, the deterministic « plus proche
 *   voisin » method the methodology names — or, to check that the methods
 *   converge, inverse distance or kriging on a grid;
 * - d) the volume of soil of each range of concentrations, times the soil
 *   density and its concentration, gives the mass of pollutant; the table
 *   of the volumes and masses by range (methodology, tableau 7) and the
 *   cumulative curve of the mass against the volume (Pareto) show which
 *   volume holds most of the mass: above the theoretical cut-off, the share
 *   of the mass is well above the share of the volume.
 *
 * Within a slice, a borehole's concentration is the mean of its samples
 * weighted by the thickness they share with the slice (or their maximum);
 * its route, the most constraining of its samples' (filieres.ts). A
 * borehole stands for its cell up to `portee` metres: beyond, the ground is
 * not characterised and left out. Depths are below the ground at each
 * borehole.
 *
 * Masses in kilograms: concentration (mg/kg MS) × volume (m³) × dry density
 * (t/m³) × 10⁻³. Pure.
 */

import { facteurUnite } from '../resultats/guides.ts'
import { interpoler } from '../modele3d/krigeage.ts'
import { espacementMedian, idw } from '../modele3d/interpolation.ts'
import type { Modele } from '../modele3d/modele.ts'
import type { ParametreSol } from '../modele3d/types.ts'
import { arrondiLisible } from './distribution.ts'
import { filiereCommune, ORDRE_FILIERES, type ClassementEchantillon, type Filiere } from './filieres.ts'
import { aireEmprise, dansEmprise, empriseDe, enveloppeElargie, thiessen, type Anneau, type Emprise, type Pt } from './geometrie.ts'

export type Methode = 'thiessen' | 'idw' | 'krigeage'

export const LIBELLES_METHODE: Record<Methode, string> = {
  thiessen: 'Polygones de Thiessen (plus proche voisin)',
  idw: 'Inverse des distances (puissance 2)',
  krigeage: 'Krigeage ordinaire (tendance plane)',
}

/** How a result under the LQ enters the balance. */
export type NonDetecte = 'zero' | 'demi' | 'lq'

export const LIBELLES_NON_DETECTE: Record<NonDetecte, string> = {
  zero: 'zéro',
  demi: 'la moitié de la LQ',
  lq: 'la LQ',
}

export type Agregation = 'moyenne' | 'max'

export interface Reglages {
  /** Key of the soil parameter followed (the indicator of the pollution). */
  parametre: string | null
  /** Bounds of the depth slices below the ground, ascending (m); empty: one metre each down to the deepest sample. */
  tranches: number[]
  methode: Methode
  /** Reach of a borehole (m); null: the median spacing of the boreholes. */
  portee: number | null
  agregation: Agregation
  nonDetecte: NonDetecte
  /** Dry density for the mass of pollutant (t/m³). */
  densiteSeche: number
  /** In-place density for the tonnages to dispose of (t/m³). */
  densiteHumide: number
  /** Around the boreholes when the site has no parcels (m); null: half the median spacing. */
  marge: number | null
  /** Theoretical cut-off chosen (mg/kg MS). */
  seuil: number | null
  /** Bounds of the concentration ranges of the table; null: proposed. */
  bornes: number[] | null
  /** Local ratio % mass / % volume above which the soil is « concentrated » (the methodology's example: 2). */
  ratio: number
}

export const REGLAGES_DEFAUT: Reglages = {
  parametre: null,
  tranches: [],
  methode: 'thiessen',
  portee: null,
  agregation: 'moyenne',
  nonDetecte: 'demi',
  densiteSeche: 1.6,
  densiteHumide: 1.8,
  marge: null,
  seuil: null,
  bornes: null,
  ratio: 2,
}

// ---- Samples ------------------------------------------------------------------------------

export interface EchantillonIndicateur {
  cle: string
  forage: string
  id: string
  /** Local coordinates of the borehole (m). */
  x: number
  y: number
  de: number
  a: number
  /** mg/kg MS, a result under the LQ replaced as chosen. */
  valeur: number
  /** As measured (the LQ when `inferieur`), mg/kg MS. */
  mesure: number
  inferieur: boolean
  brut: string
}

export interface LectureIndicateur {
  echantillons: EchantillonIndicateur[]
  /** Boreholes with results but no coordinates. */
  sansCoordonnees: string[]
  /** The parameter's unit cannot be brought to mg/kg. */
  uniteInconnue: boolean
}

/** Every sample of the indicator, in mg/kg MS. */
export function echantillonsIndicateur(m: Pick<Modele, 'points'>, p: ParametreSol, nd: NonDetecte): LectureIndicateur {
  const f = facteurUnite(p.unite, 'mg/kg')
  if (f === null) return { echantillons: [], sansCoordonnees: [], uniteInconnue: true }
  const echantillons: EchantillonIndicateur[] = []
  const sansCoordonnees = new Set<string>()
  for (const pt of m.points)
    for (const e of pt.forage?.echantillons ?? []) {
      const r = e.resultats[p.cle]
      if (!r || r.valeur === null) continue
      if (!pt.place) {
        sansCoordonnees.add(pt.nom)
        continue
      }
      const mesure = r.valeur * f
      const valeur = r.inferieur ? (nd === 'zero' ? 0 : nd === 'demi' ? mesure / 2 : mesure) : mesure
      echantillons.push({ cle: pt.cle, forage: pt.nom, id: e.id, x: pt.x, y: pt.y, de: e.de, a: e.a, valeur, mesure, inferieur: r.inferieur, brut: r.brut })
    }
  return { echantillons, sansCoordonnees: [...sansCoordonnees], uniteInconnue: false }
}

// ---- Boreholes within a slice -------------------------------------------------------------

export interface Maille {
  tranche: number
  cle: string
  forage: string
  x: number
  y: number
  valeur: number
  echantillons: string[]
  filiere: Filiere
  /** The route rests on complete ISDI packs. */
  complet: boolean
}

/** Thickness shared by a sample and a slice; a sample at one depth counts when it falls in the slice. */
function recouvrement(de: number, a: number, haut: number, bas: number): number {
  if (a <= de) return de >= haut && de < bas ? 0.01 : 0
  return Math.max(0, Math.min(a, bas) - Math.max(de, haut))
}

/** A route by sample: its borehole, depths and route. */
export interface RouteEchantillon {
  cle: string
  de: number
  a: number
  filiere: Filiere
  complet: boolean
}

export function routesDe(classements: ClassementEchantillon[] | null, m: Pick<Modele, 'points'>): RouteEchantillon[] {
  if (!classements) return []
  const prof = new Map(m.points.flatMap((p) => (p.forage?.echantillons ?? []).map((e) => [`${p.cle}\u0001${e.id}`, e] as const)))
  return classements.flatMap((c) => {
    const e = prof.get(`${c.cle}\u0001${c.echantillon}`)
    return e ? [{ cle: c.cle, de: e.de, a: e.a, filiere: c.filiere, complet: c.complet }] : []
  })
}

/** Each sampled borehole in each slice, with its concentration and route. */
export function mailles(echantillons: EchantillonIndicateur[], tranches: number[], agregation: Agregation, routes: RouteEchantillon[] = []): Maille[] {
  const parForage = new Map<string, EchantillonIndicateur[]>()
  for (const e of echantillons) parForage.set(e.cle, [...(parForage.get(e.cle) ?? []), e])
  const liste: Maille[] = []
  for (let t = 0; t + 1 < tranches.length; t++) {
    const [haut, bas] = [tranches[t], tranches[t + 1]]
    for (const [cle, es] of parForage) {
      const dedans = es.map((e) => ({ e, w: recouvrement(e.de, e.a, haut, bas) })).filter((x) => x.w > 0)
      if (!dedans.length) continue
      const valeur =
        agregation === 'max' ? Math.max(...dedans.map((x) => x.e.valeur)) : dedans.reduce((s, x) => s + x.w * x.e.valeur, 0) / dedans.reduce((s, x) => s + x.w, 0)
      const rs = routes.filter((r) => r.cle === cle && recouvrement(r.de, r.a, haut, bas) > 0)
      liste.push({
        tranche: t,
        cle,
        forage: es[0].forage,
        x: es[0].x,
        y: es[0].y,
        valeur,
        echantillons: dedans.map((x) => x.e.id),
        filiere: filiereCommune(rs.map((r) => r.filiere)),
        complet: rs.length > 0 && rs.every((r) => r.complet),
      })
    }
  }
  return liste
}

// ---- Extent -------------------------------------------------------------------------------

export interface Cadre {
  emprise: Emprise
  /** Rings drawn as the site's outline. */
  contour: Anneau[]
  origine: 'parcelles' | 'forages'
  portee: number
  marge: number
  espacement: number
}

/** Where the soil is counted: the site's parcels, else the boreholes' hull widened by a margin. */
export function cadre(m: Pick<Modele, 'parcelles'>, echantillons: EchantillonIndicateur[], r: Pick<Reglages, 'portee' | 'marge'>): Cadre {
  const sondages: Pt[] = [...new Map(echantillons.map((e) => [e.cle, [e.x, e.y] as Pt])).values()]
  const espacement = espacementMedian(sondages.map(([x, y]) => ({ x, y }))) || 10
  const portee = r.portee && r.portee > 0 ? r.portee : Math.max(2, espacement)
  const marge = r.marge !== null && r.marge >= 0 ? r.marge : espacement / 2
  if (m.parcelles?.length) return { emprise: empriseDe(m.parcelles), contour: m.parcelles, origine: 'parcelles', portee, marge, espacement }
  const contour = enveloppeElargie(sondages, marge)
  return { emprise: empriseDe([contour]), contour: [contour], origine: 'forages', portee, marge, espacement }
}

// ---- Blocks -------------------------------------------------------------------------------

export interface Bloc {
  tranche: number
  /** Index in the boreholes of the slices (mailles): its own, or the nearest. */
  maille: number
  aire: number
  volume: number
  valeur: number
  filiere: Filiere
  /** A Thiessen cell, or a square of the grid. */
  forme: { emprise: Emprise } | { x: number; y: number; cote: number }
}

/** Boreholes at the same place (a centimetre) merged: one site, its mean concentration. */
function sitesDe(ms: { m: Maille; i: number }[]): { x: number; y: number; valeur: number; i: number; membres: number[] }[] {
  const groupes = new Map<string, { m: Maille; i: number }[]>()
  for (const x of ms) {
    const k = `${Math.round(x.m.x * 100)},${Math.round(x.m.y * 100)}`
    groupes.set(k, [...(groupes.get(k) ?? []), x])
  }
  return [...groupes.values()].map((g) => ({ x: g[0].m.x, y: g[0].m.y, valeur: g.reduce((s, x) => s + x.m.valeur, 0) / g.length, i: g[0].i, membres: g.map((x) => x.i) }))
}

export function blocs(liste: Maille[], tranches: number[], c: Cadre, methode: Methode): Bloc[] {
  const sortie: Bloc[] = []
  const aireTotale = aireEmprise(c.emprise)
  for (let t = 0; t + 1 < tranches.length; t++) {
    const epaisseur = tranches[t + 1] - tranches[t]
    const sites = sitesDe(liste.map((m, i) => ({ m, i })).filter((x) => x.m.tranche === t))
    if (!sites.length || epaisseur <= 0) continue
    if (methode === 'thiessen') {
      const cellules = thiessen(
        sites.map((s) => [s.x, s.y] as Pt),
        c.emprise,
        c.portee,
      )
      for (const cel of cellules) {
        if (cel.aire <= 1e-6) continue
        const s = sites[cel.site]
        sortie.push({
          tranche: t,
          maille: s.i,
          aire: cel.aire,
          volume: cel.aire * epaisseur,
          valeur: s.valeur,
          filiere: filiereCommune(s.membres.map((i) => liste[i].filiere)),
          forme: { emprise: cel.emprise },
        })
      }
      continue
    }
    // A grid of about 6 000 cells over the extent, each cell at the centre of its square.
    const xs = c.emprise.anneaux.flatMap((r) => r.anneau.map((p) => p[0]))
    const ys = c.emprise.anneaux.flatMap((r) => r.anneau.map((p) => p[1]))
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
    const cote = Math.max(0.25, Math.sqrt(Math.max(aireTotale, 1) / 6000))
    const points = sites.map((s) => ({ x: s.x, y: s.y, v: s.valeur }))
    const krige = methode === 'krigeage' && points.length >= 3 ? interpoler(points, 'krigeage', false) : null
    const estimer = (x: number, y: number) => (krige ? krige.estimer(x, y).v : idw(points, x, y, 2))
    const portee2 = c.portee * c.portee
    for (let y = y0 + cote / 2; y < y1; y += cote)
      for (let x = x0 + cote / 2; x < x1; x += cote) {
        if (!dansEmprise(c.emprise, x, y)) continue
        let proche = -1
        let d2 = Number.POSITIVE_INFINITY
        for (let k = 0; k < sites.length; k++) {
          const d = (sites[k].x - x) ** 2 + (sites[k].y - y) ** 2
          if (d < d2) [d2, proche] = [d, k]
        }
        if (d2 > portee2) continue
        const s = sites[proche]
        sortie.push({
          tranche: t,
          maille: s.i,
          aire: cote * cote,
          volume: cote * cote * epaisseur,
          valeur: Math.max(0, estimer(x, y)),
          filiere: filiereCommune(s.membres.map((i) => liste[i].filiere)),
          forme: { x, y, cote },
        })
      }
  }
  return sortie
}

// ---- Mass balance -------------------------------------------------------------------------

/** kg of pollutant in a volume (m³) at a concentration (mg/kg MS). */
export const masseKg = (volume: number, valeur: number, densiteSeche: number) => volume * densiteSeche * valeur * 1e-3

export interface PointPareto {
  /** Concentration at this point of the curve (blocks sorted by decreasing concentration). */
  valeur: number
  /** Cumulative shares of the volume and of the mass, from the most concentrated (0–1). */
  volume: number
  masse: number
}

export interface LigneClasse {
  de: number
  /** Upper bound; null for the last range. */
  a: number | null
  volume: number
  masse: number
  partVolume: number
  partMasse: number
  /** From this range up to the most concentrated, as in the methodology's table 7. */
  volumeCumule: number
  masseCumulee: number
  partVolumeCumulee: number
  partMasseCumulee: number
  /** % mass / % volume of the range. */
  rapport: number | null
}

export interface Bilan {
  volume: number
  masse: number
  /** Concentration averaged over the volume (mg/kg MS). */
  moyenne: number
  courbe: PointPareto[]
  classes: LigneClasse[]
}

export function bilan(liste: Bloc[], bornes: number[], densiteSeche: number): Bilan {
  const tries = [...liste].sort((a, b) => b.valeur - a.valeur)
  const volume = tries.reduce((s, b) => s + b.volume, 0)
  const masse = tries.reduce((s, b) => s + masseKg(b.volume, b.valeur, densiteSeche), 0)
  const courbe: PointPareto[] = [{ valeur: tries[0]?.valeur ?? 0, volume: 0, masse: 0 }]
  let v = 0
  let mm = 0
  for (const b of tries) {
    v += b.volume
    mm += masseKg(b.volume, b.valeur, densiteSeche)
    courbe.push({ valeur: b.valeur, volume: volume ? v / volume : 0, masse: masse ? mm / masse : 0 })
  }
  const bs = [...new Set([0, ...bornes.filter((b) => b > 0)])].sort((a, b) => a - b)
  const lignes = bs.map((de, i) => {
    const a = i + 1 < bs.length ? bs[i + 1] : null
    const dans = liste.filter((b) => b.valeur >= de && (a === null || b.valeur < a))
    const vol = dans.reduce((s, b) => s + b.volume, 0)
    const ma = dans.reduce((s, b) => s + masseKg(b.volume, b.valeur, densiteSeche), 0)
    return { de, a, volume: vol, masse: ma }
  })
  const classes: LigneClasse[] = []
  let vc = 0
  let mc = 0
  for (let i = lignes.length - 1; i >= 0; i--) {
    const l = lignes[i]
    vc += l.volume
    mc += l.masse
    const partVolume = volume ? l.volume / volume : 0
    const partMasse = masse ? l.masse / masse : 0
    classes.unshift({
      ...l,
      partVolume,
      partMasse,
      volumeCumule: vc,
      masseCumulee: mc,
      partVolumeCumulee: volume ? vc / volume : 0,
      partMasseCumulee: masse ? mc / masse : 0,
      rapport: partVolume > 0 ? partMasse / partVolume : null,
    })
  }
  return { volume, masse, moyenne: volume ? tries.reduce((s, b) => s + b.volume * b.valeur, 0) / volume : 0, courbe, classes }
}

/** At most n points of the curve, evenly spread along the volume, its ends kept. */
export function alleger(courbe: PointPareto[], n = 300): PointPareto[] {
  if (courbe.length <= n) return courbe
  const sortie: PointPareto[] = [courbe[0]]
  let suivant = 1 / (n - 1)
  for (const p of courbe.slice(1, -1))
    if (p.volume >= suivant) {
      sortie.push(p)
      suivant += 1 / (n - 1)
    }
  sortie.push(courbe[courbe.length - 1])
  return sortie
}

export interface Zone {
  seuil: number
  volume: number
  masse: number
  partVolume: number
  partMasse: number
  /** % mass / % volume of the zone. */
  rapport: number | null
  parTranche: { volume: number; masse: number }[]
}

/** The soil at or above a cut-off: the concentrated pollution for that cut-off. */
export function zoneAuDessus(liste: Bloc[], seuil: number, densiteSeche: number, nTranches: number, total: Pick<Bilan, 'volume' | 'masse'>): Zone {
  const parTranche = Array.from({ length: nTranches }, () => ({ volume: 0, masse: 0 }))
  let volume = 0
  let masse = 0
  for (const b of liste) {
    if (b.valeur < seuil) continue
    const m = masseKg(b.volume, b.valeur, densiteSeche)
    volume += b.volume
    masse += m
    if (parTranche[b.tranche]) {
      parTranche[b.tranche].volume += b.volume
      parTranche[b.tranche].masse += m
    }
  }
  const partVolume = total.volume ? volume / total.volume : 0
  const partMasse = total.masse ? masse / total.masse : 0
  return { seuil, volume, masse, partVolume, partMasse, rapport: partVolume > 0 ? partMasse / partVolume : null, parTranche }
}

export interface SeuilPropose {
  id: string
  libelle: string
  /** Rounded to a readable value; the exact one beside. */
  valeur: number
  exact: number
  detail: string
}

/**
 * Cut-offs to choose from. Along the Pareto curve the slope is the local
 * ratio of the shares, d(%mass)/d(%volume) = C / C̄ (C̄ the concentration
 * averaged over the volume): above C̄ each cubic metre holds more than its
 * share of the mass, and the curve is farthest from the diagonal there;
 * above r·C̄ it holds r times its share. The 80 % of the mass is the usual
 * Pareto reference; the breaks of the distribution come from § 3.2.1.b.
 */
export function seuilsProposes(b: Bilan, ratio: number, ruptures: number[]): SeuilPropose[] {
  const s: SeuilPropose[] = []
  if (b.moyenne > 0) {
    s.push({
      id: 'coude',
      libelle: 'Coude de la courbe de Pareto',
      valeur: arrondiLisible(b.moyenne),
      exact: b.moyenne,
      detail: 'concentration moyenne des terres : au-delà, chaque m³ porte plus que sa part de la masse (point le plus éloigné de la diagonale)',
    })
    if (ratio > 1)
      s.push({
        id: 'ratio',
        libelle: `Rapport % masse / % volume ≥ ${String(ratio).replace('.', ',')}`,
        valeur: arrondiLisible(ratio * b.moyenne),
        exact: ratio * b.moyenne,
        detail: `chaque m³ au-delà porte ${String(ratio).replace('.', ',')} fois sa part de la masse (rapport « supérieur à 2 » de l’exemple de la méthodologie, § 3.2.1.d)`,
      })
  }
  const p80 = b.courbe.find((p) => p.masse >= 0.8)
  if (p80 && b.masse > 0)
    s.push({
      id: 'pareto80',
      libelle: '80 % de la masse',
      valeur: arrondiLisible(p80.valeur),
      exact: p80.valeur,
      detail: `80 % de la masse dans ${Math.round(p80.volume * 100)} % du volume (repère du principe de Pareto, 80/20)`,
    })
  ruptures.forEach((r, i) =>
    s.push({
      id: `rupture${i + 1}`,
      libelle: `Rupture de pente ${ruptures.length > 1 ? i + 1 : ''}`.trim(),
      valeur: r,
      exact: r,
      detail: 'distribution des concentrations (méthodologie, § 3.2.1.b) : limite entre deux gammes de concentrations',
    }),
  )
  return s
}

// ---- Volumes by slice and route -----------------------------------------------------------

export interface LigneTranche {
  tranche: number
  de: number
  a: number
  volume: number
  parFiliere: Record<Filiere, number>
}

/** Volumes by depth slice and route; within the zone at or above the cut-off when given. */
export function volumesParTranche(liste: Bloc[], tranches: number[], seuil: number | null): LigneTranche[] {
  return tranches.slice(0, -1).map((de, t) => {
    const parFiliere = Object.fromEntries(ORDRE_FILIERES.map((f) => [f, 0])) as Record<Filiere, number>
    let volume = 0
    for (const b of liste) {
      if (b.tranche !== t || (seuil !== null && b.valeur < seuil)) continue
      volume += b.volume
      parFiliere[b.filiere] += b.volume
    }
    return { tranche: t, de, a: tranches[t + 1], volume, parFiliere }
  })
}

/** Bounds of the slices read from a list ("0 ; 0,5 ; 1 ; 2"): ascending, non-negative, two at least. */
export function lireTranches(texte: string): number[] | null {
  const v = [...new Set(texte.split(/[;\s]+|,(?=\s)/).map((s) => Number(s.trim().replace(',', '.'))).filter((x) => Number.isFinite(x) && x >= 0 && x < 100))].sort((a, b) => a - b)
  return v.length >= 2 ? v : null
}
