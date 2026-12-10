/**
 * Lab results delivered as an EQuIS EDD ("Electronic Data Deliverable"):
 * one row per result, not a sample × parameter table. ALcontrol / Eurofins
 * deliver it as an EFW2 workbook — EFW2LabRES (results), EFW2LabSMP and
 * EFW2FSample (samples), EFW2LabTST and EFW2LabBCH (tests, batches) — and
 * the export of a project database often covers years of monitoring, every
 * matrix together.
 *
 * Such a file is split into "parts": the samples of one campaign (dates
 * grouped by the dossier's rule, `rejoint`) and one matrix (groundwater,
 * soils, soil gas, indoor or ambient air). Each part reads like any lab
 * report (a `Lecture`), so the tools need nothing of their own; a part can
 * also be written back as a small CSV of the same layout (`extraireEdd`),
 * which is how a dossier hands one campaign of the file to a tool.
 *
 * The EDD names compounds in English and leaves families out: the usual
 * site-investigation compounds get the French names and families the labs'
 * French reports give, by CAS number, so that sums, COHV chains and
 * reference values work as for any other report.
 *
 * Pure: grids of raw cells in.
 */

import { rejoint, type Matrice as MatriceDossier } from '../dossier/donnees.ts'
import { jourIso } from '../format.ts'
import { lireDate } from '../suivi/dates.ts'
import { versMicrogrammes } from '../unites.ts'
import { LectureImpossible, lireMesure, type Cell, type Lecture, type Mesure, type Mode, type Parametre, type Point } from './parse.ts'

type Feuille = { nom: string; grille: Cell[][] }

/** The matrices an EDD part may be (not discharges). */
export type MatriceEdd = Exclude<MatriceDossier, 'rejet'>

export interface PartieEdd {
  /** Stable key of the part in its file: first sampling date and matrix ("2018-12-07|eau"). */
  extrait: string
  matrice: MatriceEdd
  /** First and last sampling dates (ISO), '' when the samples have none. */
  debut: string
  fin: string
  /** EQuIS sample codes (sys_sample_code) of the part. */
  codes: string[]
  lecture: Lecture
}

export interface LectureEdd {
  parties: PartieEdd[]
  /** What the reading left out or could not tell. */
  avertissements: string[]
}

// ---- Columns ----------------------------------------------------------------------------

