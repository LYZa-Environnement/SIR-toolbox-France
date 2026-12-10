/**
 * Reads a laboratory results sheet into points × layers × parameters,
 * whatever lab produced it and whatever the matrix.
 *
 * No lab layout is hard-coded: ALS/Wessling, Eurofins and SGS all put the
 * samples in columns and the parameters in rows, but differ in where the
 * names, units, CAS numbers and the control layer live. So the layout is
 * inferred:
 *
 * - the unit column is the one headed "Unité"/"Unit", or failing that the
 *   one whose cells read most like units ("µg/l", "mg/kg MS", "µg/éch."…);
 * - data rows are the rows with a unit — in `support` mode (sorbent tubes)
 *   only a mass per support; rows with values but no unit (extraction date,
 *   sorbent batch, pre-treatment) are metadata and skipped; rows with
 *   nothing under the samples are family headings;
 * - in `support` mode, the control layer is announced by a heading
 *   ("… ZONE DE CONTROLE", Eurofins), by a sample-name suffix ("PzaB CC",
 *   Wessling), or row by row (Eurofins soil gas summaries: "> C8 - C10
 *   inclus (zone 1)" / "(zone 2)", "Benzène" / "Benzène (2)" — zone 1 is
 *   the measuring layer, zone 2 the control layer).
 *
 * Pure: takes a grid of raw cell values, so it runs in the browser and in
 * tests alike.
 */

import { versMicrogrammes } from '../unites.ts'
import { jourIso } from '../format.ts'
import { estEdd, lectureEddPourMode } from './edd.ts'

export type Cell = string | number | boolean | Date | null | undefined
export type Couche = 'CM' | 'CC'
/** `support`: sorbent tubes, masses to convert; `tout`: every row with a unit. */
/** `support`: sorbent tubes, masses to convert; `concentration`: gas or air
 *  already in µg/m³ (canisters, bags); `tout`: every row with a unit. */
export type Mode = 'support' | 'concentration' | 'tout'

export interface Mesure {
  /** The value exactly as the lab wrote it. */
  brut: string
  /** Numeric value (the LQ itself when `inferieur`), in the row's unit. */
  valeur: number | null
  inferieur: boolean
}

export interface Parametre {
  cle: string
  famille: string
  nom: string
  cas: string
  unite: string
  /** Factor bringing the row's unit to µg (ng → 0.001, mg → 1000). */
  versMicrogrammes: number
  somme: boolean
}

export interface Point {
  nom: string
  /** Sample names as the lab wrote them, per layer. */
  libelles: Partial<Record<Couche, string>>
  /** Sampling date (ISO) the report gives for the sample, when it gives one. */
  date?: string
}

export interface Lecture {
  points: Point[]
  /** Parameters in lab order, per layer. */
  parametres: Record<Couche, Parametre[]>
  /** valeurs[couche][point.nom][parametre.cle] */
  valeurs: Record<Couche, Record<string, Record<string, Mesure>>>
  coucheControle: boolean
  /** Rows left out: in `support` mode, units other than a mass per support. */
  lignesIgnorees: string[]
  /** Distinct units met on the data rows, to tell the matrix apart. */
  unites: string[]
  /** How the sheet was read — `concentration` needs no conversion. */
  mode: Mode
  feuille?: string
}

