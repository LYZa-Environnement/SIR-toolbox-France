/**
 * Groundwater across sampling campaigns and labs: wells and compounds matched
 * across the namings, and the sums of the organic families (COHV, BTEX, PAH,
 * petroleum hydrocarbons).
 */

import { cleOuvrage } from '../dossier/points.ts'
import { CHAINES, compact as compactDiag, diagnosticHCT } from './expert/diagnostics.ts'
import { fraction, normaliser } from './guides.ts'
import type { Lecture, Parametre } from './parse.ts'

export type Regime = 'HE' | 'BE' | null

/** Well name as written across files: one definition, in dossier/points.ts. */
export { cleOuvrage }

// ---- Compounds across files -----------------------------------------------------------

/** One compound across labs: by CAS number when given, else by name. */
export const cleCompose = (p: Parametre) => {
  const base = p.cas && /^\d{2,7}-\d{2}-\d$/.test(p.cas.trim()) ? p.cas.trim() : `nom:${normaliser(p.nom)}`
  // Total and dissolved metals, leachate: same CAS number, different measurements.
  const f = fraction(p)
  return f ? `${base}|${f}` : base
}

/**
 * The compound key across files where some give a CAS number and others not
 * (a history table, another lab): a row without CAS takes the CAS number the
 * other files give to the same name. Without it, "Tétrachloroéthylène" with
 * and without CAS would be two series.
 */
export function clesComposes(tous: Parametre[]): (p: Parametre) => string {
  const casParNom = new Map<string, string | null>()
  for (const p of tous) {
    const k = cleCompose(p)
    if (k.startsWith('nom:')) continue
    const n = `nom:${normaliser(p.nom)}|${fraction(p)}`
    const deja = casParNom.get(n)
    casParNom.set(n, deja === undefined || deja === k ? k : null) // two CAS for one name: no guess
  }
  return (p) => {
    const k = cleCompose(p)
    if (!k.startsWith('nom:')) return k
    return casParNom.get(`nom:${normaliser(p.nom)}|${fraction(p)}`) ?? k
  }
}

const estMasseVolume = (unite: string) => /g\s*\/\s*l/i.test(unite)

// ---- Sums of organic families ------------------------------------------------------------

export type Famille = 'COHV' | 'BTEX' | 'HAP' | 'HCT'

export const LIBELLES_FAMILLE: Record<Famille, string> = {
  COHV: 'Somme des COHV',
  BTEX: 'Somme des BTEX',
  HAP: 'Somme des HAP (16 HAP US EPA)',
  HCT: 'Hydrocarbures C10–C40',
}

const VARIANTES_HAP = [
  'naphtalene', 'naphthalene', 'acenaphtylene', 'acenaphthylene', 'acenaphtene', 'acenaphthene', 'fluorene', 'phenanthrene',
  'anthracene', 'fluoranthene', 'pyrene', 'benzoaanthracene', 'benzaanthracene', 'chrysene', 'benzobfluoranthene',
  'benzokfluoranthene', 'benzoapyrene', 'dibenzoahanthracene', 'dibenzahanthracene', 'benzoghiperylene', 'indeno123cdpyrene',
]
const BTEX_SIMPLES = ['benzene', 'toluene', 'ethylbenzene']
const XYLENES_TOTAL = ['xylenes', 'xylenestotaux', 'sommedesxylenes']
const XYLENES = ['orthoxylene', 'oxylene', 'paraetmetaxylene', 'metaetparaxylene', 'mpxylene', 'xylenemetapara']
const FAMILLE_COHV = /halog|cohv|organo.?chlor/i
const ESPECES_COHV = new Set(CHAINES.filter((c) => c.nom !== 'Chlorobenzènes').flatMap((c) => c.especes.flatMap((e) => e.variantes)))
const TOTAL_HCT = /hydrocarbures?.*c\s*10\s*[-–àa]+\s*c\s*40|indice\s+(d.)?hydrocarbure|^hct\b/i

/** The rows a family sum adds up, in a campaign: individual compounds,
 *  never the lab's own totals. */
function composants(lecture: Lecture, famille: Famille): Parametre[] {
  const ps = lecture.parametres.CM.filter((p) => !p.somme && estMasseVolume(p.unite))
  const n = (p: Parametre) => compactDiag(p.nom)
  const total = (p: Parametre) => /total|somme|\bsum/i.test(p.nom)
  if (famille === 'COHV') return ps.filter((p) => !total(p) && (ESPECES_COHV.has(n(p)) || (FAMILLE_COHV.test(p.famille) && !/benz/i.test(p.nom))))
  if (famille === 'BTEX') {
    const xt = ps.find((p) => XYLENES_TOTAL.includes(n(p)))
    return ps.filter((p) => BTEX_SIMPLES.includes(n(p)) || (xt ? p === xt : XYLENES.includes(n(p))))
  }
  if (famille === 'HAP') return ps.filter((p) => VARIANTES_HAP.includes(n(p)))
  return []
}

/** The family sum a compound counts in, if any. */
export function familleSomme(p: Pick<Parametre, 'nom' | 'famille'>): Famille | null {
  const n = compactDiag(p.nom)
  if (TOTAL_HCT.test(p.nom)) return 'HCT'
  if (/total|somme|\bsum/i.test(p.nom)) return null
  if (BTEX_SIMPLES.includes(n) || XYLENES.includes(n) || XYLENES_TOTAL.includes(n)) return 'BTEX'
  if (VARIANTES_HAP.includes(n)) return 'HAP'
  if (ESPECES_COHV.has(n) || (FAMILLE_COHV.test(p.famille) && !/benz/i.test(p.nom))) return 'COHV'
  return null
}

export interface Somme {
  /** Sum of the quantified results, in µg/l; 0 when none is. */
  valeur: number
  /** Nothing quantified among the components. */
  nonQuantifie: boolean
}

/** A family's sum for one sample, in µg/l; null when no component was
 *  analysed. Petroleum hydrocarbons: the lab's C10–C40 index, else the sum
 *  of its carbon fractions. */
export function somme(lecture: Lecture, famille: Famille, echantillon: string): Somme | null {
  const v = lecture.valeurs.CM[echantillon]
  if (!v) return null
  if (famille === 'HCT') {
    const p = lecture.parametres.CM.find((x) => TOTAL_HCT.test(x.nom) && estMasseVolume(x.unite))
    const m = p && v[p.cle]
    if (p && m && m.valeur !== null) return { valeur: m.inferieur ? 0 : m.valeur * p.versMicrogrammes, nonQuantifie: m.inferieur }
    const d = diagnosticHCT(lecture, [echantillon])
    if (d) return { valeur: d.echantillons[0].total * (d.fractions[0].p.versMicrogrammes ?? 1), nonQuantifie: false }
    return null
  }
  const cs = composants(lecture, famille)
  const ms = cs.map((p) => ({ p, m: v[p.cle] })).filter((x) => x.m && x.m.valeur !== null)
  if (!ms.length) return null
  const q = ms.filter((x) => !x.m!.inferieur)
  return { valeur: q.reduce((s, x) => s + x.m!.valeur! * x.p.versMicrogrammes, 0), nonQuantifie: !q.length }
}

export const FAMILLES: Famille[] = ['COHV', 'BTEX', 'HAP', 'HCT']
