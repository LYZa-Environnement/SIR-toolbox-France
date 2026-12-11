/**
 * Which investigation point a lab sample belongs to. Labs and field teams
 * name samples after the point, with something around it: "PZ3-HE",
 * "ERM_PZ03_260310", "PZ3 (doublon)", "S3-0,5-1", "S3 (0,5-1 m)",
 * "PA2 CM", "AI1-RDC", "AP20bis 980CW". A sample is matched to the point whose name it
 * contains — written with any case, separators or leading zeros — and,
 * among several, to a point of the kind the matrix calls for: a well for
 * groundwater, a borehole for soils, an air point for indoor air, a soil
 * gas probe for soil gas. The user can correct a match; the correction is
 * kept on the dataset.
 *
 * Pure.
 */

import { cleOuvrage } from './controles'
import type { JeuDonnees, Matrice } from './donnees'

/** A point of the dossier and its kind (as in Points d'investigation). */
export interface PointRef {
  nom: string
  /** piezometre, sondage, gaz-sol, sous-dalle, air, traitement, eau-surface, autre */
  famille: string
}

export const LIBELLES_FAMILLE: Record<string, string> = {
  piezometre: 'piézomètre',
  sondage: 'sondage de sol',
  'gaz-sol': 'piézair',
  'sous-dalle': 'vapor pin',
  air: "point de prélèvement d'air",
  traitement: 'ouvrage de traitement',
  'eau-surface': "point de prélèvement d'eau de surface",
  autre: 'ouvrage',
}

/** Kinds of points a sample of each matrix is taken from, most likely first. */
export const FAMILLES_ATTENDUES: Record<Matrice, string[]> = {
  eau: ['piezometre', 'traitement', 'eau-surface'],
  // Soil samples are also taken while drilling a well or a soil gas probe.
  sol: ['sondage', 'piezometre', 'gaz-sol'],
  gaz: ['gaz-sol', 'sous-dalle'],
  air: ['air', 'sous-dalle'],
  rejet: ['traitement'],
}

/** Kind of a point from its name, when nothing else tells it (usual French prefixes). */
export function familleParNom(nom: string): string {
  const n = nom.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase()
  if (/^(PZA|PA|PG|PGS|PZR)\s*[-_]?\d/.test(n)) return 'gaz-sol'
  if (/^(VP|SD|SSD)\s*[-_]?\d/.test(n)) return 'sous-dalle'
  if (/^(AI|AA|AE|AMB|AIR)\s*[-_]?\d/.test(n)) return 'air'
  if (/^(PZ|PIEZO|MW|P)\s*[-_]?\d/.test(n)) return 'piezometre'
  if (/^(S|SC|SD|T|TM|TP|F|BH|SB)\s*[-_]?\d/.test(n)) return 'sondage'
  return 'autre'
}

/** Kind of a well named by no point: from its name, else from the matrix sampled there. */
export function familleDeNom(nom: string, matrices: (Matrice | null)[]): string {
  const f = familleParNom(nom)
  if (f !== 'autre') return f
  if (matrices.includes('eau')) return 'piezometre'
  if (matrices.includes('gaz')) return 'gaz-sol'
  if (matrices.includes('air')) return 'air'
  if (matrices.includes('sol')) return 'sondage'
  return 'autre'
}

/**
 * The dossier's points: those of Points d'investigation first (their kind
 * as read there), then the boreholes of the logs (a well when screened),
 * then the wells samples were attached to by hand or by the harmonisation
 * of names; the names met nowhere else are left out.
 */
export function referentiel(points: PointRef[], jeux: JeuDonnees[]): PointRef[] {
  const parCle = new Map<string, PointRef>()
  for (const p of points) if (!parCle.has(cleOuvrage(p.nom))) parCle.set(cleOuvrage(p.nom), { nom: p.nom, famille: p.famille === 'autre' ? familleParNom(p.nom) : p.famille })
  for (const j of jeux) {
    if (j.type !== 'logs') continue
    for (const nom of j.ouvrages) {
      const cle = cleOuvrage(nom)
      if (!parCle.has(cle)) parCle.set(cle, { nom, famille: j.typesOuvrages?.[nom] ?? familleParNom(nom) })
    }
  }
  // Wells samples were attached to without being points (names harmonised at import, harmonisation.ts).
  for (const j of jeux) {
    for (const nom of Object.values(j.associations ?? {})) {
      if (nom && !parCle.has(cleOuvrage(nom))) parCle.set(cleOuvrage(nom), { nom, famille: familleDeNom(nom, [j.matrice]) })
    }
  }
  return [...parCle.values()]
}

export interface Association {
  point: string
  famille: string
  /** False when the point is not of a kind the matrix calls for, when two points fit as well, or with a suffix. */
  sur: boolean
  /**
   * A letter after the well's name ("MW2D", "MW2-D", "MW2 0,5-1 D", "AP20 bis"):
   * it may name another well (D for deep, S for shallow, B for a second
   * one…) or a duplicate — never guessed, to be confirmed.
   */
  suffixe?: string
}

