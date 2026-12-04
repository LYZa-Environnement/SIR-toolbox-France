/**
 * Groundwater conditions mapped on the water table: the field readings of
 * the sampling sheets (dissolved oxygen, redox, pH, conductivity) and the
 * lab's redox indicators (nitrate, manganese, iron, sulfate, sulfide,
 * methane) of a campaign, read well by well as Conditions de la nappe reads
 * them (lib/nappe), then spread over the water table as zones.
 *
 * Two zonings:
 * - physico-chemical state (synthese.ts, `etatPhysicoChimique`): dissolved
 *   oxygen and redox are each interpolated between the wells (the model's
 *   method, kriging by default), and every node of the water table is
 *   classed from the two interpolated values with the same table as a well
 *   (USEPA 1998 thresholds of oxygen and redox against Ag/AgCl). The zones
 *   follow the gradients between wells: a transition is drawn where the
 *   water moves from reducing to oxidising. Two fields interpolated apart can
 *   disagree (oxygen high, redox low) between wells that agree: such a node
 *   takes the state of the nearest well;
 * - predominant redox process (evaluation.ts, `processusRedox`: McMahon and
 *   Chapelle 2008, USGS workbook of Jurgens et al. 2009): a category, not a
 *   quantity, so each node takes the class of the nearest sampled well
 *   (Thiessen polygons), within the reach of the interpolation.
 *
 * Both are drawn only between the wells and within the model's reach
 * beyond, as the plume is. A zoning from a handful of wells is a reading of
 * the data to orient the conceptual model, not a map of the aquifer.
 *
 * The plume of the compound shown is then laid on the zones: the share of
 * its area above the comparison value in reducing and in oxidising water,
 * read for the compound's family (reductive dechlorination of chlorinated
 * solvents needs reducing water, USEPA 1998; petroleum hydrocarbons are
 * degraded first with oxygen, then nitrate, manganese, iron, sulfate and
 * methanogenesis, Wiedemeier et al. 1999, and leave an anoxic core).
 */

import { etatPhysicoChimique, LIBELLES_ETAT, ORDRE_ETATS, type Etat } from '../nappe/synthese.ts'
import { processusRedox, type Redox } from '../nappe/evaluation.ts'
import { convertir, reconnaitre, type ParamId, type Valeur } from '../nappe/parametres.ts'
import type { Base, Compose } from '../suivi/modele.ts'
import { zoneInterpolee, type PointValeur } from './interpolation.ts'
import { interpoler } from './krigeage.ts'
import type { Modele } from './modele.ts'

type Table = Partial<Record<ParamId, Valeur>>

/** The parameters a well's conditions are read from. */
const PARAMS_CONDITIONS: ParamId[] = ['od', 'orp', 'ph', 'ce', 't', 'nitrate', 'fe2', 'mn', 'sulfate', 'sulfure', 'methane']
/** Iron, by preference: ferrous, dissolved, total (as Conditions de la nappe takes it). */
const RANG_FER: Record<string, number> = { fe2: 0, 'fe-dissous': 1, 'fe-total': 2 }

export type ModeZonage = 'etat' | 'processus'

export const LIBELLES_ZONAGE: Record<ModeZonage, string> = {
  etat: 'État physico-chimique (oxygène dissous et redox)',
  processus: 'Processus redox dominant (USGS)',
}

/** Colours of the states, from the most reducing (dark brown) to the most oxidising (blue); readable by the colour-blind. */
export const COULEURS_ETAT: Record<Etat, string> = {
  reducteur: '#5a3418',
  'faiblement-reducteur': '#a8703e',
  transition: '#e3d6a8',
  'moderement-oxydant': '#79b8c9',
  oxydant: '#2166ac',
  discordant: '#9a9a9a',
  indetermine: '#d6d6d6',
}

/** Redox processes grouped into ordered classes, from oxic to methanogenic. */
export type ClasseProcessus = 'oxique' | 'mixte' | 'no3' | 'mn' | 'suboxique' | 'fe' | 'fe-so4' | 'so4' | 'ch4' | 'anoxique' | 'indetermine'

