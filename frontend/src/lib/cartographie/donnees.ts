/**
 * What the 2D results map draws: for one matrix, the points with their
 * coordinates, the campaigns, the parameters with their comparison value,
 * and one measurement per point, parameter and campaign.
 *
 * Read from the sources put together by the 3D model (assemblage.ts), so
 * that both tools show the same wells and the same values. Pure.
 */

import type { Donnees } from '../modele3d/assemblage.ts'
import { detecterSysteme, versLambert93 } from '../modele3d/coordonnees.ts'
import type { ParametreSol, ValeurSol } from '../modele3d/types.ts'
import { facteurUnite, legendeGuides, valeurGuideEn, type OptionsGuides } from '../resultats/guides.ts'
import { rangDegradation } from '../resultats/cohv.ts'
import { reference } from '../suivi/analyse.ts'
import { formatDate, moisAnnee } from '../suivi/dates.ts'

export type MatriceCarto = 'eau' | 'sol' | 'gaz'
export const LIBELLES_MATRICE_CARTO: Record<MatriceCarto, string> = { eau: 'Eaux souterraines', sol: 'Sols', gaz: 'Gaz du sol' }

export interface PointCarto {
  cle: string
  nom: string
  /** Lambert 93, or the files' own grid when `georef` is false. */
  x: number
  y: number
}

export interface CampagneCarto {
  id: string
  /** ISO date; '' when unknown (soils without a sampling date). */
  date: string
  libelle: string
}

export interface ParametreCarto {
  cle: string
  nom: string
  famille: string
  unite: string
  /** A family sum (lab's or computed): holds compounds that may be chosen beside it. */
  somme: boolean
  /** A concentration: its axis starts at zero, and it can be a slice of a pie. */
  concentration: boolean
  reference: { valeur: number; source: string } | null
  /** Quantified measurements. */
  quantifies: number
}

export interface MesureCarto {
  point: string
  parametre: string
  campagne: string
  date: string
  /** The LQ itself when `inferieur`. */
  valeur: number
  inferieur: boolean
  /** Soils: the depths the value comes from. */
  detail?: string
}

export interface JeuCarto {
  matrice: MatriceCarto
  points: PointCarto[]
  /** Sampled points with no coordinates: not on the map. */
  sansCoordonnees: string[]
  campagnes: CampagneCarto[]
  parametres: ParametreCarto[]
  mesures: MesureCarto[]
}

export interface DonneesCarto {
  georef: boolean
  jeux: Partial<Record<MatriceCarto, JeuCarto>>
}

/** Water level as a parameter of the map. */
export const PARAMETRE_NIVEAU = 'nappe:charge'

/** Coordinates of every named point: the dossier's points first, then the monitoring's, then the logs'. */
export function positions(d: Donnees): { georef: boolean; lieux: Map<string, [number, number]> } {
  const l93 = new Map<string, [number, number]>()
  const locaux = new Map<string, [number, number]>()
  for (const p of d.pointsDossier) l93.set(p.cle, [p.x93, p.y93])
  const groupes = [(d.base?.ouvrages ?? []).map((o) => ({ cle: o.cle, x: o.x, y: o.y })), d.forages.map((f) => ({ cle: f.cle, x: f.x, y: f.y }))]
  for (const g of groupes) {
    const places = g.filter((p): p is { cle: string; x: number; y: number } => p.x !== null && p.y !== null)
    const { systeme, inverse } = detecterSysteme(places)
    for (const p of places) {
      const [x, y] = inverse ? [p.y, p.x] : [p.x, p.y]
      const c = versLambert93(systeme, x, y)
      const cible = c ? l93 : locaux
      if (!cible.has(p.cle)) cible.set(p.cle, c ?? [x, y])
    }
  }
  // Local coordinates cannot be mixed with georeferenced ones: used only when there is nothing else.
  return l93.size ? { georef: true, lieux: l93 } : { georef: false, lieux: locaux }
}

/** Of two results of one point, parameter and campaign, the one kept: the highest quantified, else the highest LQ. */
const plusFort = (a: MesureCarto, b: MesureCarto) => (a.inferieur !== b.inferieur ? (a.inferieur ? b : a) : b.valeur > a.valeur ? b : a)