const tokens = (nom: string) =>
  nom
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .split(/[^A-Z0-9]+/)
    .filter(Boolean)

/** Keys of the names a sample may contain: tokens, and tokens joined after a letter ("PZ 01" → PZ1). */
function candidats(echantillon: string): string[] {
  const t = tokens(echantillon)
  const c: string[] = []
  for (let i = 0; i < t.length; i++) {
    let joint = ''
    for (let j = i; j < Math.min(t.length, i + 3); j++) {
      // Joined after a letter ("PZ 01"), or with a word of letters only ("AP20 bis", "PZ3 B").
      if (j > i && !/[A-Z]$/.test(t[j - 1]) && !/^[A-Z]+$/.test(t[j])) break
      joint += t[j]
      c.push(cleOuvrage(joint))
    }
  }
  return c
}

/** Matches already made with a list of points (the same list: the same answers), and its keys. */
const caches = new WeakMap<PointRef[], { parCle: Map<string, PointRef>; avecChiffre: [string, PointRef][]; resultats: Map<string, Association | null> }>()

function cacheDe(ref: PointRef[]) {
  let c = caches.get(ref)
  if (!c) {
    const parCle = new Map(ref.map((p) => [cleOuvrage(p.nom), p]))
    c = { parCle, avecChiffre: [...parCle].filter(([cle]) => /\d$/.test(cle)), resultats: new Map() }
    caches.set(ref, c)
  }
  return c
}

/** The point a sample belongs to, or null when its name contains no point's name. */
export function associer(echantillon: string, matrice: Matrice | null, ref: PointRef[]): Association | null {
  if (!ref.length) return null
  const cache = cacheDe(ref)
  const k = `${matrice ?? ''}|${echantillon}`
  if (cache.resultats.has(k)) return cache.resultats.get(k)!
  const r = associerSansCache(echantillon, matrice, cache.parCle, cache.avecChiffre)
  cache.resultats.set(k, r)
  return r
}

function associerSansCache(echantillon: string, matrice: Matrice | null, parCle: Map<string, PointRef>, avecChiffre: [string, PointRef][]): Association | null {
  const trouves = new Map<string, PointRef>()
  for (const k of candidats(echantillon)) {
    // The whole token is a point's name ("PZ3"), or starts with it, not followed by a digit ("PZ3HE", not "PZ31").
    const exact = parCle.get(k)
    if (exact) trouves.set(exact.nom, exact)
    for (const [cle, p] of avecChiffre) if (k.length > cle.length && k.startsWith(cle) && !/\d/.test(k[cle.length])) trouves.set(p.nom, p)
  }
  if (!trouves.size) return null
  const attendues = matrice ? FAMILLES_ATTENDUES[matrice] : []
  const rang = (p: PointRef) => {
    const i = attendues.indexOf(p.famille)
    return i < 0 ? attendues.length + 1 : i
  }
  const liste = [...trouves.values()].sort((a, b) => rang(a) - rang(b) || cleOuvrage(b.nom).length - cleOuvrage(a.nom).length)
  const [meilleur, second] = liste
  const ex = !!second && rang(second) === rang(meilleur) && cleOuvrage(second.nom).length === cleOuvrage(meilleur.nom).length
  const suffixe = suffixeApres(echantillon, meilleur.nom)
  return { point: meilleur.nom, famille: meilleur.famille, sur: rang(meilleur) < attendues.length && !ex && !suffixe, ...(suffixe ? { suffixe } : {}) }
}

/** Letters that may name another well, or a duplicate, after the well's name: one letter, "bis", "ter". */
const SUFFIXE = /^(?:[A-Z]|BIS|TER)$/

/** The suffix after the well's name in a sample's name ("MW2D" → "D", "MW2 0,5-1 m D" → "D"), if any. */
export function suffixeApres(echantillon: string, ouvrage: string): string | undefined {
  const sans = echantillon.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase()
  const m = motifOuvrage(ouvrage).exec(sans)
  if (!m) return undefined
  // Depths (and their unit) are not suffixes: "0,5-1 M".
  const reste = sans.slice(m.index + m[0].length).replace(/\d+(?:[.,]\d+)?\s*M\b/g, ' ')
  const glue = /^([A-Z]+)(?![A-Z0-9])/.exec(reste)
  if (glue && SUFFIXE.test(glue[1])) return glue[1]
  return reste.split(/[^A-Z0-9]+/).find((t) => SUFFIXE.test(t))
}

/** The point of a dataset's sample: the user's choice, else the match ('' chosen: no point). */
export function pointDe(j: Pick<JeuDonnees, 'associations' | 'matrice'>, echantillon: string, ref: PointRef[]): string | null {
  const choisi = j.associations?.[echantillon]
  if (choisi !== undefined) return choisi || null
  return associer(echantillon, j.matrice, ref)?.point ?? null
}