export const PROCESSUS: Record<ClasseProcessus, { libelle: string; couleur: string }> = {
  oxique: { libelle: 'Oxique : réduction de l’oxygène', couleur: '#2166ac' },
  mixte: { libelle: 'Mixte : eau oxique avec Mn ou Fe dissous (mélange d’eaux)', couleur: '#9e9ac8' },
  no3: { libelle: 'Dénitrification (NO₃)', couleur: '#5fb0a3' },
  mn: { libelle: 'Réduction du manganèse (Mn IV)', couleur: '#b8d98a' },
  suboxique: { libelle: 'Suboxique', couleur: '#e3d6a8' },
  fe: { libelle: 'Réduction du fer (Fe III)', couleur: '#d08a3c' },
  'fe-so4': { libelle: 'Réduction du fer ou des sulfates', couleur: '#a8603a' },
  so4: { libelle: 'Sulfato-réduction (SO₄)', couleur: '#7a3b2e' },
  ch4: { libelle: 'Méthanogenèse', couleur: '#3d2316' },
  anoxique: { libelle: 'Anoxique, processus non identifié (géochimie manquante)', couleur: '#8a7f73' },
  indetermine: { libelle: 'Non déterminé (oxygène non mesuré)', couleur: '#d6d6d6' },
}

export const ORDRE_PROCESSUS = Object.keys(PROCESSUS) as ClasseProcessus[]

/** The class of a process of the USGS workbook. */
export function classeProcessus(r: Redox): ClasseProcessus {
  const p = r.processus
  if (r.categorie === 'Non déterminé') return 'indetermine'
  if (r.categorie.startsWith('Mixte (oxique')) return 'mixte'
  if (p === 'O₂') return 'oxique'
  if (p === 'Non identifiable') return 'anoxique'
  if (p.startsWith('NO₃')) return p === 'NO₃' ? 'no3' : 'mixte'
  if (p === 'Mn(IV)') return 'mn'
  if (p === 'Suboxique') return 'suboxique'
  if (p === 'Fe(III)') return 'fe'
  if (p === 'SO₄') return 'so4'
  if (p === 'CH₄gen') return 'ch4'
  return 'fe-so4'
}

/** Reducing states, where the plume's share is reported. */
const REDUCTEURS: Etat[] = ['reducteur', 'faiblement-reducteur']
const OXYDANTS: Etat[] = ['moderement-oxydant', 'oxydant']

export interface ConditionOuvrage {
  cle: string
  nom: string
  x: number
  y: number
  /** Placed in the model (used for the zones). */
  place: boolean
  table: Table
  etat: Etat
  motifEtat: string
  redox: Redox
  processus: ClasseProcessus
  /** Lab redox indicators (nitrate, Mn, Fe, sulfate) read for the well. */
  geochimie: boolean
}

export interface Zone {
  id: string
  libelle: string
  couleur: string
  /** Area on the water table (m²). */
  aire: number
  /** Wells of the zone. */
  ouvrages: string[]
}

export interface ZonesNappe {
  mode: ModeZonage
  campagne: string
  ouvrages: ConditionOuvrage[]
  /** Zone of each node of the ground grid (index in `zones`), −1 outside. */
  noeuds: Int16Array
  zones: Zone[]
  /** Interpolated fields (oxygen mg/l, redox mV), state zoning only. */
  od: Float64Array | null
  orp: Float64Array | null
  /** What the zoning could not use, and why. */
  notes: string[]
}

/** The parameter of the conditions a compound of the monitoring is, if any. */
export function parametreDe(c: Compose): { id: ParamId; rangFer: number } | null {
  if (c.terrain) return { id: c.terrain, rangFer: 0 }
  if (c.calcule) return null
  const r = reconnaitre(c.parametre)
  if (!r) return null
  if (r in RANG_FER) return { id: 'fe2', rangFer: RANG_FER[r] }
  return PARAMS_CONDITIONS.includes(r as ParamId) ? { id: r as ParamId, rangFer: 0 } : null
}

/**
 * The conditions of each well sampled at a campaign: field readings (sheet
 * first, the lab's when the sheet has none) and lab redox indicators, in the
 * units of Conditions de la nappe.
 */