class Collecte {
  mesures = new Map<string, MesureCarto>()
  noms = new Map<string, string>()
  ajouter(m: MesureCarto, nom: string) {
    if (!Number.isFinite(m.valeur)) return
    const k = `${m.point}|${m.parametre}|${m.campagne}`
    const deja = this.mesures.get(k)
    this.mesures.set(k, deja ? plusFort(deja, m) : m)
    if (!this.noms.has(m.point)) this.noms.set(m.point, nom)
  }
  jeu(matrice: MatriceCarto, lieux: Map<string, [number, number]>, campagnes: CampagneCarto[], parametres: Omit<ParametreCarto, 'quantifies'>[]): JeuCarto | null {
    if (!this.mesures.size) return null
    const mesures = [...this.mesures.values()].sort((a, b) => a.date.localeCompare(b.date))
    const quantifies = new Map<string, number>()
    for (const m of mesures) quantifies.set(m.parametre, (quantifies.get(m.parametre) ?? 0) + (m.inferieur ? 0 : 1))
    const vues = new Set(mesures.map((m) => m.campagne))
    const points: PointCarto[] = []
    const sansCoordonnees: string[] = []
    for (const [cle, nom] of [...this.noms].sort((a, b) => a[1].localeCompare(b[1], 'fr', { numeric: true }))) {
      const l = lieux.get(cle)
      if (l) points.push({ cle, nom, x: l[0], y: l[1] })
      else sansCoordonnees.push(nom)
    }
    return {
      matrice,
      points,
      sansCoordonnees,
      campagnes: campagnes.filter((c) => vues.has(c.id)).sort((a, b) => a.date.localeCompare(b.date)),
      parametres: parametres.filter((p) => quantifies.has(p.cle)).map((p) => ({ ...p, quantifies: quantifies.get(p.cle)! })),
      mesures,
    }
  }
}

/** The table's code of a comparison value ("(b)") as a short reference that reads on a figure. */
function sourceCourte(matrice: 'eau' | 'sol' | 'air', options: OptionsGuides) {
  const codes = new Map(legendeGuides(matrice, options).sources.map((s) => [s.code, s.libelle]))
  return (code: string) => {
    const l = codes.get(code)
    if (!l) return code
    const arrete = l.match(/^Arrêté du \S+ \S+ \d{4}/)?.[0]
    return arrete ?? (/world health/i.test(l) ? 'OMS' : l.length <= 45 ? l : `${l.slice(0, 44).replace(/\s+\S*$/, '')}…`)
  }
}

/** Soils and soil gas have no campaign of their own: one per month of sampling. */
function campagneDuMois(date: string): CampagneCarto {
  return date ? { id: date.slice(0, 7), date: `${date.slice(0, 7)}-01`, libelle: moisAnnee(date) } : { id: 'sans-date', date: '', libelle: 'Sans date' }
}