const UNITE_CONCENTRATION_AIR = /^\s*([nµμum]|mc)?g\s*\/\s*N?m\s*[3³]/i
const UNITE_SUPPORT = /^\s*([nµμum]|mc)?g\s*\/\s*(support|supp?\.?|[ée]ch\.?|[ée]chantillon|sample|tube|cartouche|badge|filtre|t[êe]te|m[ée]dia|cassette)\b/i
// "mg O2/l", "mg N/l", "mg NO3/l", "mg P/l", "µg F/l": parameters given as an element or an ion.
const UNITE = /^\s*(([nµμum]|mc)?g\s*(o\s*2|n-?no\s*[23]|no\s*[23]|p-?po\s*4|po\s*4|so\s*4|n|p|pt|f)?\s*\/\s*\S+|%|‰|°\s*c|ms\/m|µs\/cm|us\/cm|mv|upH|unit[ée]s?\s*ph|ntu|ufc)/i
const EN_TETE_UNITE = /^(unit[ée]s?|units?)$/i
const EN_TETE_CAS = /^(n°?\s*)?cas(\s*n°?)?$/i
const CAS = /^\d{2,7}-\d{2}-\d$/
const EN_TETE_ECHANTILLON = /d[ée]signation|nom d.?[ée]chantillon|sample\s*name|client\s*(id|name)/i
const COLONNE_NON_ECHANTILLON = /^(n°?\s*)?cas\b|unit[ée]?s?\b|considered|comparison|valeur|source|\blq\b|limite|m[ée]thode|norme|incertitude/i
const EN_TETE_TECHNIQUE = /^(lq|l\.\s*q\.?|limite de quantification|incertitude.*|m[ée]thode.*|n°?\s*cas|unit[ée]s?)$/i
const CONTROLE = /zone\s+de\s+contr[ôo]le|couche\s+de\s+contr[ôo]le|\bzc\b/i
const SUFFIXE_COUCHE = /[\s_-]+(CM|CC|ZM|ZC)$/i
/** "… (zone 1)", "… (Zone 2)", "… - zone 2" at the end of a parameter name. */
const ZONE_LIGNE = /\s*[-–]?\s*\(?\s*\bzone\s*([12])\s*\)?\s*$/i
/** "Benzène (2)": the second zone, when "Benzène" is a row of its own. */
const SECONDE_LIGNE = /\s*\(\s*2\s*\)\s*$/
const ZONE_NOMMEE = /\s*[-–]?\s*\(?\s*(zone|couche)\s+de\s+(contr[ôo]le|mesure)\s*\)?\s*$/i
const SANS_VALEUR = /^(-|-\/-|n\.?\s*[ad]\.?|na|nd|n\.?\s*m\.?|\/|—|–)$/i

function texte(c: Cell): string {
  if (c === null || c === undefined) return ''
  if (c instanceof Date) return jourIso(c)
  return String(c).replace(/\s+/g, ' ').trim()
}

export function estUniteSupport(unite: string): boolean {
  return UNITE_SUPPORT.test(unite)
}

function facteurMicrogrammes(unite: string): number {
  return versMicrogrammes(unite)
}

/** "<0,2", "< 0.16", "1 700", "3,6", 1700 → Mesure; "-/-", "n.d." → null. */
export function lireMesure(c: Cell): Mesure | null {
  if (typeof c === 'number') return Number.isFinite(c) ? { brut: String(c), valeur: c, inferieur: false } : null
  const brut = texte(c)
  if (!brut || SANS_VALEUR.test(brut)) return null
  const inferieur = /^</.test(brut)
  const nombre = brut.replace(/^[<>≤]\s*/, '').replace(/\s/g, '').replace(',', '.')
  if (!/^[0-9]*\.?[0-9]+(e[-+]?\d+)?$/i.test(nombre)) return null
  return { brut, valeur: Number(nombre), inferieur }
}

/** "PzaB  CM" → { nom: "PzaB", couche: "CM" } */
function separerCouche(libelle: string): { nom: string; couche: Couche | null } {
  const m = libelle.match(SUFFIXE_COUCHE)
  if (!m) return { nom: libelle, couche: null }
  const code = m[1].toUpperCase()
  return { nom: libelle.slice(0, m.index).trim(), couche: code === 'CC' || code === 'ZC' ? 'CC' : 'CM' }
}