export function conditionsOuvrages(m: Modele, base: Base, campagne: string): ConditionOuvrage[] {
  const params = new Map<string, { id: ParamId; rang: number; compose: Compose }>()
  for (const c of base.composes) {
    const p = parametreDe(c)
    // Field readings of the sheets outrank the lab's (rank −1).
    if (p) params.set(c.cle, { id: p.id, rang: c.terrain ? -1 : p.rangFer, compose: c })
  }
  const tables = new Map<string, { table: Table; rangs: Partial<Record<ParamId, number>> }>()
  for (const r of base.resultats) {
    if (r.campagne !== campagne || r.exclu) continue
    const p = params.get(r.compose)
    if (!p) continue
    const v = p.compose.terrain ? r.valeur : convertir(r.valeur, p.compose.unite, p.id, p.compose.nom)
    if (v === null || !Number.isFinite(v)) continue
    const t = tables.get(r.ouvrage) ?? { table: {}, rangs: {} }
    tables.set(r.ouvrage, t)
    const deja = t.rangs[p.id]
    if (deja !== undefined && deja <= p.rang) continue
    t.table[p.id] = { valeur: v, inferieur: r.inferieur, source: p.compose.terrain ? 'Fiche de prélèvement' : r.fichier }
    t.rangs[p.id] = p.rang
  }
  const liste: ConditionOuvrage[] = []
  for (const [cle, { table }] of tables) {
    const pt = m.points.find((x) => x.cle === cle)
    if (!pt) continue
    if (!table.od && !table.orp) continue
    const { etat, motif } = etatPhysicoChimique(table)
    const redox = processusRedox(table)
    liste.push({
      cle,
      nom: pt.nom,
      x: pt.x,
      y: pt.y,
      place: pt.place,
      table,
      etat,
      motifEtat: motif,
      redox,
      processus: classeProcessus(redox),
      geochimie: !!(table.nitrate || table.fe2 || table.mn || table.sulfate),
    })
  }
  return liste.sort((a, b) => a.nom.localeCompare(b.nom, 'fr', { numeric: true }))
}

function plusProche(ouvrages: ConditionOuvrage[], x: number, y: number): ConditionOuvrage {
  let meilleur = ouvrages[0]
  let d = Infinity
  for (const o of ouvrages) {
    const e = (o.x - x) ** 2 + (o.y - y) ** 2
    if (e < d) [meilleur, d] = [o, e]
  }
  return meilleur
}

/** Oxygen as interpolated: half the LQ when not quantified, as for the concentrations. */
const valeurO2 = (v: Valeur) => (v.inferieur ? v.valeur / 2 : v.valeur)

/**
 * The zones of a campaign on the ground grid's nodes (the water table's).
 * `methode` is the model's interpolation (kriging or inverse distance).
 */
