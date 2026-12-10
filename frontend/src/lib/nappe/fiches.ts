/**
 * Reads groundwater sampling sheets ("Fiche de prélèvement d'eau
 * souterraine"), one well per tab: the well, the date, the purge readings
 * of the multiparameter probe and what was noted on site.
 *
 * Nothing is tied to fixed cells, since rows shift from one sheet to the
 * next (a longer purge, an extra remark): the purge table is found by its
 * header row (a "pH" cell next to a redox cell), its columns by their
 * headings, and the well details by their labels ("Piézomètre :",
 * "Date :"…), the value being the first filled cell to the right.
 *
 * The value retained for each parameter is the one of the last complete
 * reading (end of purge, just before sampling). A parameter missing on that
 * reading ("n.m") takes its last earlier value, flagged as such. Template
 * rows left blank — or holding only a formula result, such as the
 * "corrected redox" of an empty row — are not readings.
 *
 * Pure: takes grids of raw cell values.
 */

import type { Cell } from '../resultats/parse.ts'
import { jourIso } from '../format.ts'

export type ParamTerrain = 'ph' | 'orp' | 'od' | 'ce' | 't'

export const PARAMS_TERRAIN: { id: ParamTerrain; libelle: string; unite: string }[] = [
  { id: 'ph', libelle: 'pH', unite: 'unité pH' },
  { id: 'orp', libelle: 'Potentiel redox mesuré', unite: 'mV' },
  { id: 'od', libelle: 'Oxygène dissous', unite: 'mg/l' },
  { id: 'ce', libelle: 'Conductivité', unite: 'µS/cm' },
  { id: 't', libelle: 'Température', unite: '°C' },
]

export interface Lecture {
  duree: number | null
  volume: number | null
  ph: number | null
  orp: number | null
  /** Corrected redox as written on the sheet (often a formula). */
  ehFiche: number | null
  od: number | null
  ce: number | null
  t: number | null
  niveau: number | null
  turbidite: string
  couleur: string
  odeur: string
  remarque: string
}

export interface ValeurFinale {
  valeur: number
  /** Taken from an earlier reading, the parameter not being measured at the end of the purge. */
  anterieure: boolean
}

export type Stabilite = 'stable' | 'instable' | 'insuffisant'

export interface Tolerances {
  ph: number
  orp: number
  od: number
  /** Relative, in %, above 500 µS/cm. */
  ce: number
  /** Relative, in %, below 500 µS/cm. */
  ceFaible: number
  t: number
}

/** The criteria printed on the ERM sheet (and in most low-flow purge guides). */
export const TOLERANCES_DEFAUT: Tolerances = { ph: 0.2, orp: 10, od: 0.3, ce: 2, ceFaible: 5, t: 0.5 }

export interface FicheTerrain {
  onglet: string
  ouvrage: string
  /** ISO date, or the text as written. */
  date: string
  prelevePar: string
  /** Initial static level, depth below the measuring point (m). */
  niveauStatique: number | null
  /** Elevation of the measuring point (m NGF). */
  altitudeRepere: number | null
  /** Hydraulic head (m NGF): the water level elevation written on the
   *  sheet, else the measuring point elevation minus the static level. */
  charge: number | null
  /** Water level elevation (m NGF), for the hydraulic gradient. */
  coteNiveau: number | null
  flottant: string
  profondeurPompage: number | null
  /** Sampled interval below the measuring point (m), when the sheet gives one ("8 - 9 m"); else the pump's depth twice. */
  prelevement?: { haut: number; bas: number } | null
  /**
   * Pump placed from the bottom of the well ("fond - 1 m"): how far above it (m). Turned into a depth
   * with the well's depth of the sheet; kept when the sheet does not give it (the log's may).
   */
  pompeSousFond?: number | null
  /** How the sampling depth was read, for the reader ("fond - 1 m, ouvrage de 9,5 m"). */
  notePrelevement?: string
  /** Screened interval, depth below the measuring point (m). Missing on sheets read by older versions. */
  crepine?: { haut: number; bas: number } | null
  /** Depth of the well (m). Missing on sheets read by older versions. */
  profondeurOuvrage?: number | null
  debitPurge: number | null
  typePompe: string
  substances: string
  sonde: string
  calibration: string
  derive: string
  lectures: Lecture[]
  /** Index of the reading retained (end of purge), -1 when none. */
  ligneFinale: number
  finale: Partial<Record<ParamTerrain, ValeurFinale>>
  stabilite: Partial<Record<ParamTerrain, Stabilite>>
  /** Offset added to the measured redox on the sheet (corrected − measured), mV. */
  decalage: number | null
  tolerances: Tolerances
  /** Distinct colours, odours, turbidities and remarks noted during the purge. */
  observations: string[]
  /** Sheet with no reading at all (template copied, well not sampled). */
  vide: boolean
}