/** The layer a row announces in its name, and the name without it. */
function separerCoucheLigne(nom: string, nomsLignes: Set<string>): { nom: string; couche: Couche | null } {
  const zone = ZONE_LIGNE.exec(nom)
  if (zone) return { nom: nom.slice(0, zone.index).trim(), couche: zone[1] === '2' ? 'CC' : 'CM' }
  const nommee = ZONE_NOMMEE.exec(nom)
  if (nommee) return { nom: nom.slice(0, nommee.index).trim(), couche: CONTROLE.test(nommee[0]) ? 'CC' : 'CM' }
  const seconde = SECONDE_LIGNE.exec(nom)
  if (seconde) {
    const base = nom.slice(0, seconde.index).trim()
    if (nomsLignes.has(base.toLowerCase())) return { nom: base, couche: 'CC' }
  }
  return { nom, couche: null }
}

/** Plain compound names, for a family the lab gives no heading for. */
const aplatirNom = (nom: string) =>
  nom
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '')
const BTEX = /^(benzene|toluene|ethylbenzene|(ortho|o|meta|m|para|p|mp|metapara|metaetpara|paraetmeta)?xylenes?(totaux)?|sommedesxylenes|btex(totaux)?)$/
const FRACTION_HC = /c\s*\d+\s*[-–àa]+\s*c?\s*\d+|mec\s*5|hydrocarbure/i

/** When the lab gives no family at all (Eurofins soil gas summaries), the
 *  usual ones by name: hydrocarbon fractions and BTEX (COHV are grouped by
 *  `ordonnerCOHV`). */
function familleParDefaut(nom: string): string {
  if (BTEX.test(aplatirNom(nom))) return 'BTEX'
  if (FRACTION_HC.test(nom)) return 'Hydrocarbures'
  return ''
}

/** Ketones, whatever the lab calls them: MIBK, MEK, acetone, butanone… */
const CETONE = /c[ée]tone|ketone|\b(mibk|mek|mik|mbk)\b|butanone|(pentan|hexan|heptan|octan)-?\d?-?one\b|cyclohexanone|isophorone/i
const FAMILLE_CETONES = /c[ée]tone|ketone/i

/**
 * A ketone the lab files under another heading (« Acétates » for
 * méthylisobutylcétone) goes to « Cétones »: after that family's last
 * compound when the lab has one, else right after its original block.
 */
export function corrigerFamilles(liste: Parametre[]): Parametre[] {
  const deplaces = liste.filter((p) => !p.somme && p.famille && CETONE.test(p.nom) && !FAMILLE_CETONES.test(p.famille))
  if (!deplaces.length) return liste
  let suite = liste.filter((p) => !deplaces.includes(p))
  for (const p of deplaces) {
    const cetones = suite.map((x, i) => (FAMILLE_CETONES.test(x.famille) ? i : -1)).filter((i) => i >= 0)
    const origine = suite.map((x, i) => (x.famille === p.famille ? i : -1)).filter((i) => i >= 0)
    const apres = cetones.length ? cetones[cetones.length - 1] : origine.length ? origine[origine.length - 1] : suite.length - 1
    const famille = cetones.length ? suite[cetones[0]].famille : 'Cétones'
    suite = [...suite.slice(0, apres + 1), { ...p, famille }, ...suite.slice(apres + 1)]
  }
  return suite
}

function normaliserFamille(titre: string): string {
  return titre
    .replace(/\(?\s*(zone|couche)\s+de\s+(contr[ôo]le|mesure)\s*\)?/gi, '')
    .replace(/\s*[-–—:]\s*$/, '')
    .trim()
}

export class LectureImpossible extends Error {
  override name = 'LectureImpossible'
}

function colonneParEnTete(grille: Cell[][], motif: RegExp, limite: number): number {
  for (let i = 0; i < Math.min(grille.length, limite); i++) {
    const j = grille[i].findIndex((c) => motif.test(texte(c)))
    if (j >= 0) return j
  }
  return -1
}

/**
 * Some exports have no unit column and write it into the parameter name —
 * "Benzène - (µg/l)" (Eurofins LIMS). That column is split into a name and
 * a unit column, after which the sheet reads like any other.
 */