const parametreSol = (matrice: 'sol' | 'air', options: OptionsGuides, source: (code: string) => string) => (p: ParametreSol): Omit<ParametreCarto, 'quantifies'> => {
  const g = valeurGuideEn(matrice, { cle: p.cle, famille: p.famille, nom: p.nom, cas: p.cas, unite: p.unite, versMicrogrammes: 1, somme: false }, options, p.unite)
  return { cle: p.cle, nom: p.nom, famille: p.famille, unite: p.unite, somme: /^(somme|total|indice)/i.test(p.nom), concentration: /g\s*\//i.test(p.unite), reference: g ? { valeur: g.valeur, source: source(g.source) } : null }
}

export function donneesCarto(d: Donnees, options: OptionsGuides): DonneesCarto {
  const { georef, lieux } = positions(d)
  const jeux: DonneesCarto['jeux'] = {}

  if (d.base) {
    const b = d.base
    const source = sourceCourte('eau', options)
    const c = new Collecte()
    const ouvrages = new Map(b.ouvrages.filter((o) => !o.exclu).map((o) => [o.cle, o.nom]))
    for (const r of b.resultats) {
      const nom = ouvrages.get(r.ouvrage)
      if (nom === undefined || r.exclu) continue
      c.ajouter({ point: r.ouvrage, parametre: r.compose, campagne: r.campagne, date: r.date, valeur: r.valeur, inferieur: r.inferieur }, nom)
    }
    for (const n of b.niveaux) {
      const nom = ouvrages.get(n.ouvrage)
      if (nom === undefined || n.charge === null || !n.campagne) continue
      c.ajouter({ point: n.ouvrage, parametre: PARAMETRE_NIVEAU, campagne: n.campagne, date: n.date, valeur: n.charge, inferieur: false }, nom)
    }
    const jeu = c.jeu(
      'eau',
      lieux,
      b.campagnes.map((x) => ({ id: x.id, date: x.date, libelle: `${formatDate(x.date)}${x.regime ? ` (${x.regime === 'HE' ? 'hautes eaux' : 'basses eaux'})` : ''}` })),
      [
        { cle: PARAMETRE_NIVEAU, nom: 'Niveau de la nappe', famille: 'Nappe', unite: 'm NGF', somme: false, concentration: false, reference: null },
        ...b.composes.map((x) => {
          const g = reference(x, d.corrections)
          return {
            cle: x.cle,
            nom: x.nom,
            famille: x.terrain ? 'Paramètres de terrain' : x.famille,
            unite: x.unite,
            somme: x.somme || x.calcule !== null,
            concentration: !x.terrain && /g\s*\//i.test(x.unite),
            reference: g ? { valeur: g.valeur, source: g.saisie ? 'valeur saisie dans Suivi temporel' : source(g.source) } : null,
          }
        }),
      ],
    )
    if (jeu) jeux.eau = jeu
  }

  const versJeu = (matrice: 'sol' | 'gaz', lignes: { cle: string; nom: string; date: string; detail?: string; resultats: Record<string, ValeurSol> }[], parametres: ParametreSol[]) => {
    const guide = matrice === 'sol' ? 'sol' : 'air'
    const c = new Collecte()
    const campagnes = new Map<string, CampagneCarto>()
    for (const l of lignes) {
      const k = campagneDuMois(l.date)
      campagnes.set(k.id, k)
      for (const [cle, v] of Object.entries(l.resultats))
        if (v.valeur !== null) c.ajouter({ point: l.cle, parametre: cle, campagne: k.id, date: l.date || k.date, valeur: v.valeur, inferieur: v.inferieur, ...(l.detail ? { detail: l.detail } : {}) }, l.nom)
    }
    const jeu = c.jeu(matrice, lieux, [...campagnes.values()], parametres.map(parametreSol(guide, options, sourceCourte(guide, options))))
    if (jeu) jeux[matrice] = jeu
  }
  const m = (x: number) => String(x).replace('.', ',')
  versJeu('sol', d.forages.flatMap((f) => f.echantillons.map((e) => ({ cle: f.cle, nom: f.nom, date: e.date || f.date, detail: `${m(e.de)}–${m(e.a)} m`, resultats: e.resultats }))), d.parametresSol)
  versJeu('gaz', [...d.gaz, ...(d.gazSansForage ?? [])], d.parametresGaz)
  return { georef, jeux }
}

// ---- What each point shows -----------------------------------------------------------------

/** Measurements of a parameter, by point, over the chosen campaigns (oldest first). */
export function series(jeu: JeuCarto, parametre: string, campagnes: Set<string>): Map<string, MesureCarto[]> {
  const m = new Map<string, MesureCarto[]>()
  for (const x of jeu.mesures) {
    if (x.parametre !== parametre || !campagnes.has(x.campagne) || !x.date) continue
    const l = m.get(x.point)
    if (l) l.push(x)
    else m.set(x.point, [x])
  }
  return m
}

/** The parameters that can share a vertical axis, brought to the unit of the first one, comparison values included. */
export function memeUnite(parametres: ParametreCarto[]): { parametre: ParametreCarto; facteur: number }[] {
  const f = facteursParts(parametres)
  return parametres.flatMap((p) => {
    const facteur = p === parametres[0] ? 1 : f.get(p.cle)
    return facteur ? [{ facteur, parametre: { ...p, unite: parametres[0].unite, reference: p.reference && { ...p.reference, valeur: p.reference.valeur * facteur } } }] : []
  })
}

/** Measurements of several parameters by point, in the unit of the first one, one parameter after the other. */
export function seriesReunies(jeu: JeuCarto, parametres: ParametreCarto[], campagnes: Set<string>): Map<string, MesureCarto[]> {
  const out = new Map<string, MesureCarto[]>()
  for (const { parametre, facteur } of memeUnite(parametres))
    for (const [point, l] of series(jeu, parametre.cle, campagnes)) out.set(point, [...(out.get(point) ?? []), ...(facteur === 1 ? l : l.map((m) => ({ ...m, valeur: m.valeur * facteur })))])
  return out
}

export type Agregat = 'derniere' | 'moyenne' | 'max'
export const LIBELLES_AGREGAT: Record<Agregat, string> = {
  derniere: 'Dernière campagne de chaque point',
  moyenne: 'Moyenne des campagnes',
  max: 'Maximum des campagnes',
}

export interface Part {
  parametre: string
  /** In the pie's unit; 0 when never quantified. */
  valeur: number
  quantifie: boolean
  depasse: boolean
}

export interface Camembert {
  parts: Part[]
  total: number
  /** Latest: the date shown ('' otherwise). */
  date: string
}

/** Factor to the pie's unit (the first slice's) of each chosen parameter; null: cannot be added to the others. */
export function facteursParts(parametres: ParametreCarto[]): Map<string, number | null> {
  const unite = parametres[0]?.unite ?? ''
  return new Map(parametres.map((p) => [p.cle, facteurUnite(p.unite, unite, p.nom)]))
}

/**
 * The slices of each point. Latest: one campaign per point, the most recent
 * where one of the parameters was analysed, so that the slices are of the
 * same day. A result below its LQ counts as zero.
 */
export function camemberts(jeu: JeuCarto, parametres: ParametreCarto[], campagnes: Set<string>, agregat: Agregat): Map<string, Camembert> {
  const facteurs = facteursParts(parametres)
  const retenus = parametres.filter((p) => facteurs.get(p.cle) !== null)
  const cles = new Set(retenus.map((p) => p.cle))
  const parPoint = new Map<string, MesureCarto[]>()
  for (const m of jeu.mesures) {
    if (!cles.has(m.parametre) || !campagnes.has(m.campagne)) continue
    const l = parPoint.get(m.point)
    if (l) l.push(m)
    else parPoint.set(m.point, [m])
  }
  const out = new Map<string, Camembert>()
  for (const [point, toutes] of parPoint) {
    const derniere = toutes[toutes.length - 1]
    const mesures = agregat === 'derniere' ? toutes.filter((m) => m.campagne === derniere.campagne) : toutes
    const parts: Part[] = []
    for (const p of retenus) {
      const siennes = mesures.filter((m) => m.parametre === p.cle)
      if (!siennes.length) continue
      const v = siennes.map((m) => (m.inferieur ? 0 : m.valeur))
      const brute = agregat === 'moyenne' ? v.reduce((a, b) => a + b, 0) / v.length : Math.max(...v)
      parts.push({ parametre: p.cle, valeur: brute * facteurs.get(p.cle)!, quantifie: brute > 0, depasse: !!p.reference && brute > p.reference.valeur })
    }
    out.set(point, { parts, total: parts.reduce((a, p) => a + p.valeur, 0), date: agregat === 'derniere' ? derniere.date : '' })
  }
  return out
}

/** Parameter shown at first: the one above its comparison value the most often, else quantified the most often. */
export function parametreParDefaut(jeu: JeuCarto): string | null {
  const c = jeu.parametres.filter((p) => p.concentration)
  const refs = new Map(c.map((p) => [p.cle, p.reference?.valeur ?? Infinity]))
  const n = new Map<string, number>()
  for (const m of jeu.mesures) if (!m.inferieur && m.valeur > (refs.get(m.parametre) ?? Infinity)) n.set(m.parametre, (n.get(m.parametre) ?? 0) + 1)
  return [...(c.length ? c : jeu.parametres)].sort((a, b) => (n.get(b.cle) ?? 0) - (n.get(a.cle) ?? 0) || b.quantifies - a.quantifies)[0]?.cle ?? null
}

/** Families that can fill a pie: two quantified compounds at least, their sums left out. */
export function famillesParts(jeu: JeuCarto): string[] {
  const n = new Map<string, number>()
  for (const p of jeu.parametres) if (p.concentration && !p.somme && p.quantifies) n.set(p.famille, (n.get(p.famille) ?? 0) + 1)
  return [...n].filter(([, k]) => k > 1).map(([f]) => f)
}

/** Parent compounds first, down to the last daughter products; the compounds of no chain after them, in their order. */
export const ordreDegradation = <T extends { nom: string }>(l: T[]): T[] =>
  l
    .map((p, i) => ({ p, i, r: rangDegradation(p.nom) ?? Infinity }))
    .sort((a, b) => (a.r === b.r ? a.i - b.i : a.r - b.r))
    .map((x) => x.p)

/** One year of a point's measurements; those not quantified count at their limit of quantification. */
export interface BoiteAnnee {
  annee: number
  mesures: MesureCarto[]
  min: number
  q1: number
  mediane: number
  q3: number
  max: number
}

/** The measurements of a point gathered by year, quartiles interpolated between the values. */
export function boitesParAnnee(mesures: MesureCarto[]): BoiteAnnee[] {
  const par = new Map<number, MesureCarto[]>()
  for (const m of mesures) {
    const a = Number(m.date.slice(0, 4))
    par.set(a, [...(par.get(a) ?? []), m])
  }
  return [...par]
    .sort((a, b) => a[0] - b[0])
    .map(([annee, l]) => {
      const v = l.map((m) => m.valeur).sort((a, b) => a - b)
      const q = (p: number) => {
        const i = (v.length - 1) * p
        return v[Math.floor(i)] + (v[Math.ceil(i)] - v[Math.floor(i)]) * (i % 1)
      }
      return { annee, mesures: l, min: v[0], q1: q(0.25), mediane: q(0.5), q3: q(0.75), max: v[v.length - 1] }
    })
}

export type GroupeAxe = 'fort' | 'faible'
/** Highest over lowest maximum from which one vertical axis flattens the lowest curves. */
const ECART_AXES = 4

/**
 * Points sharing a vertical axis: two groups, the highest levels and the
 * lower ones, cut where the curves of each fill their axis best. null: one
 * axis is enough (or, unless `forcer`, readable for all). The points never
 * quantified go with the lower ones and do not weigh on the cut.
 */
export function groupesAxe(series: Map<string, MesureCarto[]>, forcer: boolean): Map<string, GroupeAxe> | null {
  const maxima = [...series].map(([cle, l]) => ({ cle, max: Math.max(0, ...l.filter((m) => !m.inferieur).map((m) => m.valeur)) }))
  const q = maxima.filter((x) => x.max > 0).sort((a, b) => b.max - a.max)
  if (q.length < 2 || (!forcer && q[0].max / q[q.length - 1].max < ECART_AXES)) return null
  let seuil = 1
  let mieux = Infinity
  for (let i = 1; i < q.length; i++) {
    const cout = q.reduce((s, x, k) => s + Math.log((k < i ? q[0].max : q[i].max) / x.max), 0)
    if (cout < mieux) [mieux, seuil] = [cout, i]
  }
  const forts = new Set(q.slice(0, seuil).map((x) => x.cle))
  return new Map(maxima.map((x) => [x.cle, forts.has(x.cle) ? 'fort' : 'faible']))
}

/** The compounds of a family that weigh the most, `max` at most, in a common unit; in the order of degradation. */
export function principaux(jeu: JeuCarto, famille: string, max: number): string[] {
  const p = jeu.parametres.filter((x) => x.famille === famille && x.concentration && !x.somme && x.quantifies)
  const f = facteursParts(p)
  const poids = new Map<string, number>()
  for (const m of jeu.mesures) if (!m.inferieur && f.get(m.parametre)) poids.set(m.parametre, (poids.get(m.parametre) ?? 0) + m.valeur * f.get(m.parametre)!)
  const retenus = [...poids].sort((a, b) => b[1] - a[1]).slice(0, max).map(([k]) => p.find((x) => x.cle === k)!)
  return ordreDegradation(retenus).map((x) => x.cle)
}
