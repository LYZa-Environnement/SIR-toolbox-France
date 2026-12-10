/**
 * ERM guide values (valeurs indicatives de comparaison) for a lab parameter.
 *
 * The three reference workbooks are extracted to data/valeurs-guides.json by
 * scripts/valeurs-guides.mjs. A parameter is matched by CAS number when both
 * sides have one, else by name — labs and references spell the same
 * substance differently ("1,1-dichloroéthène" / "1,1-Dichloroéthylène",
 * "chloroforme" / "Trichlorométhane (chloroforme)"), hence the normalising
 * and the few synonyms below.
 */

import { facteurEntre } from '../unites.ts'
import donnees from '../../data/valeurs-guides.json' with { type: 'json' }
import type { Parametre } from './parse.ts'

export type Matrice = 'eau' | 'sol' | 'air'
export type ContexteMetaux = 'sur site' | 'hors site'
export type Repere = 'r1' | 'r2' | 'r3'

export interface OptionsGuides {
  metaux: ContexteMetaux
  repere: Repere
}

export interface ValeurGuide {
  /** In the reference's own unit (`unite`). */
  valeur: number
  unite: string
  source: string
}


// ---- Name matching -------------------------------------------------------

const SYNONYMES: [RegExp, string][] = [
  // "-éthène" and "-éthylène" are the same compound, as a word ending too:
  // "1,1-dichloroéthène", "tétrachloroéthène".
  [/ethene\b/g, 'ethylene'],
  [/\bchloroforme\b/g, 'trichloromethane'],
  [/\btetrachlorure de carbone\b/g, 'tetrachloromethane'],
  [/\bchlorure de methylene\b/g, 'dichloromethane'],
  [/\b(perchloroethylene|pce)\b/g, 'tetrachloroethylene'],
  [/\btce\b/g, 'trichloroethylene'],
  [/^(somme des |total )?xylenes( totaux| m p et o| m p o| o m p)?$/, 'xylenes'],
  [/^btex( totaux)?$/, 'btex'],
  [/^(somme (de |des )?(16 )?hap( 15| 16)?( et naphtalene)?( volatil)?( epa)?|hap totaux|hap (16 )?somme|somme hap)$/, 'somme des hap'],
  [/^(indice |indice d )?hydrocarbures?( totaux)? c10 (a )?c40$/, 'hydrocarbures c10 c40'],
  [/^(hct|hc|indice hct|fraction|fraction hydrocarbures?)( totaux?)? c10 (a )?c40$/, 'hydrocarbures c10 c40'],
  // The element's symbol after its name: "Arsenic (As)", "Plomb (Pb) total".
  [/^([a-z]{3,}) (ag|al|as|ba|be|cd|co|cr|cu|fe|hg|li|mn|mo|ni|pb|sb|se|sn|sr|ti|tl|zn)\b ?/, '$1 '],
  [/^nitrates?( en)?( no3)?$/, 'nitrates'],
  [/^nitrites?( en)?( no2)?$/, 'nitrites'],
  [/^chrome total$/, 'chrome'],
  [/^mercure et composes$/, 'mercure'],
  [/^(pcb 7 congeneres|somme des 7 pcb|pcb totaux 7|somme des pcb 7|pcb somme des 7 congeneres)$/, 'pcb 7'],
  // A lab's plain "COT" on soil is the raw-soil one, not the leachate one
  // (a COT in a leachate family is renamed before matching, see sol()).
  [/^(cot|carbone organique total( cot)?)$/, 'cot sur sol brut'],
  [/^(cod )?cot (sur )?eluat$/, 'cot sur eluat'],
  // "HAP : Somme de 4 HAP (2)" in the reference, "Somme de 4 HAP (calculée)" here.
  [/^(hap )?somme (de |des )?(4|6) hap( \d)?( calculee)?$/, 'somme $3 hap'],
]