function texte(c: Cell): string {
  if (c === null || c === undefined) return ''
  if (c instanceof Date) return jourIso(c)
  return String(c).replace(/\s+/g, ' ').trim()
}

const SANS_MESURE = /^(-|n\.?\s*[amd]\.?|nm|na|nd|\/|—|–|\?)$/i

function nombre(c: Cell): number | null {
  if (typeof c === 'number') return Number.isFinite(c) ? c : null
  const t = texte(c)
  if (!t || SANS_MESURE.test(t)) return null
  const n = t.replace(/\s/g, '').replace(',', '.')
  return /^[-+]?\d*\.?\d+(e[-+]?\d+)?$/i.test(n) ? Number(n) : null
}

/** Excel serial date (1900 system) or Date → ISO date. */
function dateIso(c: Cell): string {
  // SheetJS builds dates at local midnight; keep the calendar day.
  if (c instanceof Date) return jourIso(c)
  if (typeof c === 'number' && c > 20000 && c < 80000) {
    return new Date(Date.UTC(1899, 11, 30) + Math.round(c) * 86400000).toISOString().slice(0, 10)
  }
  return texte(c)
}

/** First filled cell right of the label matching `motif`. */
function apres(grille: Cell[][], motif: RegExp, portee = 6): Cell {
  for (const ligne of grille) {
    for (let j = 0; j < ligne.length; j++) {
      if (!motif.test(texte(ligne[j]))) continue
      for (let k = j + 1; k < Math.min(ligne.length, j + 1 + portee); k++) {
        if (texte(ligne[k])) return ligne[k]
      }
    }
  }
  return null
}