export function zonesNappe(m: Modele, base: Base, campagne: string, mode: ModeZonage): ZonesNappe | null {
  const ouvrages = conditionsOuvrages(m, base, campagne)
  const places = ouvrages.filter((o) => o.place)
  if (!places.length) return null
  const g = m.sol
  const n = g.nx * g.ny
  const noeuds = new Int16Array(n).fill(-1)
  const notes: string[] = []
  const dedans = zoneInterpolee(places, Math.max(m.portee, 20))
  const ids: string[] = []
  const indice = (id: string) => {
    let k = ids.indexOf(id)
    if (k < 0) k = ids.push(id) - 1
    return k
  }
  let od: Float64Array | null = null
  let orp: Float64Array | null = null

  if (mode === 'etat') {
    const ptsOd: PointValeur[] = places.filter((o) => o.table.od).map((o) => ({ x: o.x, y: o.y, v: valeurO2(o.table.od!) }))
    const ptsOrp: PointValeur[] = places.filter((o) => o.table.orp).map((o) => ({ x: o.x, y: o.y, v: o.table.orp!.valeur }))
    const iOd = ptsOd.length ? interpoler(ptsOd, m.methode, false) : null
    const iOrp = ptsOrp.length ? interpoler(ptsOrp, m.methode, false) : null
    if (!iOd) notes.push('Oxygène dissous non mesuré à cette campagne : zones tirées du seul redox.')
    if (!iOrp) notes.push('Redox non mesuré à cette campagne : zones tirées du seul oxygène dissous.')
    if (iOd && ptsOd.length < places.length) notes.push(`Oxygène dissous mesuré sur ${ptsOd.length} ouvrage(s) sur ${places.length}.`)
    if (iOrp && ptsOrp.length < places.length) notes.push(`Redox mesuré sur ${ptsOrp.length} ouvrage(s) sur ${places.length}.`)
    od = new Float64Array(n).fill(Number.NaN)
    orp = new Float64Array(n).fill(Number.NaN)
    for (let j = 0; j < g.ny; j++)
      for (let i = 0; i < g.nx; i++) {
        const x = g.x0 + i * g.dx
        const y = g.y0 + j * g.dy
        if (!dedans(x, y)) continue
        const q = j * g.nx + i
        const t: Table = {}
        if (iOd) {
          const v = Math.max(0, iOd.estimer(x, y).v)
          od[q] = v
          t.od = { valeur: v, inferieur: false, source: '' }
        }
        if (iOrp) {
          const v = iOrp.estimer(x, y).v
          orp[q] = v
          t.orp = { valeur: v, inferieur: false, source: '' }
        }
        let etat = etatPhysicoChimique(t).etat
        // Oxygen and redox interpolated apart can disagree between wells that agree: the nearest well's state then.
        if (etat === 'discordant') etat = plusProche(places, x, y).etat
        noeuds[q] = indice(etat)
      }
  } else {
    if (!places.some((o) => o.geochimie))
      notes.push('Ni nitrates, ni manganèse, ni fer, ni sulfates à cette campagne : seul l’oxygène distingue les zones (oxique ou anoxique), le processus en zone anoxique n’est pas identifiable.')
    for (let j = 0; j < g.ny; j++)
      for (let i = 0; i < g.nx; i++) {
        const x = g.x0 + i * g.dx
        const y = g.y0 + j * g.dy
        if (!dedans(x, y)) continue
        noeuds[j * g.nx + i] = indice(plusProche(places, x, y).processus)
      }
  }
  if (places.length < ouvrages.length) notes.push(`Sans coordonnées, hors zonage : ${ouvrages.filter((o) => !o.place).map((o) => o.nom).join(', ')}.`)

  // Areas and wells of each zone, in the order of the classes.
  const aireNoeud = g.dx * g.dy
  const aires = new Float64Array(ids.length)
  for (let q = 0; q < n; q++) if (noeuds[q] >= 0) aires[noeuds[q]] += aireNoeud
  const ordre = mode === 'etat' ? (ORDRE_ETATS as string[]) : (ORDRE_PROCESSUS as string[])
  const zones: Zone[] = ids.map((id, k) => ({
    id,
    libelle: mode === 'etat' ? LIBELLES_ETAT[id as Etat] : PROCESSUS[id as ClasseProcessus].libelle,
    couleur: mode === 'etat' ? COULEURS_ETAT[id as Etat] : PROCESSUS[id as ClasseProcessus].couleur,
    aire: aires[k],
    ouvrages: places.filter((o) => zoneDe(o, mode) === id).map((o) => o.nom),
  }))
  // Indices follow the order of the classes.
  const tri = zones.map((_, k) => k).sort((a, b) => ordre.indexOf(zones[a].id) - ordre.indexOf(zones[b].id))
  const nouvel = new Int16Array(ids.length)
  tri.forEach((ancien, k) => (nouvel[ancien] = k))
  for (let q = 0; q < n; q++) if (noeuds[q] >= 0) noeuds[q] = nouvel[noeuds[q]]
  return { mode, campagne, ouvrages, noeuds, zones: tri.map((k) => zones[k]), od, orp, notes }
}

export const zoneDe = (o: ConditionOuvrage, mode: ModeZonage): string => (mode === 'etat' ? o.etat : o.processus)