/** "#\"sys_sample_code\"" → "sys_sample_code". */
const entete = (c: Cell) =>
  String(c ?? '')
    .replace(/[#"'\s]/g, '')
    .toLowerCase()

const texte = (c: Cell): string => {
  if (c === null || c === undefined) return ''
  if (c instanceof Date) return jourIso(c)
  return String(c).replace(/\s+/g, ' ').trim()
}

interface Table {
  cols: Map<string, number>
  lignes: Cell[][]
}

/** The table of a sheet whose header row (in the first rows) holds every column asked. */
function table(f: Feuille, requis: string[]): Table | null {
  for (let i = 0; i < Math.min(f.grille.length, 5); i++) {
    const cols = new Map<string, number>()
    f.grille[i].forEach((c, j) => {
      const k = entete(c)
      if (k && !cols.has(k)) cols.set(k, j)
    })
    if (requis.every((k) => cols.has(k))) return { cols, lignes: f.grille.slice(i + 1) }
  }
  return null
}

const RESULTATS = ['sys_sample_code', 'chemical_name', 'result_value']
const ECHANTILLONS = ['sys_sample_code', 'sample_date']

/** A workbook (or CSV) holding EQuIS results: one row per result. */
export function estEdd(feuilles: Feuille[]): boolean {
  return feuilles.some((f) => table(f, RESULTATS) !== null)
}

const val = (t: Table, r: Cell[], k: string): Cell => {
  const j = t.cols.get(k)
  return j === undefined ? null : r[j]
}
const txt = (t: Table, r: Cell[], k: string) => texte(val(t, r, k))

/** "20181207", a date cell, "07/12/2018" → "2018-12-07". */
function dateEdd(c: Cell): string {
  const t = texte(c)
  const m = /^(\d{4})(\d{2})(\d{2})$/.exec(t)
  if (m) return `${m[1]}-${m[2]}-${m[3]}`
  if (typeof c === 'number' && c > 19000000 && c < 21000000) return dateEdd(String(c))
  return lireDate(c instanceof Date ? c : typeof c === 'number' ? c : t) ?? ''
}

// ---- Samples ----------------------------------------------------------------------------

interface Echantillon {
  code: string
  nom: string
  date: string
  matriceCode: string
  type: string
}

/** "PZ1-WG-20181207" → "PZ1"; "Pz1-20261104" → "Pz1": the sample's point, without matrix and date. */
export function nomDuCode(code: string, matriceCode = ''): string {
  let n = code.trim()
  n = n.replace(/[-_ ]((19|20)\d{6})$/, '')
  if (matriceCode) n = n.replace(new RegExp(`[-_ ]${matriceCode.replace(/[^A-Za-z0-9]/g, '')}$`, 'i'), '')
  return n || code
}

function lireEchantillons(feuilles: Feuille[], res: Table): Map<string, Echantillon> {
  const parCode = new Map<string, Echantillon>()
  const completer = (t: Table, r: Cell[]) => {
    const code = txt(t, r, 'sys_sample_code')
    if (!code) return
    const e = parCode.get(code) ?? { code, nom: '', date: '', matriceCode: '', type: '' }
    // The field sample sheet names the point (sample_name, sys_loc_code); the lab's only codes it.
    e.nom ||= txt(t, r, 'sys_loc_code') || txt(t, r, 'sample_name')
    e.date ||= dateEdd(val(t, r, 'sample_date'))
    e.matriceCode ||= txt(t, r, 'sample_matrix_code').toUpperCase()
    e.type ||= txt(t, r, 'sample_type_code').toUpperCase()
    parCode.set(code, e)
  }
  // Field samples first (EFW2FSample: the point's name), then the lab's (EFW2LabSMP).
  const tables = feuilles
    .map((f) => ({ f, t: table(f, ECHANTILLONS) }))
    .filter((x): x is { f: Feuille; t: Table } => !!x.t && !x.t.cols.has('chemical_name'))
    .sort((a, b) => Number(b.t.cols.has('sample_name')) - Number(a.t.cols.has('sample_name')))
  for (const { t } of tables) for (const r of t.lignes) completer(t, r)
  // A flat table (a CSV of this module, ESBasic) carries the samples on each result row.
  for (const r of res.lignes) completer(res, r)
  for (const e of parCode.values()) e.nom = e.nom ? nomDuCode(e.nom) : nomDuCode(e.code.replace(/[-_ ]((19|20)\d{6})$/, ''), e.matriceCode)
  return parCode
}

// ---- Matrices ---------------------------------------------------------------------------

const CODES_EAU = /^(W|WG|GW|WS|SW|WW|WP|WL|WQ|LW|AQ|WATER|EAU|ESO|ESU)$/
const CODES_SOL = /^(S|SO|SE|SED|SL|SH|SB|SOIL|SOL|TS)$/
const CODES_GAZ = /^(GS|SG|SV|SGS|VAP|SOILGAS)$/
const CODES_AIR = /^(A|AA|AI|IA|OA|AO|AIR|VA)$/
/** Soil gas and sub-slab points: "SS1" (sub-slab), "PZA2", "VP3", "PG1". */
const NOM_GAZ = /^(SS|SSD|SSV|SG|SV|SBS|VP|PG|PGS|PZA|PA|PZR|SD)\s*[-_]?\d/i
const NOM_AIR = /^(AA|AI|AE|IA|OA|AMB|AIR|EXT|INT)\s*[-_]?\d|^(AE|AA|AI|EXT)$/i
const BLANC = /(^|[^a-z0-9])(tb|fb|eb)([^a-z]|$)|blanc|blank/i

/** The matrix of a sample: its EQuIS code, else its units; air samples split into soil gas and air by name. */
function matriceDe(e: Echantillon, unites: string[]): MatriceEdd | 'air?' {
  const c = e.matriceCode
  if (CODES_EAU.test(c)) return 'eau'
  if (CODES_SOL.test(c)) return 'sol'
  if (CODES_GAZ.test(c)) return 'gaz'
  if (CODES_AIR.test(c) || unites.some((u) => /m\s*[3³]|sample|support|[ée]ch/i.test(u))) {
    if (NOM_GAZ.test(e.nom)) return 'gaz'
    if (NOM_AIR.test(e.nom)) return 'air'
    return 'air?'
  }
  const u = unites.join(' ')
  if (/\/\s*kg/i.test(u)) return 'sol'
  return 'eau'
}

// ---- Compounds --------------------------------------------------------------------------

const METAUX = 'Métaux'
const COHV = 'COHV'
const HAP = 'HAP'
const BTEX = 'BTEX'
const HCT = 'Hydrocarbures totaux'
const CB = 'Chlorobenzènes'
const PFAS = 'PFAS'

/** French name and family of the usual compounds, by CAS number (names as French lab reports write them). */
const PAR_CAS: Record<string, [string, string]> = {
  // Metals and metalloids
  '7429-90-5': ['Aluminium', METAUX],
  '7440-36-0': ['Antimoine', METAUX],
  '7440-38-2': ['Arsenic', METAUX],
  '7440-39-3': ['Baryum', METAUX],
  '7440-41-7': ['Béryllium', METAUX],
  '7440-42-8': ['Bore', METAUX],
  '7440-43-9': ['Cadmium', METAUX],
  '7440-70-2': ['Calcium', METAUX],
  '7440-47-3': ['Chrome', METAUX],
  '18540-29-9': ['Chrome VI', METAUX],
  '7440-48-4': ['Cobalt', METAUX],
  '7440-50-8': ['Cuivre', METAUX],
  '7439-89-6': ['Fer', METAUX],
  '7439-92-1': ['Plomb', METAUX],
  '7439-95-4': ['Magnésium', METAUX],
  '7439-96-5': ['Manganèse', METAUX],
  '7439-97-6': ['Mercure', METAUX],
  '7439-98-7': ['Molybdène', METAUX],
  '7440-02-0': ['Nickel', METAUX],
  '7440-09-7': ['Potassium', METAUX],
  '7782-49-2': ['Sélénium', METAUX],
  '7440-22-4': ['Argent', METAUX],
  '7440-23-5': ['Sodium', METAUX],
  '7440-28-0': ['Thallium', METAUX],
  '7440-31-5': ['Étain', METAUX],
  '7440-62-2': ['Vanadium', METAUX],
  '7440-66-6': ['Zinc', METAUX],
  // BTEX and other aromatics
  '71-43-2': ['Benzène', BTEX],
  '108-88-3': ['Toluène', BTEX],
  '100-41-4': ['Ethylbenzène', BTEX],
  '95-47-6': ['o-Xylène', BTEX],
  '179601-23-1': ['m+p-Xylène', BTEX],
  '108-38-3': ['m-Xylène', BTEX],
  '106-42-3': ['p-Xylène', BTEX],
  '1330-20-7': ['Xylènes', BTEX],
  '100-42-5': ['Styrène', 'Composés aromatiques'],
  '98-82-8': ['Isopropylbenzène (cumène)', 'Composés aromatiques'],
  '95-63-6': ['1,2,4-Triméthylbenzène', 'Composés aromatiques'],
  '108-67-8': ['1,3,5-Triméthylbenzène', 'Composés aromatiques'],
  '1634-04-4': ['Méthyl tert-butyl éther (MTBE)', 'Composés oxygénés'],
  // Chlorinated solvents and brominated compounds
  '127-18-4': ['Tétrachloroéthylène', COHV],
  '79-01-6': ['Trichloroéthylène', COHV],
  '75-35-4': ['1,1-Dichloroéthylène', COHV],
  '156-59-2': ['cis-1,2-Dichloroéthylène', COHV],
  '156-60-5': ['trans-1,2-Dichloroéthylène', COHV],
  '540-59-0': ['Somme des 1,2-dichloroéthylènes (cis + trans)', COHV],
  '75-01-4': ['Chlorure de vinyle', COHV],
  '67-72-1': ['Hexachloroéthane', COHV],
  '79-34-5': ['1,1,2,2-Tétrachloroéthane', COHV],
  '630-20-6': ['1,1,1,2-Tétrachloroéthane', COHV],
  '71-55-6': ['1,1,1-Trichloroéthane', COHV],
  '79-00-5': ['1,1,2-Trichloroéthane', COHV],
  '75-34-3': ['1,1-Dichloroéthane', COHV],
  '107-06-2': ['1,2-Dichloroéthane', COHV],
  '75-00-3': ['Chloroéthane', COHV],
  '56-23-5': ['Tétrachlorométhane', COHV],
  '67-66-3': ['Trichlorométhane (chloroforme)', COHV],
  '75-09-2': ['Dichlorométhane', COHV],
  '74-87-3': ['Chlorométhane', COHV],
  '96-18-4': ['1,2,3-Trichloropropane', COHV],
  '78-87-5': ['1,2-Dichloropropane', COHV],
  '142-28-9': ['1,3-Dichloropropane', COHV],
  '542-75-6': ['1,3-Dichloropropène', COHV],
  '10061-01-5': ['cis-1,3-Dichloropropène', COHV],
  '10061-02-6': ['trans-1,3-Dichloropropène', COHV],
  '87-68-3': ['Hexachlorobutadiène', COHV],
  '75-25-2': ['Bromoforme', COHV],
  '124-48-1': ['Dibromochlorométhane', COHV],
  '75-27-4': ['Bromodichlorométhane', COHV],
  '106-93-4': ['1,2-Dibromoéthane', COHV],
  '74-83-9': ['Bromométhane', COHV],
  // Chlorobenzenes
  '108-90-7': ['Chlorobenzène', CB],
  '95-50-1': ['1,2-Dichlorobenzène', CB],
  '541-73-1': ['1,3-Dichlorobenzène', CB],
  '106-46-7': ['1,4-Dichlorobenzène', CB],
  '120-82-1': ['1,2,4-Trichlorobenzène', CB],
  '87-61-6': ['1,2,3-Trichlorobenzène', CB],
  '118-74-1': ['Hexachlorobenzène', CB],
  // PAH
  '91-20-3': ['Naphtalène', HAP],
  '208-96-8': ['Acénaphtylène', HAP],
  '83-32-9': ['Acénaphtène', HAP],
  '86-73-7': ['Fluorène', HAP],
  '85-01-8': ['Phénanthrène', HAP],
  '120-12-7': ['Anthracène', HAP],
  '206-44-0': ['Fluoranthène', HAP],
  '129-00-0': ['Pyrène', HAP],
  '56-55-3': ['Benzo(a)anthracène', HAP],
  '218-01-9': ['Chrysène', HAP],
  '205-99-2': ['Benzo(b)fluoranthène', HAP],
  '207-08-9': ['Benzo(k)fluoranthène', HAP],
  '50-32-8': ['Benzo(a)pyrène', HAP],
  '53-70-3': ['Dibenzo(a,h)anthracène', HAP],
  '191-24-2': ['Benzo(g,h,i)pérylène', HAP],
  '193-39-5': ['Indéno(1,2,3-cd)pyrène', HAP],
  // PFAS
  '375-22-4': ['Acide perfluorobutanoïque (PFBA)', PFAS],
  '2706-90-3': ['Acide perfluoropentanoïque (PFPeA)', PFAS],
  '307-24-4': ['Acide perfluorohexanoïque (PFHxA)', PFAS],
  '375-85-9': ['Acide perfluoroheptanoïque (PFHpA)', PFAS],
  '335-67-1': ['Acide perfluorooctanoïque (PFOA)', PFAS],
  '375-95-1': ['Acide perfluorononanoïque (PFNA)', PFAS],
  '335-76-2': ['Acide perfluorodécanoïque (PFDA)', PFAS],
  '375-73-5': ['Acide perfluorobutanesulfonique (PFBS)', PFAS],
  '355-46-4': ['Acide perfluorohexanesulfonique (PFHxS)', PFAS],
  '1763-23-1': ['Acide perfluorooctanesulfonique (PFOS)', PFAS],
  '27619-97-2': ['Acide 6:2 fluorotélomère sulfonique (6:2 FTS)', PFAS],
  // Inorganic
  '57-12-5': ['Cyanures totaux', 'Composés inorganiques'],
  '14797-55-8': ['Nitrates', 'Composés inorganiques'],
  '14797-65-0': ['Nitrites', 'Composés inorganiques'],
  '14808-79-8': ['Sulfates', 'Composés inorganiques'],
  '16887-00-6': ['Chlorures', 'Composés inorganiques'],
}

/** Names of the sums and fractions EQuIS codes without a CAS number. */
function sansCas(nom: string, code: string): [string, string, boolean] | null {
  const t = `${code} ${nom}`
  const c = /C\s*(\d+)\s*[-–]\s*C?\s*(\d+)/i.exec(nom) ?? /C\s*(\d+)\s*[-–]\s*C?\s*(\d+)/i.exec(code)
  if (c && /oil|hydrocarb|tph|fraction|-tot\b|mineral|c\d+\s*-\s*c\d+/i.test(t)) {
    const [a, b] = [Number(c[1]), Number(c[2])]
    const famille = a < 10 ? 'Hydrocarbures volatils' : HCT
    if (/total|oil|mineral|tph/i.test(nom) || (a === 10 && b === 40)) return [`Hydrocarbures totaux C${a}-C${b}`, famille, false]
    return [`Fraction C${a}-C${b}`, famille, false]
  }
  if (/^btex$|total\s*btex|sum\s*btex/i.test(code) || /total\s*btex|sum\s*btex/i.test(nom)) return ['BTEX totaux', BTEX, true]
  const hap = /(\d+)\s*PAH|PAH[-\s]*(\d+)|TPAH[-\s]*\D*(\d+)/i.exec(t)
  if (hap && /sum|total|tpah/i.test(t)) {
    const n = hap[1] ?? hap[2] ?? hap[3]
    const qui = /epa/i.test(nom) ? ' (EPA)' : /vrom|ovam/i.test(t) ? ' (VROM)' : ''
    return [`Somme des ${n} HAP${qui}`, HAP, true]
  }
  if (/sum|total/i.test(nom) && /cohv|chlorinated|voc|cov/i.test(t)) return [`Somme des COHV`, COHV, true]
  return null
}

const SOMME = /^(sum|total|somme)\b|\btotal\b/i
const premiereMajuscule = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

/** The parameter of a result row, French name and family when the compound is known. */
function parametreDe(nomBrut: string, casBrut: string, uniteBrute: string, fractionCode: string): Omit<Parametre, 'cle'> {
  const cas = /^\d{2,7}-\d{2}-\d$/.test(casBrut) ? casBrut : ''
  const connu = cas ? PAR_CAS[cas] : undefined
  let nom: string
  let famille: string
  let somme: boolean
  if (connu) {
    ;[nom, famille] = connu
    somme = /^(somme|xyl[eè]nes$)/i.test(nom)
  } else {
    const s = sansCas(nomBrut, casBrut)
    if (s) [nom, famille, somme] = s
    else {
      nom = premiereMajuscule(nomBrut.replace(/(\d) (\d)/g, '$1,$2').replace(/(\d) (\d)/g, '$1,$2'))
      famille = ''
      somme = SOMME.test(nomBrut)
    }
  }
  // Dissolved metals (filtered water): a family of their own, as French reports have it.
  if (fractionCode === 'D' && famille === METAUX) famille = 'Métaux dissous'
  else if (fractionCode === 'D' && !famille) nom = `${nom} (dissous)`
  const unite = uniteEdd(uniteBrute)
  return { famille, nom, cas, unite, versMicrogrammes: versMicrogrammes(unite), somme }
}

/** "ug/l" → "µg/l", "ug/sample" → "µg/support" (a mass on the sampling support, to convert). */
export function uniteEdd(u: string): string {
  return u
    .trim()
    .replace(/^u\s*g/i, 'µg')
    .replace(/^mcg/i, 'µg')
    .replace(/\/\s*(sample|samp|smp)$/i, '/support')
    .replace(/\/\s*L$/, '/l')
}

// ---- Reading ----------------------------------------------------------------------------

interface Resultat {
  code: string
  cle: string
  parametre: Parametre
  mesure: Mesure
}

const format = (x: number) => String(Number(x.toPrecision(6))).replace('.', ',')

/** The result of a row: the value when detected, else "<" the reporting limit. */
function mesureDe(t: Table, r: Cell[]): Mesure | null {
  const detecte = txt(t, r, 'detect_flag').toUpperCase()
  const qualif = txt(t, r, 'lab_qualifiers').toUpperCase()
  const brut = val(t, r, 'result_value')
  const lu = texte(brut) ? lireMesure(typeof brut === 'number' ? brut : texte(brut)) : null
  const nonDetecte = detecte === 'N' || (!detecte && /\bU\b|</.test(qualif)) || lu?.inferieur
  if (lu && !nonDetecte) return { brut: format(lu.valeur!), valeur: lu.valeur, inferieur: false }
  const limite =
    [val(t, r, 'reporting_detection_limit'), val(t, r, 'quantitation_limit'), val(t, r, 'method_detection_limit')]
      .map((c) => (texte(c) ? lireMesure(typeof c === 'number' ? c : texte(c)) : null))
      .find((m) => m && m.valeur !== null) ?? (lu && nonDetecte ? lu : null)
  if (!limite || limite.valeur === null) return null
  return { brut: `<${format(limite.valeur)}`, valeur: limite.valeur, inferieur: true }
}

/** A result row is a target result the lab reports (not a surrogate, a spike or a TIC). */
function retenu(t: Table, r: Cell[]): boolean {
  const type = txt(t, r, 'result_type_code').toUpperCase()
  if (type && type !== 'TRG') return false
  const rapporte = txt(t, r, 'reportable_result').toUpperCase()
  return rapporte !== 'NO' && rapporte !== 'N'
}

/**
 * Every part of an EDD: campaigns (dates grouped as the dossier does) ×
 * matrices. Most recent campaign first, groundwater before the other
 * matrices within a campaign.
 */
export function lireEdd(feuilles: Feuille[]): LectureEdd {
  const avec = feuilles.map((f) => ({ f, t: table(f, RESULTATS) })).filter((x): x is { f: Feuille; t: Table } => !!x.t)
  if (!avec.length) throw new LectureImpossible("Aucune table de résultats EQuIS (sys_sample_code, chemical_name, result_value) dans ce fichier.")
  const avertissements: string[] = []
  // The largest results table (EFW2LabRES).
  const { f: feuilleRes, t: res } = avec.sort((a, b) => b.t.lignes.length - a.t.lignes.length)[0]
  const echantillons = lireEchantillons(feuilles, res)

  // 1. Results, with a parameter each; one result per sample and parameter.
  const resultats: Resultat[] = []
  const vus = new Map<string, number>()
  let ignores = 0
  for (const r of res.lignes) {
    const nom = txt(res, r, 'chemical_name')
    const code = txt(res, r, 'sys_sample_code')
    if (!nom || !code) continue
    if (!retenu(res, r)) continue
    const mesure = mesureDe(res, r)
    if (!mesure) {
      ignores++
      continue
    }
    // "D": on the filtered water (dissolved metals), a measurement of its own beside the total.
    const p = parametreDe(nom, txt(res, r, 'cas_rn'), txt(res, r, 'result_unit'), txt(res, r, 'total_or_dissolved').toUpperCase())
    const cle = `${p.famille}|${p.nom}|${p.unite}`.toLowerCase()
    const parametre: Parametre = { cle, ...p }
    // The same result in two reports of one campaign (a sample sent twice): the detected value wins, else the first.
    const k = `${code}\u0000${cle}`
    const deja = vus.get(k)
    if (deja !== undefined) {
      if (resultats[deja].mesure.inferieur && !mesure.inferieur) resultats[deja] = { code, cle, parametre, mesure }
      continue
    }
    vus.set(k, resultats.length)
    resultats.push({ code, cle, parametre, mesure })
  }
  if (!resultats.length) throw new LectureImpossible(`Aucun résultat exploitable dans la table « ${feuilleRes.nom} ».`)
  if (ignores) avertissements.push(`${ignores} résultat${ignores > 1 ? 's' : ''} sans valeur ni limite de quantification, non repris.`)

  // 2. Samples: their matrix, then campaigns (dates grouped), then parts.
  const unitesParCode = new Map<string, Set<string>>()
  for (const x of resultats) (unitesParCode.get(x.code) ?? unitesParCode.set(x.code, new Set()).get(x.code)!).add(x.parametre.unite)
  const codes = [...unitesParCode.keys()]
  for (const c of codes) if (!echantillons.has(c)) echantillons.set(c, { code: c, nom: nomDuCode(c), date: '', matriceCode: '', type: '' })
  const matrice = new Map<string, MatriceEdd | 'air?'>(codes.map((c) => [c, matriceDe(echantillons.get(c)!, [...unitesParCode.get(c)!])]))

  const dates = [...new Set(codes.map((c) => echantillons.get(c)!.date).filter(Boolean))].sort()
  const groupes: { debut: string; fin: string }[] = []
  for (const d of dates) {
    const g = groupes[groupes.length - 1]
    if (g && rejoint(g.debut, g.fin, d)) g.fin = d > g.fin ? d : g.fin
    else groupes.push({ debut: d, fin: d })
  }
  const groupeDe = (date: string) => (date ? groupes.findIndex((g) => date >= g.debut && date <= g.fin) : -1)
  const sansDate = codes.filter((c) => !echantillons.get(c)!.date)
  if (sansDate.length) avertissements.push(`${sansDate.length} échantillon${sansDate.length > 1 ? 's' : ''} sans date de prélèvement : regroupé${sansDate.length > 1 ? 's' : ''} à part.`)

  const ORDRE: MatriceEdd[] = ['eau', 'sol', 'gaz', 'air']
  const parties: PartieEdd[] = []
  for (let g = -1; g < groupes.length; g++) {
    const duGroupe = codes.filter((c) => groupeDe(echantillons.get(c)!.date) === g)
    if (!duGroupe.length) continue
    // Air samples of unknown kind: blanks go with every air part of the campaign, the others to air
    // (or to soil gas when the campaign holds only soil gas).
    const definies = new Set(duGroupe.map((c) => matrice.get(c)).filter((m): m is MatriceEdd => m !== 'air?'))
    const flous = duGroupe.filter((c) => matrice.get(c) === 'air?')
    const blancs = flous.filter((c) => BLANC.test(echantillons.get(c)!.nom) || /^(TB|FB|EB)$/.test(echantillons.get(c)!.type))
    const airDefaut: MatriceEdd = definies.has('gaz') && !definies.has('air') ? 'gaz' : 'air'
    for (const c of flous) if (!blancs.includes(c)) matrice.set(c, airDefaut)
    const presentes = ORDRE.filter((m) => duGroupe.some((c) => matrice.get(c) === m))
    if (!presentes.some((m) => m === 'gaz' || m === 'air') && blancs.length) presentes.push(airDefaut)
    for (const m of presentes) {
      const membres = duGroupe.filter((c) => matrice.get(c) === m || ((m === 'gaz' || m === 'air') && blancs.includes(c)))
      const lecture = lecturePartie(membres, echantillons, resultats)
      const ds = membres.map((c) => echantillons.get(c)!.date).filter(Boolean).sort()
      parties.push({ extrait: `${ds[0] ?? ''}|${m}`, matrice: m, debut: ds[0] ?? '', fin: ds[ds.length - 1] ?? '', codes: membres, lecture: { ...lecture, feuille: feuilleRes.nom } })
    }
  }
  parties.sort((a, b) => (b.debut || '0').localeCompare(a.debut || '0') || ORDRE.indexOf(a.matrice) - ORDRE.indexOf(b.matrice))
  return { parties, avertissements }
}

const jjmm = (iso: string) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}` : '')

/** One part as a lab reading: its samples as points, parameters in a stable order. */
function lecturePartie(membres: string[], echantillons: Map<string, Echantillon>, resultats: Resultat[]): Lecture {
  const dans = new Set(membres)
  const siens = resultats.filter((x) => dans.has(x.code))
  // Points: one per sample; a point sampled twice in the campaign is told apart by its date.
  const tri = [...membres].sort((a, b) => {
    const ea = echantillons.get(a)!
    const eb = echantillons.get(b)!
    return ea.date.localeCompare(eb.date) || ea.nom.localeCompare(eb.nom, 'fr', { numeric: true })
  })
  const compte = new Map<string, number>()
  for (const c of tri) compte.set(echantillons.get(c)!.nom.toLowerCase(), (compte.get(echantillons.get(c)!.nom.toLowerCase()) ?? 0) + 1)
  const points: Point[] = []
  const nomDe = new Map<string, string>()
  for (const c of tri) {
    const e = echantillons.get(c)!
    let nom = compte.get(e.nom.toLowerCase())! > 1 && e.date ? `${e.nom} (${jjmm(e.date)})` : e.nom
    for (let k = 2; points.some((p) => p.nom === nom); k++) nom = `${e.nom} (${k})`
    nomDe.set(c, nom)
    points.push({ nom, libelles: { CM: c }, ...(e.date ? { date: e.date } : {}) })
  }
  // Parameters: by family, in the order of the families' first appearance, compounds in file order.
  const parametres: Parametre[] = []
  const parCle = new Map<string, Parametre>()
  for (const x of siens) if (!parCle.has(x.cle)) parCle.set(x.cle, x.parametre)
  const familles: string[] = []
  for (const p of parCle.values()) if (!familles.includes(p.famille)) familles.push(p.famille)
  for (const f of familles) {
    const duBloc = [...parCle.values()].filter((p) => p.famille === f)
    // Sums after their compounds.
    parametres.push(...duBloc.filter((p) => !p.somme), ...duBloc.filter((p) => p.somme))
  }
  const valeurs: Lecture['valeurs'] = { CM: {}, CC: {} }
  for (const x of siens) (valeurs.CM[nomDe.get(x.code)!] ??= {})[x.cle] = x.mesure
  const unites = [...new Set(parametres.map((p) => p.unite))]
  const support = unites.some((u) => /\/\s*support$/i.test(u))
  const concentration = !support && unites.some((u) => /g\s*\/\s*N?m\s*[3³]/i.test(u))
  return {
    points,
    parametres: { CM: parametres, CC: [] },
    valeurs,
    coucheControle: false,
    lignesIgnorees: [],
    unites,
    mode: support ? 'support' : concentration ? 'concentration' : 'tout',
  }
}

/**
 * The reading `lireClasseur` gives of an EDD: for `tout`, the most recent
 * groundwater part (else soils, else any); for air modes, the most recent
 * soil gas or air part with results in that mode's units.
 */
export function lectureEddPourMode(feuilles: Feuille[], mode: Mode): Lecture {
  const { parties } = lireEdd(feuilles)
  const air = (p: PartieEdd) => p.matrice === 'gaz' || p.matrice === 'air'
  if (mode === 'tout') {
    const p = parties.find((x) => x.matrice === 'eau') ?? parties.find((x) => x.matrice === 'sol') ?? parties[0]
    return p.lecture
  }
  const p = parties.find((x) => air(x) && x.lecture.mode === mode)
  if (!p) throw new LectureImpossible(mode === 'support' ? 'Aucun résultat en masse par support dans ce fichier.' : 'Aucune concentration dans l’air dans ce fichier.')
  return p.lecture
}

// ---- Parts as files ---------------------------------------------------------------------

const COLONNES_CSV = [
  'sys_sample_code',
  'sample_name',
  'sample_date',
  'sample_matrix_code',
  'sample_type_code',
  'cas_rn',
  'chemical_name',
  'total_or_dissolved',
  'result_value',
  'detect_flag',
  'reporting_detection_limit',
  'result_unit',
  'result_type_code',
  'reportable_result',
]

const champ = (s: string) => (/[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s)

/**
 * The rows of one part (by its key, `extrait`) as a CSV of the same EQuIS
 * columns: read back by `lireEdd`, it gives that part alone. Null when the
 * file has no such part.
 */
export function extraireEdd(feuilles: Feuille[], extrait: string): string | null {
  const partie = lireEdd(feuilles).parties.find((p) => p.extrait === extrait)
  if (!partie) return null
  const avec = feuilles.map((f) => table(f, RESULTATS)).filter((t): t is Table => !!t)
  const res = avec.sort((a, b) => b.lignes.length - a.lignes.length)[0]
  const echantillons = lireEchantillons(feuilles, res)
  const dans = new Set(partie.codes)
  const lignes = [COLONNES_CSV.join(';')]
  for (const r of res.lignes) {
    const code = txt(res, r, 'sys_sample_code')
    if (!dans.has(code)) continue
    const e = echantillons.get(code)
    const ligne = COLONNES_CSV.map((k) => {
      if (k === 'sample_name') return e?.nom ?? ''
      if (k === 'sample_date') return (e?.date ?? '').replace(/-/g, '')
      if (k === 'sample_matrix_code') return e?.matriceCode ?? ''
      if (k === 'sample_type_code') return e?.type ?? ''
      return txt(res, r, k)
    })
    lignes.push(ligne.map(champ).join(';'))
  }
  return lignes.join('\r\n')
}

const MOIS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.']
const LIBELLE_MATRICE: Record<MatriceEdd, string> = { eau: 'eaux', sol: 'sols', gaz: 'gaz du sol', air: 'air' }

/** "2018-12-07|eau" → "7 déc. 2018, eaux" (two campaigns of one month stay apart). */
export function libelleExtrait(extrait: string): string {
  const [date, m] = extrait.split('|')
  const quand = date ? `${Number(date.slice(8, 10))} ${MOIS[Number(date.slice(5, 7)) - 1] ?? ''} ${date.slice(0, 4)}` : 'sans date'
  return `${quand}, ${LIBELLE_MATRICE[m as MatriceEdd] ?? m}`
}

/** The name of a part's file: "export.xlsx" → "export (déc. 2018, eaux).csv". */
export function nomExtrait(nomFichier: string, extrait: string): string {
  return `${nomFichier.replace(/\.[^.]+$/, '')} (${libelleExtrait(extrait).replace(/[/\\:*?"<>|]/g, '-')}).csv`
}
