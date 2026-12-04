/**
 * Units of lab results, read once for every tool.
 *
 * A concentration unit is a mass over a base (litre, kilogram, cubic metre),
 * sometimes with the element the result is expressed as ("mg N/l",
 * "mg/l NO3", "µg F/l"), the dry matter ("mg/kg MS") or normal conditions
 * ("mg/Nm³"). Labs write them in many ways: "µg/L", "ug/l", "µg/litre",
 * "mg/kgMS", "mg/kg m.s.", "µg /l (1)".
 *
 * Two units convert into one another only when they measure the same thing:
 * same base, same element. "mg/l N" and "mg/l" are not the same unit for
 * nitrates: the compound's name tells the molar factor between them
 * (62/14 for nitrates as N), and without it no factor is given — a separate
 * series is better than a wrong one.
 *
 * Pure: no dependency, also loaded by the standalone pages' code.
 */

/** Mass prefixes, in grams. */
const MASSE: Record<string, number> = { ng: 1e-9, µg: 1e-6, ug: 1e-6, mcg: 1e-6, mg: 1e-3, g: 1, kg: 1e3 }
/** Bases: in litres, kilograms or cubic metres. */
const BASE: Record<string, { famille: Famille; vaut: number }> = {
  ml: { famille: 'volume', vaut: 1e-3 },
  l: { famille: 'volume', vaut: 1 },
  litre: { famille: 'volume', vaut: 1 },
  g: { famille: 'masse', vaut: 1e-3 },
  kg: { famille: 'masse', vaut: 1 },
  m3: { famille: 'air', vaut: 1 },
  nm3: { famille: 'air', vaut: 1 },
}

export type Famille = 'volume' | 'masse' | 'air'

/** Powers of ten without the binary noise (999.9999999 → 1000). */
export const net = (x: number) => Number(x.toPrecision(12))

export interface UniteLue {
  /** Mass of the numerator, in grams per unit ("mg" → 0.001). */
  masse: number
  famille: Famille
  /** Size of the base in its family's reference (ml → 0.001 l). */
  base: number
  /** Element the result is expressed as ('' for the substance itself): "n", "no3", "p", "f", "c"… */
  element: string
  /** Cubic metre at normal conditions (Nm³). */
  normal: boolean
}

/** What may follow the base without changing the measurement: dry matter, footnotes. */
const QUALIFICATIF = /^(ms|ps|ts|dw|sec|seche|matseche|matieresseche|brut|mb)$/

const ELEMENT = /^(n|p|f|c|s|o2|cl|pt|ptco|sio2|no3|no2|nh4|po4|p2o5|so4|caco3|hco3|co3|nno3|no3n|nno2|no2n|nnh4|nh4n)$/

/** Reads a concentration unit; null when it is not one (pH, %, mV, ppm…). */
export function lireUnite(u: string): UniteLue | null {
  const t = u
    .normalize('NFC')
    .toLowerCase()
    .replace(/μ/g, 'µ')
    .replace(/³/g, '3')
    .replace(/\((\d+|\*+)\)|\*+/g, ' ') // footnotes: "(1)", "*"
    .trim()
  const r = /^(ng|µg|ug|mcg|mg|kg|g)\s*([a-z0-9-]{0,6}?)\s*\/\s*(ml|litre|l|kg|g|nm3|m3)(?=$|[^a-z0-9]|ms|ps|ts|sec)\s*(.*)$/.exec(t)
  if (!r) return null
  const [, prefixe, avant, base, apres] = r
  const mots = apres
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\./g, '')
    .split(/[\s(),;:_]+/)
    .map((m) => m.replace(/-/g, ''))
    .filter((m) => m && !/^(en|as|exprimee?s?|mat|matiere|matieres)$/.test(m) && !QUALIFICATIF.test(m))
  let element = avant.replace(/-/g, '')
  if (mots.length) {
    const reste = mots.join('')
    if (!ELEMENT.test(reste) || element) return null
    element = reste
  }
  if (element && !ELEMENT.test(element)) return null
  return { masse: MASSE[prefixe], famille: BASE[base].famille, base: BASE[base].vaut, element, normal: base === 'nm3' }
}

// ---- Expressed as an element --------------------------------------------------------------

const N = 14.007
const P = 30.974

/** Mass of each form, as a share of the substance's own mass, by the substance the name says. */
const FORMES: { nom: RegExp; ion: string[]; formes: Record<string, number> }[] = [
  { nom: /nitrate/i, ion: ['', 'no3'], formes: { n: 62.004 / N, nno3: 62.004 / N, no3n: 62.004 / N } },
  { nom: /nitrite/i, ion: ['', 'no2'], formes: { n: 46.005 / N, nno2: 46.005 / N, no2n: 46.005 / N } },
  { nom: /ammoni/i, ion: ['', 'nh4'], formes: { n: 18.038 / N, nnh4: 18.038 / N, nh4n: 18.038 / N } },
  { nom: /phosphate/i, ion: ['', 'po4'], formes: { p: 94.971 / P, p2o5: (2 * 94.971) / 141.943 } },
]

/** Factor bringing a value expressed as `element` to the substance itself; null when unknown. */
function versSubstance(element: string, nom: string): number | null {
  if (!element) return 1
  const f = FORMES.find((x) => x.nom.test(nom))
  if (!f) return null
  if (f.ion.includes(element)) return 1
  return f.formes[element] ?? null
}

/**
 * Factor f such that a value in `de` × f is in `vers`, or null when the two
 * units do not measure the same thing. `nom` (the compound) allows a change
 * of element: nitrates "mg/l N" → "mg/l".
 */
export function facteurEntre(de: string, vers: string, nom = ''): number | null {
  const a = lireUnite(de)
  const b = lireUnite(vers)
  if (!a || !b || a.famille !== b.famille) return null
  let f = a.masse / a.base / (b.masse / b.base)
  if (a.element !== b.element) {
    const ea = versSubstance(a.element, nom)
    const eb = versSubstance(b.element, nom)
    if (ea === null || eb === null) return null
    f *= ea / eb
  }
  return net(f)
}

/**
 * Factor bringing the numerator of a unit to micrograms ("mg/kg" → 1000,
 * "ng/l" → 0.001, "µg/support" → 1). Units that are not a mass give 1.
 */
export function versMicrogrammes(unite: string): number {
  const u = lireUnite(unite)
  if (u) return net(u.masse / 1e-6)
  const m = /^\s*(ng|µg|μg|ug|mcg|mg|kg|g)(?![a-z])/i.exec(unite)
  return m ? net(MASSE[m[1].toLowerCase().replace('μ', 'µ')] / 1e-6) : 1
}