const COLONNES: [keyof Lecture, RegExp][] = [
  ['duree', /dur[ée]e|temps/i],
  ['volume', /volume/i],
  ['ph', /^ph\b/i],
  ['ehFiche', /(redox|orp|potentiel).*(corrig|enh|she)|^eh\b/i],
  ['orp', /redox|orp|potentiel/i],
  ['od', /oxyg|^o2\b|^od\b/i],
  ['ce', /conductiv/i],
  ['t', /^t\s*°|^t°|temp[ée]rature|^t\s*\(/i],
  ['niveau', /niveau/i],
  ['turbidite', /turbidit/i],
  ['couleur', /couleur/i],
  ['odeur', /odeur/i],
  ['remarque', /remarque|observation/i],
]

function enTete(grille: Cell[][]): number {
  for (let i = 0; i < grille.length; i++) {
    const r = grille[i] ?? []
    if (r.some((c) => /^ph$/i.test(texte(c))) && r.some((c) => /redox|orp|potentiel/i.test(texte(c)))) return i
  }
  return -1
}

/** "± 0,2", "± 2%\n± 5% si <500µS/cm", "± 10 mV" → numbers. */
function lireTolerances(ligne: Cell[], col: Partial<Record<keyof Lecture, number>>): Tolerances {
  const tol = { ...TOLERANCES_DEFAUT }
  const lire = (j: number | undefined) =>
    j === undefined
      ? []
      : [...texte(ligne[j]).matchAll(/±\s*([0-9]+(?:[.,][0-9]+)?)/g)].map((m) => Number(m[1].replace(',', '.')))
  const [ph] = lire(col.ph)
  const [orp] = lire(col.orp)
  const [od] = lire(col.od)
  const [ce, ceFaible] = lire(col.ce)
  const [t] = lire(col.t)
  if (ph) tol.ph = ph
  if (orp) tol.orp = orp
  if (od) tol.od = od
  if (ce) tol.ce = ce
  if (ceFaible) tol.ceFaible = ceFaible
  if (t) tol.t = t
  return tol
}

const MESURES: ParamTerrain[] = ['ph', 'orp', 'od', 'ce', 't']

function stabilite(serie: number[], p: ParamTerrain, tol: Tolerances): Stabilite {
  if (serie.length < 3) return 'insuffisant'
  const derniers = serie.slice(-3)
  for (let k = 1; k < derniers.length; k++) {
    const a = derniers[k - 1]
    const b = derniers[k]
    const ecart = Math.abs(b - a)
    const limite = p === 'ce' ? (Math.abs(a) * (Math.abs(a) < 500 ? tol.ceFaible : tol.ce)) / 100 : tol[p]
    if (ecart > limite + 1e-9) return 'instable'
  }
  return 'stable'
}

export function lireFiche(grille: Cell[][], onglet: string): FicheTerrain | null {
  const h = enTete(grille)
  if (h < 0) return null
  const ligneEnTete = grille[h]
  const col: Partial<Record<keyof Lecture, number>> = {}
  ligneEnTete.forEach((c, j) => {
    const t = texte(c)
    if (!t) return
    for (const [cle, motif] of COLONNES) {
      if (col[cle] !== undefined || !motif.test(t)) continue
      // The measured redox is the redox column that is not the corrected one.
      if (cle === 'orp' && COLONNES[3][1].test(t)) continue
      col[cle] = j
      break
    }
  })

  const lectures: Lecture[] = []
  let tolerances = TOLERANCES_DEFAUT
  let vides = 0
  for (let i = h + 1; i < grille.length && vides < 4; i++) {
    const r = grille[i] ?? []
    if (/rappel|jug[ée]s? stables?/i.test(r.map(texte).join(' '))) {
      tolerances = lireTolerances(r, col)
      break
    }
    const num = (k: keyof Lecture) => (col[k] === undefined ? null : nombre(r[col[k]!]))
    const txt = (k: keyof Lecture) => {
      const t = col[k] === undefined ? '' : texte(r[col[k]!])
      return t === '-' ? '' : t
    }
    const l: Lecture = {
      duree: num('duree'),
      volume: num('volume'),
      ph: num('ph'),
      orp: num('orp'),
      ehFiche: num('ehFiche'),
      od: num('od'),
      ce: num('ce'),
      t: num('t'),
      niveau: num('niveau'),
      turbidite: txt('turbidite'),
      couleur: txt('couleur'),
      odeur: txt('odeur'),
      remarque: txt('remarque'),
    }
    if (!r.some((c) => texte(c))) {
      vides++
      continue
    }
    vides = 0
    lectures.push(l)
  }

  const mesuree = (l: Lecture) => MESURES.some((p) => l[p] !== null)
  const complete = (l: Lecture) => (['ph', 'orp', 'ce', 't'] as const).filter((p) => l[p] !== null).length >= 2
  let ligneFinale = -1
  for (let k = lectures.length - 1; k >= 0 && ligneFinale < 0; k--) if (complete(lectures[k])) ligneFinale = k
  for (let k = lectures.length - 1; k >= 0 && ligneFinale < 0; k--) if (mesuree(lectures[k])) ligneFinale = k

  const finale: FicheTerrain['finale'] = {}
  const stab: FicheTerrain['stabilite'] = {}
  if (ligneFinale >= 0) {
    const retenues = lectures.slice(0, ligneFinale + 1)
    for (const p of MESURES) {
      const serie = retenues.map((l) => l[p]).filter((v): v is number => v !== null)
      const derniere = retenues[ligneFinale][p]
      if (derniere !== null) finale[p] = { valeur: derniere, anterieure: false }
      else if (serie.length) finale[p] = { valeur: serie[serie.length - 1], anterieure: true }
      if (serie.length) stab[p] = stabilite(serie, p, tolerances)
    }
  }

  const ecarts = lectures.filter((l) => l.orp !== null && l.ehFiche !== null).map((l) => l.ehFiche! - l.orp!)
  ecarts.sort((a, b) => a - b)
  const decalage = ecarts.length ? Math.round(ecarts[Math.floor(ecarts.length / 2)] * 10) / 10 : null

  const observations: string[] = []
  const vu = new Set<string>()
  const noter = (prefixe: string, v: string) => {
    if (!v || /^(-|non|aucune?|ras|néant)$/i.test(v)) return
    const t = `${prefixe}${v}`
    if (!vu.has(t.toLowerCase())) {
      vu.add(t.toLowerCase())
      observations.push(t)
    }
  }
  for (const l of lectures.slice(0, ligneFinale + 1)) {
    noter('Turbidité : ', l.turbidite)
    noter('Couleur : ', l.couleur)
    noter('Odeur : ', l.odeur)
    noter('', l.remarque)
  }

  const nomCellule = texte(apres(grille, /^pi[ée]zom[èe]tre\s*:?$|^ouvrage\s*:?$|^point de pr[ée]l[èe]vement\s*:?$/i))
  // The initial static level, before the purge, when the sheet gives both.
  const niveauStatique = nombre(apres(grille, /niveau statique initial/i)) ?? nombre(apres(grille, /niveau statique/i))
  const altitudeRepere = nombre(
    apres(grille, /(altitude|altim[ée]trie|cote)\b.*\b(rep[èe]re|t[êe]te|haut du tube|margelle)|rep[èe]re.*\b(ngf|altitude)/i),
  )
  const coteNiveau = nombre(apres(grille, /^(altim[ée]trie|cote|altitude) (du |de la )?(ns|niveau|nappe|pi[ée]zom[ée]trique)/i))
  const cellulePompe = apres(grille, MOTIF_PRELEVEMENT)
  const profondeurOuvrage = profondeurSimple(apres(grille, /^prof(\.|ondeur)\s*(totale|(de l'|de l’|du )?(ouvrage|pi[ée]zom[èe]tre|forage|puits)|fond)/i))
  // "fond - 1 m": the well's depth minus the offset (the sheet's well depth, below the same measuring point).
  const sousFond = depuisLeFond(cellulePompe)
  const depuisFond = sousFond !== null && profondeurOuvrage !== null && profondeurOuvrage - sousFond > 0 ? profondeurOuvrage - sousFond : null
  const prelevement = sousFond !== null ? (depuisFond !== null ? { haut: depuisFond, bas: depuisFond } : null) : profondeurPrelevement(cellulePompe)
  const notePrelevement =
    sousFond !== null
      ? `${texte(cellulePompe)}${profondeurOuvrage !== null ? ` : ouvrage de ${String(profondeurOuvrage).replace('.', ',')} m − ${String(sousFond).replace('.', ',')} m` : ' (profondeur de l’ouvrage absente de la fiche)'}`
      : undefined
  return {
    onglet,
    ouvrage: nomCellule || onglet.trim(),
    date: dateIso(apres(grille, /^date\s*:?$/i)),
    prelevePar: texte(apres(grille, /pr[ée]lev[ée] par/i)),
    niveauStatique,
    altitudeRepere,
    charge: coteNiveau ?? (altitudeRepere !== null && niveauStatique !== null ? Math.round((altitudeRepere - niveauStatique) * 1000) / 1000 : null),
    coteNiveau,
    flottant: texte(apres(grille, /flottant/i, 2)),
    profondeurPompage: prelevement ? (prelevement.haut + prelevement.bas) / 2 : null,
    prelevement,
    ...(sousFond !== null ? { pompeSousFond: sousFond, notePrelevement } : {}),
    crepine: lireCrepine(grille),
    profondeurOuvrage,
    debitPurge: nombre(apres(grille, /d[ée]bit de purge/i)),
    typePompe: texte(apres(grille, /type de pompe/i)),
    substances: texte(apres(grille, /substances analys/i)),
    sonde: texte(apres(grille, /sonde multi/i)),
    calibration: texte(apres(grille, /calibration valid/i, 2)),
    derive: texte(apres(grille, /constat de d[ée]rive/i, 2)),
    lectures,
    ligneFinale,
    finale,
    stabilite: stab,
    decalage,
    tolerances,
    observations,
    vide: ligneFinale < 0,
  }
}

/** "5 - 9", "de 5 à 9 m", "5,5/9" → { haut: 5, bas: 9 }. */
/**
 * The sampling depth's box, however it is worded: "Prof. de pompage", "Profondeur de prélèvement",
 * "Prof. pompe", "Profondeur d'aspiration", "Position de la pompe", "Pompe placée à", "Niveau de
 * prélèvement"… — never the well's depth or the pump's type or flow.
 */
const MOTIF_PRELEVEMENT =
  /^(prof(?:\.|ondeur)?\s*(?:de\s+(?:la\s+)?|d['’]\s*|du\s+)?(?:pompage|pr[ée]l[èe]vement|aspiration|pompe|point\s+de\s+pr[ée]l[èe]vement)|position\s+(?:de\s+la\s+)?pompe|pompe\s+(?:plac[ée]e|install[ée]e|descendue|positionn[ée]e)|niveau\s+(?:de\s+)?(?:pompage|pr[ée]l[èe]vement)|cote\s+(?:de\s+)?pompage)/i

/**
 * A pump placed from the bottom: "fond", "fond -1m", "Fond - 1 m", "fond de l'ouvrage - 0,5 m",
 * "1 m au-dessus du fond", "fond - 50 cm" → how far above the bottom (m); null when not so written.
 */
export function depuisLeFond(c: Cell): number | null {
  const t = texte(c)
  if (!/\bfond\b/i.test(t)) return null
  const m = t.match(/(\d+(?:[.,]\d+)?)\s*(cm|m)?/i)
  if (!m) return 0
  const v = Number(m[1].replace(',', '.'))
  return m[2]?.toLowerCase() === 'cm' ? v / 100 : v
}

/** A depth with or without its unit ("8,5", "8.5 m", "à 8,5 m/repère"), or an interval ("8 - 9 m"). */
function profondeurPrelevement(c: Cell): { haut: number; bas: number } | null {
  const i = intervalle(c)
  if (i) return i
  const n = nombre(c)
  if (n !== null) return n > 0 ? { haut: n, bas: n } : null
  const m = texte(c).match(/(\d+(?:[.,]\d+)?)\s*m(?![a-z])/i) ?? texte(c).match(/^\D{0,4}(\d+(?:[.,]\d+)?)\s*$/)
  const v = m ? Number(m[1].replace(',', '.')) : null
  return v !== null && v > 0 ? { haut: v, bas: v } : null
}

/** One depth, with or without its unit ("9,5", "9.5 m"). */
function profondeurSimple(c: Cell): number | null {
  if (depuisLeFond(c) !== null) return null
  const p = profondeurPrelevement(c)
  return p && p.haut === p.bas ? p.haut : null
}

function intervalle(c: Cell): { haut: number; bas: number } | null {
  const m = texte(c).match(/(\d+(?:[.,]\d+)?)\s*m?\s*(?:-|–|à|a|\/)\s*(\d+(?:[.,]\d+)?)/i)
  if (!m) return null
  const haut = Number(m[1].replace(',', '.'))
  const bas = Number(m[2].replace(',', '.'))
  return bas > haut ? { haut, bas } : null
}

/** Screen from an interval cell ("Crépine : 5-9 m"), else from separate top and bottom cells. */
function lireCrepine(grille: Cell[][]): { haut: number; bas: number } | null {
  const direct = intervalle(apres(grille, /^(hauteur |position |intervalle |profondeur )?(de la |des )?cr[ée]pines?\b/i, 3))
  if (direct) return direct
  const haut = nombre(apres(grille, /(haut|sommet|d[ée]but|toit) (de la |des )?cr[ée]pines?/i, 3))
  const bas = nombre(apres(grille, /(bas|base|fin|mur) (de la |des )?cr[ée]pines?/i, 3))
  return haut !== null && bas !== null && bas > haut ? { haut, bas } : null
}

export interface LectureFiches {
  fiches: FicheTerrain[]
  /** Tabs that are not sampling sheets. */
  ignores: string[]
}

export function lireFiches(feuilles: { nom: string; grille: Cell[][] }[]): LectureFiches {
  const fiches: FicheTerrain[] = []
  const ignores: string[] = []
  for (const f of feuilles) {
    const fiche = lireFiche(f.grille, f.nom)
    if (fiche) fiches.push(fiche)
    else ignores.push(f.nom)
  }
  return { fiches, ignores }
}

/** Key to match a well across sheets and lab files: "MW1 (5-9m)" ≈ "MW1 5-9" ≈ "mw1-(5-9 m)". */
export function cleOuvrage(nom: string): string {
  return nom
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/(\d)\s*m\b/g, '$1')
    .replace(/[^a-z0-9]+/g, '')
    // Leading zeros, as everywhere else: "PZ01" is "PZ1".
    .replace(/([a-z])0+(\d)/g, '$1$2')
}