/** Colour of each node of the water table, `null` outside the zones. */
export function couleursZones(z: ZonesNappe): (string | null)[] {
  return Array.from(z.noeuds, (k) => (k >= 0 ? z.zones[k].couleur : null))
}

/**
 * The nodes on the edge of the plume above the comparison value (log10 of
 * the concentrations, as the plume's field): above it, with a neighbour
 * below or outside. To outline the plume on the zones.
 */
export function bordPanache(champ: Float64Array, nx: number, ny: number, reference: number): Uint8Array {
  const l = Math.log10(reference)
  const bord = new Uint8Array(champ.length)
  const dessus = (i: number, j: number) => i >= 0 && j >= 0 && i < nx && j < ny && Number.isFinite(champ[j * nx + i]) && champ[j * nx + i] >= l
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) if (dessus(i, j) && (!dessus(i - 1, j) || !dessus(i + 1, j) || !dessus(i, j - 1) || !dessus(i, j + 1))) bord[j * nx + i] = 1
  return bord
}

export interface Recoupement {
  /** Area of the plume above the comparison value within the zoning (m²). */
  aire: number
  /** By zone (same order as `zones`), m². */
  parZone: number[]
  /** Shares of the plume in reducing and oxidising water (state zoning), 0 to 1. */
  reducteur: number | null
  oxydant: number | null
}

/** The plume above the comparison value laid on the zones. */
export function recoupement(z: ZonesNappe, champ: Float64Array, reference: number, aireNoeud: number): Recoupement | null {
  if (champ.length !== z.noeuds.length || !(reference > 0)) return null
  const l = Math.log10(reference)
  const parZone = z.zones.map(() => 0)
  let aire = 0
  for (let q = 0; q < champ.length; q++) {
    const k = z.noeuds[q]
    if (k < 0 || !Number.isFinite(champ[q]) || champ[q] < l) continue
    parZone[k] += aireNoeud
    aire += aireNoeud
  }
  if (!aire) return { aire, parZone, reducteur: null, oxydant: null }
  const part = (etats: string[]) => (z.mode === 'etat' ? z.zones.reduce((s, x, k) => s + (etats.includes(x.id) ? parZone[k] : 0), 0) / aire : null)
  return { aire, parZone, reducteur: part(REDUCTEURS), oxydant: part(OXYDANTS) }
}

export type FamillePolluant = 'cohv' | 'hydrocarbures' | 'autre'

export function familleDe(c: Pick<Compose, 'famille' | 'nom'>): FamillePolluant {
  const t = `${c.famille} ${c.nom}`.toLowerCase()
  if (/cohv|chlor|organohalog|halog/.test(t)) return 'cohv'
  if (/btex|hap|hydrocarbure|benz|tolu|xyl|naphtal|hct|c10|c5/.test(t)) return 'hydrocarbures'
  return 'autre'
}

const pct = (x: number) => `${Math.round(x * 100)} %`
const m2 = (x: number) => `${Math.round(x).toLocaleString('fr-FR')} m²`