/** Datasets whose samples are named after points (not a treatment plant's outlets). */
export const aDesEchantillons = (j: JeuDonnees) => (j.type === 'labo' || j.type === 'fiches' || j.type === 'historique') && j.matrice !== 'rejet'

// ---- Depth of a sample on its well or borehole --------------------------------------------------

/** Sampled interval below ground, in metres (haut = bas for a single depth). */
export interface ProfondeurEchantillon {
  haut: number
  bas: number
  /** What is left of the name once the well and the depth are taken out ("D" for a duplicate). */
  reste: string
}

const SEP = String.raw`[\s_.\-/]*`
const N = String.raw`(\d{1,2}(?:[.,]\d{1,2})?)`
/** "0,5-1", "0.5 - 1.0 m", "4 à 4,5", "2/3m", "1_1.5", "(4-4,5)": two depths, nothing glued to them. */
const INTERVALLE = new RegExp(String.raw`(?<![A-Za-z0-9.,])\(?\s*${N}\s*m?\s*(?:-|–|—|/|_|à|a|to)\s*${N}(?![\d.,]*[/.]\d)(?:\s*m)?(?![A-Za-z0-9])\s*\)?`, 'i')
/** "3 m", "2,5m", "(3)", "1.5": one depth — a bare whole number ("MW1-2", a second sample) is not one. */
const PONCTUELLE = [
  new RegExp(String.raw`(?<![A-Za-z0-9.,])${N}\s*m(?![A-Za-z])`, 'i'),
  new RegExp(String.raw`\(\s*${N}\s*m?\s*\)`, 'i'),
  new RegExp(String.raw`(?<![A-Za-z0-9.,])(\d{1,2}[.,]\d{1,2})(?![A-Za-z0-9.,/])`, 'i'),
]
const nombre = (s: string) => Number(s.replace(',', '.'))

/** The well's name as written in a sample name: any case, separators, leading zeros ("Mw-01" for MW1). */
function motifOuvrage(ouvrage: string): RegExp {
  const morceaux = ouvrage
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .match(/[A-Z]+|\d+/g) ?? []
  const motif = morceaux.map((m) => (/^\d+$/.test(m) ? `0*${String(Number(m))}` : m.split('').join(SEP))).join(SEP)
  return new RegExp(`${motif}(?![0-9])`, 'i')
}

/**
 * The depth of a sample taken on a well or a borehole, read in the sample's
 * name after the well's name: "MW1 (4-4,5)", "MW1 0.5-1.0 m", "MW1_2-2,5",
 * "MW3 3 m". Dates ("10/03/2026"), lab codes ("980CW") and replicate numbers
 * ("MW1-2") are not taken for depths.
 */
export function profondeurDe(echantillon: string, ouvrage: string): ProfondeurEchantillon | null {
  const sans = enMetres(echantillon.normalize('NFD').replace(/[̀-ͯ]/g, ''))
  const m = motifOuvrage(ouvrage).exec(sans)
  const reste = m ? sans.slice(m.index + m[0].length) : sans
  const i = INTERVALLE.exec(reste)
  if (i) {
    const haut = nombre(i[1])
    const bas = nombre(i[2])
    if (bas >= haut && bas < 100) return { haut, bas, reste: nettoyer(reste.replace(i[0], ' ')) }
  }
  for (const re of PONCTUELLE) {
    const p = re.exec(reste)
    if (p) {
      const z = nombre(p[1])
      if (z < 100) return { haut: z, bas: z, reste: nettoyer(reste.replace(p[0], ' ')) }
    }
  }
  return null
}

const cm = (x: string) => String(Number(x.replace(',', '.')) / 100)

/** Depths written in centimetres, in metres: "S1 (150-200 cm)" → "S1 (1.5-2 m)". */
export function enMetres(nom: string): string {
  return nom
    .replace(/(\d+(?:[.,]\d+)?)\s*(?:cm)?\s*(-|–|—|à|a|\/|to)\s*(\d+(?:[.,]\d+)?)\s*cm\b/gi, (_t, a: string, _s, b: string) => `${cm(a)}-${cm(b)} m`)
    .replace(/(\d+(?:[.,]\d+)?)\s*cm\b/gi, (_t, a: string) => `${cm(a)} m`)
}

const nettoyer = (s: string) => s.replace(/[\s_.\-/()[\]]+/g, ' ').trim()

const fr = (x: number) => String(x).replace('.', ',')

/** "0,5 – 1 m", "3 m". */
export const libelleProfondeur = (p: Pick<ProfondeurEchantillon, 'haut' | 'bas'>) => (p.haut === p.bas ? `${fr(p.haut)} m` : `${fr(p.haut)} – ${fr(p.bas)} m`)

/** The sample under its well's name and depth, as the logs and the 3D model read them: "MW1 (0,5-1)". */
export const nomAvecProfondeur = (ouvrage: string, p: Pick<ProfondeurEchantillon, 'haut' | 'bas'>) =>
  p.haut === p.bas ? `${ouvrage} (${fr(p.haut)})` : `${ouvrage} (${fr(p.haut)}-${fr(p.bas)})`