/** Names already normalised: the same names come back for every sample and campaign. */
const normalises = new Map<string, string>()

export function normaliser(nom: string): string {
  const deja = normalises.get(nom)
  if (deja !== undefined) return deja
  const n = normaliserSansCache(nom)
  if (normalises.size > 50_000) normalises.clear()
  normalises.set(nom, n)
  return n
}

function normaliserSansCache(nom: string): string {
  let n = nom
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
  for (const [motif, remplacement] of SYNONYMES) n = n.replace(motif, remplacement).trim()
  return n
}

/** A short parenthesis is a locant — "benzo(b)fluoranthène" — and part of
 *  the name; dropping it would make benzo(b) and benzo(k) the same. */
const LOCANT = /^[a-z0-9,\-\s]{1,8}$/i

/** "Trichlorométhane (chloroforme)" answers to both names. */
function cles(nom: string): string[] {
  const dedans = [...nom.matchAll(/\(([^)]*)\)/g)].map((m) => m[1]).filter((d) => !LOCANT.test(d.trim()))
  const sansParentheses = nom.replace(/\(([^)]*)\)/g, (m, d: string) => (LOCANT.test(d.trim()) ? m : ' '))
  return [...new Set([normaliser(nom), normaliser(sansParentheses), ...dedans.map(normaliser)].filter((k) => k.length > 1))]
}

function trouver<T extends { cas: string; nom: string }>(liste: T[], p: Parametre): T | undefined {
  if (p.cas) {
    const parCas = liste.find((e) => e.cas === p.cas)
    if (parCas) return parCas
  }
  const voulues = cles(p.nom)
  return liste.find((e) => cles(e.nom).some((k) => voulues.includes(k)))
}

// ---- Units ---------------------------------------------------------------

/**
 * Factor f such that a value in `de` × f is in `vers`; null if unrelated.
 * `nom` (the compound) allows an element change: nitrates "mg N/l" → "mg/l".
 */
export function facteurUnite(de: string, vers: string, nom = ''): number | null {
  return facteurEntre(de, vers, nom)
}

// ---- Values per matrix -----------------------------------------------------

function eau(p: Parametre): ValeurGuide | null {
  const e = trouver(donnees.eau.valeurs, p)
  return e ? { valeur: e.valeur, unite: donnees.eau.unite, source: e.source } : null
}

const ELUAT = /[ée]luat|lixiv/i

/**
 * What part of the sample a result is on: the leachate, the filtered water
 * (dissolved metals), or the whole sample. Total and dissolved iron share a
 * CAS number but are two measurements: they must never be one series.
 * Dissolved gases (methane…) are always dissolved: not a fraction.
 */
export type Fraction = '' | 'dissous' | 'eluat'
export function fraction(p: { nom: string; famille?: string }): Fraction {
  const t = `${p.famille ?? ''} ${p.nom}`
  if (ELUAT.test(t)) return 'eluat'
  if (/dissous|dissout|filtr|diss/i.test(t) && !/gaz/i.test(t)) return 'dissous'
  return ''
}