/** A few sentences: the zones, the wells that carry them, the plume laid on them. */
export function lectureZones(z: ZonesNappe, plume: { nom: string; famille: FamillePolluant; r: Recoupement | null } | null): string[] {
  const phrases: string[] = []
  const total = z.zones.reduce((s, x) => s + x.aire, 0)
  if (!total) return phrases
  const principales = [...z.zones].sort((a, b) => b.aire - a.aire)
  phrases.push(
    `Sur ${m2(total)} de nappe entre les ouvrages : ${principales
      .filter((x) => x.aire > 0)
      .map((x) => `${x.libelle.toLowerCase()} ${pct(x.aire / total)}${x.ouvrages.length ? ` (${x.ouvrages.join(', ')})` : ''}`)
      .join(' ; ')}.`,
  )
  if (z.mode === 'etat') {
    const red = z.ouvrages.filter((o) => o.place && REDUCTEURS.includes(o.etat)).map((o) => o.nom)
    const ox = z.ouvrages.filter((o) => o.place && OXYDANTS.includes(o.etat)).map((o) => o.nom)
    if (red.length && ox.length) phrases.push(`Eau réductrice autour de ${red.join(', ')}, oxydante autour de ${ox.join(', ')} : un gradient redox traverse le site, les transitions sont tracées entre ces ouvrages.`)
    else if (red.length) phrases.push(`Eau réductrice ou faiblement réductrice sur l’ensemble des ouvrages mesurés.`)
    else if (ox.length) phrases.push(`Eau oxydante sur l’ensemble des ouvrages mesurés.`)
    const disc = z.ouvrages.filter((o) => o.etat === 'discordant').map((o) => o.nom)
    if (disc.length) phrases.push(`Mesures discordantes (oxygène et redox) à ${disc.join(', ')} : une des sondes est à vérifier avant de lire les zones à leurs abords.`)
  } else {
    const mixtes = z.ouvrages.filter((o) => o.processus === 'mixte').map((o) => o.nom)
    if (mixtes.length) phrases.push(`Eaux mixtes à ${mixtes.join(', ')} : mélange d’eaux de qualités différentes dans la crépine, ou hétérogénéité de l’aquifère.`)
  }
  if (plume?.r) {
    const { r, nom, famille } = plume
    if (!r.aire) phrases.push(`Le panache de ${nom} ne dépasse la valeur de comparaison nulle part dans les zones.`)
    else if (z.mode === 'etat' && r.reducteur !== null && r.oxydant !== null) {
      phrases.push(`Le panache de ${nom} au-dessus de la valeur de comparaison (${m2(r.aire)}) est à ${pct(r.reducteur)} en eau réductrice ou faiblement réductrice, à ${pct(r.oxydant)} en eau oxydante.`)
      const sens = r.reducteur >= 0.5 ? 'reducteur' : r.oxydant >= 0.5 ? 'oxydant' : 'partage'
      const coeur = z.ouvrages.filter((o) => o.place && REDUCTEURS.includes(o.etat)).map((o) => o.nom)
      const autour = coeur.length ? ` (autour de ${coeur.join(', ')})` : ''
      if (famille === 'cohv')
        phrases.push(
          sens === 'reducteur'
            ? 'Solvants chlorés en milieu majoritairement réducteur : conditions propices à la déchloration réductrice, à confirmer par les produits de dégradation (cis-DCE, chlorure de vinyle, éthène) et le criblage USEPA de Conditions de la nappe.'
            : sens === 'oxydant'
              ? 'Solvants chlorés en milieu majoritairement oxydant : la déchloration réductrice y est peu probable, le PCE et le TCE s’y dégradent peu ; le chlorure de vinyle, s’il atteint ces zones, peut s’y oxyder.'
              : `Solvants chlorés entre eau réductrice et eau oxydante : la déchloration réductrice est possible dans la partie réductrice${autour}, elle s’arrête là où le panache gagne une eau oxydante, où le chlorure de vinyle formé peut s’oxyder.`,
        )
      else if (famille === 'hydrocarbures')
        phrases.push(
          sens === 'reducteur'
            ? 'Hydrocarbures dans une eau majoritairement réductrice : signature habituelle d’un panache qui consomme l’oxygène puis les autres accepteurs d’électrons ; la biodégradation se poursuit en anaérobie, plus lentement, et en aérobie sur les franges oxydantes.'
            : sens === 'oxydant'
              ? 'Hydrocarbures dans une eau majoritairement oxydante : biodégradation aérobie possible, l’oxygène n’est pas épuisé par le panache.'
              : `Hydrocarbures entre eau réductrice et eau oxydante : cœur anoxique où les accepteurs d’électrons sont consommés${autour}, biodégradation aérobie sur les franges oxydantes.`,
        )
    } else {
      const k = r.parZone.indexOf(Math.max(...r.parZone))
      phrases.push(`Le panache de ${nom} au-dessus de la valeur de comparaison (${m2(r.aire)}) est surtout en zone « ${z.zones[k].libelle.toLowerCase()} » (${pct(r.parZone[k] / r.aire)}).`)
    }
  }
  phrases.push('Zonage tiré de quelques ouvrages, pour orienter le schéma conceptuel : les limites entre zones sont indicatives.')
  return phrases
}