const NOM_ET_UNITE = /^(.+?)\s*-\s*\(([^()]+)\)\s*$/
function separerUnitesIntegrees(grille: Cell[][]): Cell[][] {
  if (colonneParEnTete(grille, EN_TETE_UNITE, 30) >= 0) return grille
  const largeur = Math.max(0, ...grille.map((r) => r.length))
  let meilleure = -1
  let meilleur = 0
  for (let j = 0; j < largeur; j++) {
    const n = grille.filter((r) => {
      const m = texte(r[j]).match(NOM_ET_UNITE)
      return m && UNITE.test(m[2])
    }).length
    if (n > meilleur) {
      meilleur = n
      meilleure = j
    }
  }
  if (meilleur < 3) return grille
  return grille.map((r) => {
    const m = texte(r[meilleure]).match(NOM_ET_UNITE)
    const ligne = [...r]
    while (ligne.length <= meilleure) ligne.push(null)
    ligne.splice(meilleure, 1, m ? m[1] : r[meilleure], m ? m[2] : null)
    return ligne
  })
}

export function lireGrille(brute: Cell[][], mode: Mode, feuille?: string): Lecture {
  const grille = separerUnitesIntegrees(brute)
  const largeur = Math.max(0, ...grille.map((r) => r.length))
  const estUnite = (c: Cell) =>
    mode === 'support' ? UNITE_SUPPORT.test(texte(c)) : mode === 'concentration' ? UNITE_CONCENTRATION_AIR.test(texte(c)) : UNITE.test(texte(c))
  // A bare "-" is the unit of pH and the like, but too common to locate
  // the unit column with: it only counts once the column is known.
  const estUniteRetenue = (c: Cell) => estUnite(c) || (mode === 'tout' && texte(c) === '-')

  // 1. The unit column: headed "Unité"/"Unit", else the one with most units.
  let colUnite = colonneParEnTete(grille, EN_TETE_UNITE, 30)
  if (colUnite < 0 || !grille.some((r) => estUnite(r[colUnite]))) {
    let meilleur = 0
    colUnite = -1
    for (let j = 0; j < largeur; j++) {
      let n = 0
      for (const r of grille) if (estUnite(r[j])) n++
      if (n > meilleur) {
        meilleur = n
        colUnite = j
      }
    }
  }
  if (colUnite < 0) {
    throw new LectureImpossible(
      mode === 'support'
        ? "Aucune unité de type « µg/support » ou « µg/éch. » n'a été trouvée dans ce fichier."
        : "La colonne des unités n'a pas été trouvée dans ce fichier.",
    )
  }

  const avecValeurs = (r: Cell[]) => r.some((c, j) => j > colUnite && lireMesure(c))
  const lignesDonnees = grille.map((r, i) => (estUniteRetenue(r[colUnite]) && avecValeurs(r) ? i : -1)).filter((i) => i >= 0)
  if (!lignesDonnees.length) throw new LectureImpossible('Aucun résultat exploitable dans ce fichier.')
  const premiere = lignesDonnees[0]

  // 2. Parameter names: the column just left of the units when it holds
  // names (not CAS numbers), else the leftmost column with text.
  const porteDesNoms = (j: number) =>
    lignesDonnees.filter((i) => texte(grille[i][j]) && !lireMesure(grille[i][j]) && !CAS.test(texte(grille[i][j]))).length >=
    lignesDonnees.length / 2
  let colNom = colUnite > 0 && porteDesNoms(colUnite - 1) ? colUnite - 1 : -1
  for (let j = 0; j < colUnite && colNom < 0; j++) if (porteDesNoms(j)) colNom = j
  if (colNom < 0) colNom = 0
  // CAS numbers, when the lab gives them (Eurofins template).
  let colCas = colonneParEnTete(grille.slice(0, premiere), EN_TETE_CAS, premiere)
  if (colCas < 0) {
    for (let j = 0; j < colUnite && colCas < 0; j++) {
      if (j !== colNom && lignesDonnees.some((i) => CAS.test(texte(grille[i][j])))) colCas = j
    }
  }

  // 3. Sample columns: right of the unit column, with values on data rows.
  const candidates: number[] = []
  for (let j = colUnite + 1; j < largeur; j++) {
    if (lignesDonnees.some((i) => lireMesure(grille[i][j]))) candidates.push(j)
  }

  // 4. The sample-name row: above the first data row. A row labelled
  // "Désignation…" wins; otherwise the nearest row whose names are all
  // present and distinct ("Rapporté" repeated on every column is not one).
  let ligneNoms = -1
  for (let i = premiere - 1; i >= 0 && ligneNoms < 0; i--) {
    if (EN_TETE_ECHANTILLON.test(texte(grille[i][colNom]))) {
      if (candidates.filter((j) => texte(grille[i][j])).length >= candidates.length / 2) ligneNoms = i
    }
  }
  for (let i = premiere - 1; i >= 0 && ligneNoms < 0; i--) {
    const noms = candidates.map((j) => texte(grille[i][j])).filter(Boolean)
    if (noms.length >= candidates.length / 2 && new Set(noms).size === noms.length && noms.some((n) => !lireMesure(n))) ligneNoms = i
  }
  if (ligneNoms < 0) throw new LectureImpossible("La ligne portant les noms d'échantillons n'a pas été reconnue.")

  // A column headed "LQ", "Méthode", "Incertitude"… on any header row, or
  // whose name is a label ("Référence Client :"), is not a sample.
  const enTeteNonEchantillon = (j: number) => {
    for (let i = 0; i < premiere; i++) if (EN_TETE_TECHNIQUE.test(texte(grille[i][j]))) return true
    return false
  }
  const colonnes = candidates.filter((j) => {
    const entete = texte(grille[ligneNoms][j])
    return entete && !COLONNE_NON_ECHANTILLON.test(entete) && !/:\s*$/.test(entete) && !enTeteNonEchantillon(j)
  })
  if (!colonnes.length) throw new LectureImpossible("Aucune colonne d'échantillon n'a été reconnue.")

  // 5. Points and layers from the sample names (layers only for tubes).
  const points: Point[] = []
  const parColonne = new Map<number, { point: Point; couche: Couche | null }>()
  for (const j of colonnes) {
    const libelle = texte(grille[ligneNoms][j])
    const { nom, couche } = mode === 'support' ? separerCouche(libelle) : { nom: libelle, couche: null }
    // "PzaB CM" and "PzaB CC" are the two layers of one tube, hence one
    // point; any other repeated name is a distinct sample and gets a number.
    let point = couche ? points.find((p) => p.nom === nom && !p.libelles[couche]) : undefined
    if (!point) {
      let unique = nom
      for (let k = 2; points.some((p) => p.nom === unique); k++) unique = `${nom} (${k})`
      point = { nom: unique, libelles: {} }
      points.push(point)
    }
    point.libelles[couche ?? 'CM'] = libelle
    parColonne.set(j, { point, couche })
  }

  // 6. Walk the rows: headings set the family and the layer.
  const parametres: Record<Couche, Parametre[]> = { CM: [], CC: [] }
  const valeurs: Record<Couche, Record<string, Record<string, Mesure>>> = { CM: {}, CC: {} }
  const lignesIgnorees: string[] = []
  const unites = new Set<string>()
  let famille = ''
  let coucheSection: Couche = 'CM'
  const nomsLignes = new Set(lignesDonnees.map((i) => texte(grille[i][colNom]).toLowerCase()))
  for (let i = ligneNoms + 1; i < grille.length; i++) {
    const r = grille[i]
    const unite = texte(r[colUnite])
    // Headings may sit in another column than the names (Eurofins LIMS puts
    // "Composés Volatils" under "Test", the names under "Paramètre").
    const nomBrut = texte(r[colNom]) || (unite ? '' : r.slice(0, colUnite).map(texte).find(Boolean) ?? '')
    if (!nomBrut) continue
    // Zone 1 / zone 2 written on each row: the layer of that row only.
    const ligne = mode === 'support' && unite ? separerCoucheLigne(nomBrut, nomsLignes) : { nom: nomBrut, couche: null }
    const nom = ligne.nom
    // A heading has nothing under the samples; "Type de support / N° de lot"
    // has text there and is metadata, not a family.
    if (!unite && !colonnes.some((j) => texte(r[j]))) {
      // Every heading resets the layer: Eurofins repeats each family once
      // for the measuring zone, then once more "… ZONE DE CONTROLE".
      famille = normaliserFamille(nom) || famille
      coucheSection = mode === 'support' && CONTROLE.test(nom) ? 'CC' : 'CM'
      continue
    }
    if (!unite) continue
    if (!estUniteRetenue(unite)) {
      if (colonnes.some((j) => lireMesure(r[j]))) lignesIgnorees.push(`${nom} (${unite})`)
      continue
    }
    unites.add(unite)
    const cas = colCas >= 0 ? texte(r[colCas]) : ''
    const cle = `${famille}|${nom}`.toLowerCase()
    const parametre: Parametre = {
      cle,
      famille,
      nom,
      cas: CAS.test(cas) ? cas : '',
      unite,
      versMicrogrammes: facteurMicrogrammes(unite),
      somme: /^(somme|total|∑)|totaux?\b|\btotal\b|\(c5-c16\)|^xyl[eè]nes$|^hydrocarbures? volatils/i.test(nom),
    }
    // A parameter no sample was analysed for (cancelled, "-" everywhere)
    // would only be an empty row in the table.
    if (!colonnes.some((j) => lireMesure(r[j]))) continue
    for (const j of colonnes) {
      const mesure = lireMesure(r[j])
      const { point, couche } = parColonne.get(j)!
      const c: Couche = couche ?? ligne.couche ?? coucheSection
      if (!parametres[c].some((p) => p.cle === cle)) parametres[c].push(parametre)
      if (!mesure) continue
      ;(valeurs[c][point.nom] ??= {})[cle] = mesure
    }
  }

  if (!parametres.CM.length && !parametres.CC.length) throw new LectureImpossible('Aucun résultat exploitable dans ce fichier.')
  if (mode === 'support' && [...parametres.CM, ...parametres.CC].every((p) => !p.famille)) {
    for (const c of ['CM', 'CC'] as Couche[]) parametres[c] = parametres[c].map((p) => ({ ...p, famille: familleParDefaut(p.nom) }))
  }
  for (const c of ['CM', 'CC'] as Couche[]) parametres[c] = corrigerFamilles(parametres[c])
  return {
    points,
    parametres,
    valeurs,
    coucheControle: parametres.CC.length > 0,
    lignesIgnorees,
    unites: [...unites],
    mode,
    feuille,
  }
}

/** Picks, among a workbook's sheets, the one that reads best. An EQuIS
 *  export (one row per result) is read by edd.ts: its most recent campaign. */
export function lireClasseur(feuilles: { nom: string; grille: Cell[][] }[], mode: Mode): Lecture {
  if (estEdd(feuilles)) return lectureEddPourMode(feuilles, mode)
  let meilleure: Lecture | null = null
  let erreur: Error | null = null
  const score = (l: Lecture) => l.points.length * (l.parametres.CM.length + l.parametres.CC.length)
  for (const f of feuilles) {
    try {
      const lecture = lireGrille(f.grille, mode, f.nom)
      if (!meilleure || score(lecture) > score(meilleure)) meilleure = lecture
    } catch (e) {
      erreur ??= e as Error
    }
  }
  if (!meilleure) throw erreur ?? new LectureImpossible('Fichier vide.')
  return meilleure
}