function sol(p: Parametre, o: OptionsGuides): ValeurGuide | null {
  // A leachate result is not comparable to a raw-soil value: only the
  // leachate criteria (COT sur éluat) apply to it.
  if (ELUAT.test(p.famille) || ELUAT.test(p.nom)) {
    // In a leachate family the lab writes just "COT" or "Carbone organique
    // total (COT)", which the synonyms read as the raw-soil COT.
    const surEluat = ELUAT.test(p.nom) ? p : { ...p, nom: p.nom.replace(/^\s*(carbone organique total(\s*\(cot\))?|cot\b)/i, 'COT sur éluat') }
    const e = trouver(donnees.sol.organiques.filter((x) => ELUAT.test(x.nom)), surEluat)
    return e && e.valeur !== null ? { valeur: e.valeur, unite: donnees.sol.unite, source: e.source } : null
  }
  const m = trouver(donnees.sol.metaux, p)
  if (m) {
    // Sur site, le bruit de fond prime ; hors site, le seuil de vigilance.
    const candidats: [number | null, string][] =
      o.metaux === 'sur site'
        ? [[m.inra, '(a)'], [m.seuilVigilance, '(b)']]
        : [[m.seuilVigilance, '(b)'], [m.inra, '(a)']]
    const retenu = candidats.find(([v]) => v !== null)
    return retenu ? { valeur: retenu[0]!, unite: donnees.sol.unite, source: retenu[1] } : null
  }
  // And conversely a raw-soil result is never compared to a leachate
  // criterion: "Carbone organique total" used to find the COT sur éluat
  // (500 mg/kg) before the COT sur sol brut (30 000 mg/kg).
  const org = trouver(donnees.sol.organiques.filter((x) => !ELUAT.test(x.nom)), p)
  if (!org) return null
  return org.valeur === null ? null : { valeur: org.valeur, unite: donnees.sol.unite, source: org.source }
}

function air(p: Parametre, o: OptionsGuides): ValeurGuide | null {
  const a = trouver(donnees.air.valeurs, p)
  const v = a?.[o.repere]
  return v === null || v === undefined ? null : { valeur: v, unite: 'mg/m³', source: o.repere.toUpperCase() }
}

export function valeurGuide(matrice: Matrice, p: Parametre, o: OptionsGuides): ValeurGuide | null {
  return matrice === 'eau' ? eau(p) : matrice === 'sol' ? sol(p, o) : air(p, o)
}

/** The guide value expressed in `unite` (the lab's, or the output one). */
export function valeurGuideEn(matrice: Matrice, p: Parametre, o: OptionsGuides, unite: string): { valeur: number; source: string } | null {
  const g = valeurGuide(matrice, p, o)
  if (!g) return null
  const f = facteurUnite(g.unite, unite, p.nom)
  return f === null ? null : { valeur: Number((g.valeur * f).toPrecision(12)), source: g.source }
}

// ---- Legend under the table -------------------------------------------------

export function legendeGuides(matrice: Matrice, o: OptionsGuides): { titre: string; sources: { code: string; libelle: string }[]; reference: string } {
  if (matrice === 'eau') {
    return {
      titre: 'Valeurs de comparaison retenues pour les eaux souterraines',
      sources: donnees.eau.sources,
      reference: `ERM, valeurs indicatives de comparaison pour les eaux souterraines (mise à jour du ${dateFr(donnees.eau.miseAJour)})`,
    }
  }
  if (matrice === 'sol') {
    return {
      titre: `Valeurs de comparaison retenues — métaux : ${o.metaux === 'sur site' ? 'réutilisation sur site' : 'usage hors site'} ; composés organiques : critères d'admission en installation de stockage de déchets inertes`,
      sources: donnees.sol.sources,
      reference: `ERM, valeurs indicatives de comparaison pour les sols (version d'octobre 2023)`,
    }
  }
  return {
    titre: `Valeurs de comparaison retenues — valeurs repères ${o.repere.toUpperCase()} pour l'air intérieur`,
    sources: [
      { code: 'R1, R2, R3', libelle: "Valeurs repères pour l'air intérieur de la méthodologie nationale de gestion des sites et sols pollués" },
      {
        code: 'Sources',
        libelle:
          "INERIS, rapport INERIS-21-204087-2706501-v1.0 du 21/10/2021, actualisation 2021 des valeurs repères R1, R2 et R3 ; HCSP, avis du 11 septembre 2025 relatif au tétrachloroéthylène",
      },
    ],
    reference: `ERM, valeurs repères R1, R2 et R3 pour l'air intérieur (mise à jour du ${dateFr(donnees.air.miseAJour)})`,
  }
}

function dateFr(iso: string): string {
  const [a, m, j] = iso.split('-')
  return j ? `${j}/${m}/${a}` : iso
}
