/**
 * The data of a dossier, whatever tool reads it: every file dropped in the
 * dossier becomes a dataset ("jeu de données") — a lab report, sampling
 * sheets, borehole logs, investigation points, a chromatogram, a report to
 * check — recognised, dated and placed in a campaign.
 *
 * A campaign is a month: the samples of one month, every matrix together
 * (soils, groundwater, soil gas, air, discharges). Samples a few days apart
 * across the end of a month stay in one campaign, named after the month it
 * started in ("28 mars – 3 avril" is "Mars 2026"). Logs, points and reports
 * belong to the site, not to a campaign.
 *
 * Pure: no disk, no browser — the datasets are stored by inventaire.ts and
 * read from files by reconnaissance.ts.
 */

import type { Trace } from './format'

export type TypeJeu =
  /** Laboratory report (results). */
  | 'labo'
  /** Groundwater sampling sheets (levels, purge, field parameters). */
  | 'fiches'
  /** History table of a monitoring (several campaigns in one file). */
  | 'historique'
  /** Borehole logs workbook (lithology, equipment, samples). */
  | 'logs'
  /** Investigation points (EQuIS, Field Maps, GPS, GIS). */
  | 'points'
  /** Hydrocarbon chromatogram (PDF, picture). */
  | 'chromato'
  /** A report or certificate to check (ATTES, IOTA, study report). */
  | 'livrable'
  | 'autre'

export type Matrice = 'eau' | 'sol' | 'gaz' | 'air' | 'rejet'

export const MATRICES: Matrice[] = ['eau', 'sol', 'gaz', 'air', 'rejet']

export const LIBELLES_MATRICE: Record<Matrice, string> = {
  eau: 'Eaux souterraines',
  sol: 'Sols',
  gaz: 'Gaz du sol',
  air: 'Air intérieur ou ambiant',
  rejet: 'Rejets',
}

export const LIBELLES_TYPE: Record<TypeJeu, string> = {
  labo: 'Rapport de laboratoire',
  fiches: 'Fiches de prélèvement',
  historique: 'Tableau historique',
  logs: 'Logs de forage',
  points: "Points d'investigation",
  chromato: 'Chromatogramme',
  livrable: 'Document à vérifier',
  autre: 'Autre document',
}

export type OrigineDate = 'rapport' | 'fiches' | 'fichier' | 'logs' | 'saisie' | ''

export const LIBELLES_ORIGINE_DATE: Record<OrigineDate, string> = {
  rapport: 'lue dans le rapport',
  fiches: 'lue sur les fiches',
  fichier: 'lue dans le nom du fichier',
  logs: 'lue dans les logs',
  saisie: 'saisie',
  '': 'non trouvée',
}

/** Campaign value of a dataset placed with the site's data, outside any campaign. */
export const SITE = 'site'

export interface JeuDonnees {
  id: string
  /** File name as dropped. */
  fichier: string
  /** Path of the copy in the dossier ("sources/rapport.xlsx"). */
  source: string
  /**
   * One part of a multi-campaign export (EQuIS): its key in the file
   * ("2018-12-07|eau", edd.ts). The file holds several datasets, one per
   * campaign and matrix; the tools are handed that part alone.
   */
  extrait?: string
  taille: number
  type: TypeJeu
  matrice: Matrice | null
  /** Sampling date (ISO yyyy-mm-dd) — the first one for a set of samples; '' when unknown. */
  date: string
  /** Last sampling date, for files spanning several days. */
  dateFin: string
  origineDate: OrigineDate
  /** Campaign chosen by hand: "yyyy-mm", SITE, or null to follow the date. */
  campagne: string | null
  /** High or low water, when entered or read. */
  regime: 'HE' | 'BE' | null
  /** One line: what the file holds. */
  resume: string
  /** Wells, boreholes or probes named in the file. */
  ouvrages: string[]
  /** Families of compounds analysed (COHV, BTEX, PFAS…). */
  familles: string[]
  /** Units of a lab report's results, to notice a change from one campaign to the next. */
  unites: string[]
  /** Sample → point chosen by the user ('' : no point), over the automatic match (association.ts). */
  associations?: Record<string, string>
  /** Logs: kind of each borehole (piezometre when screened, else sondage). */
  typesOuvrages?: Record<string, string>
  /** What the reading noticed and the user should check; emptied once checked. */
  aVerifier: string[]
  ajoute: Trace
  modifie: Trace
}

/** Types that describe the site, not a sampling campaign. */
export const TYPES_SITE: TypeJeu[] = ['logs', 'points', 'livrable', 'autre']

const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre']

/** "2026-03" → "Mars 2026". */
export function libelleCampagne(id: string): string {
  if (id === SITE) return 'Données du site'
  const m = /^(\d{4})-(\d{2})$/.exec(id)
  if (!m) return id
  const mois = MOIS[Number(m[2]) - 1] ?? m[2]
  return `${mois.charAt(0).toUpperCase()}${mois.slice(1)} ${m[1]}`
}

/** "2026-03" → "mars 2026" (inside a sentence). */
export const libelleCampagneMinuscule = (id: string) => (id === SITE ? 'données du site' : libelleCampagne(id).toLowerCase())

export const moisDe = (iso: string) => iso.slice(0, 7)

/** Days between two ISO dates. */
const ecart = (a: string, b: string) => Math.abs(Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86400000

/** Samples closer than this (days) belong to one campaign, even across a month's end. */
export const ECART_CAMPAGNE = 20
/** A campaign lasts at most this many days from its first sampling to its last: weekly monitoring is not one campaign. */
export const DUREE_MAX_CAMPAGNE = 31

/**
 * The one rule of campaigns, for the dossier and for the tools (Suivi
 * temporel, modèle 3D): a sampling on `date` joins a campaign sampled from
 * `debut` to `fin` when it is at most ECART_CAMPAGNE days from it and the
 * campaign then lasts at most DUREE_MAX_CAMPAGNE days. Campaigns of the same
 * month are one (a campaign is named after its month).
 */
export function rejoint(debut: string, fin: string, date: string, finDate = date): boolean {
  const ecartAvant = date < debut ? ecart(date, debut) : date > fin ? ecart(date, fin) : 0
  const premier = date < debut ? date : debut
  const dernier = finDate > fin ? finDate : fin
  return ecartAvant <= ECART_CAMPAGNE && ecart(premier, dernier) <= DUREE_MAX_CAMPAGNE
}

export const estDonneeDuSite = (j: Pick<JeuDonnees, 'type' | 'campagne'>) => j.campagne === SITE || (j.campagne === null && TYPES_SITE.includes(j.type))

export interface Campagne {
  /** "yyyy-mm" */
  id: string
  libelle: string
  /** First and last sampling dates (ISO), '' when only placed by hand. */
  debut: string
  fin: string
  /** Regime of the campaign: the one entered on its datasets, else proposed from the month. */
  regime: 'HE' | 'BE' | null
  regimePropose: boolean
  jeux: JeuDonnees[]
  /** Number of datasets by matrix. */
  matrices: Partial<Record<Matrice, number>>
}

export interface Rangement {
  /** Most recent first. */
  campagnes: Campagne[]
  site: JeuDonnees[]
  /** Campaign datasets with no date and no campaign chosen. */
  aDater: JeuDonnees[]
}

/** High water from December to May, low water from June to November (French aquifers in general). */
export function regimeDuMois(id: string): 'HE' | 'BE' | null {
  const m = Number(id.slice(5, 7))
  if (!m) return null
  return m === 12 || m <= 5 ? 'HE' : 'BE'
}

/**
 * The campaign each dataset falls in. Dated datasets are grouped by
 * proximity (`rejoint`: close in time, a month at most); a group
 * is named after the month of its first date, and groups of the same month
 * make one campaign. A campaign chosen by hand always wins.
 */
export function campagneDe(jeux: JeuDonnees[]): Map<string, string | null> {
  const resultat = new Map<string, string | null>()
  const dates: JeuDonnees[] = []
  for (const j of jeux) {
    if (j.campagne) resultat.set(j.id, j.campagne)
    else if (TYPES_SITE.includes(j.type)) resultat.set(j.id, SITE)
    else if (j.date) dates.push(j)
    else resultat.set(j.id, null)
  }
  dates.sort((a, b) => a.date.localeCompare(b.date))
  let groupe: string | null = null
  let debut = ''
  let derniere = ''
  for (const j of dates) {
    // A file spanning several days extends the group to its last date.
    const fin = j.dateFin && j.dateFin > j.date ? j.dateFin : j.date
    if (!groupe || !rejoint(debut, derniere, j.date, fin)) {
      groupe = moisDe(j.date)
      debut = j.date
      derniere = fin
    } else if (fin > derniere) derniere = fin
    resultat.set(j.id, groupe)
  }
  return resultat
}

export function ranger(jeux: JeuDonnees[]): Rangement {
  const place = campagneDe(jeux)
  const parId = new Map<string, JeuDonnees[]>()
  const site: JeuDonnees[] = []
  const aDater: JeuDonnees[] = []
  for (const j of jeux) {
    const c = place.get(j.id) ?? null
    if (c === SITE) site.push(j)
    else if (!c) aDater.push(j)
    else {
      if (!parId.has(c)) parId.set(c, [])
      parId.get(c)!.push(j)
    }
  }
  const campagnes: Campagne[] = [...parId.entries()].map(([id, liste]) => {
    const datees = liste.flatMap((j) => [j.date, j.dateFin]).filter(Boolean).sort()
    const matrices: Partial<Record<Matrice, number>> = {}
    for (const j of liste) if (j.matrice) matrices[j.matrice] = (matrices[j.matrice] ?? 0) + 1
    const saisis = liste.map((j) => j.regime).filter((r): r is 'HE' | 'BE' => !!r)
    const regime = saisis.length ? (saisis.filter((r) => r === 'HE').length >= saisis.length / 2 ? 'HE' : 'BE') : regimeDuMois(id)
    return {
      id,
      libelle: libelleCampagne(id),
      debut: datees[0] ?? '',
      fin: datees[datees.length - 1] ?? '',
      regime,
      regimePropose: !saisis.length,
      jeux: liste.sort((a, b) => (a.date || '9').localeCompare(b.date || '9') || a.fichier.localeCompare(b.fichier)),
      matrices,
    }
  })
  campagnes.sort((a, b) => b.id.localeCompare(a.id))
  return { campagnes, site, aDater }
}

/** "du 9 au 13 mars 2026", "le 10 mars 2026", "du 28 mars au 3 avril 2026". */
export function periode(debut: string, fin: string): string {
  if (!debut) return 'dates non trouvées'
  const d = new Date(`${debut}T12:00:00Z`)
  const f = new Date(`${fin || debut}T12:00:00Z`)
  const opts = { timeZone: 'UTC' } as const
  const long = (x: Date) => x.toLocaleDateString('fr-FR', { ...opts, day: 'numeric', month: 'long', year: 'numeric' })
  if (debut === (fin || debut)) return `le ${long(d)}`
  if (d.getUTCFullYear() !== f.getUTCFullYear()) return `du ${long(d)} au ${long(f)}`
  if (d.getUTCMonth() !== f.getUTCMonth()) return `du ${d.toLocaleDateString('fr-FR', { ...opts, day: 'numeric', month: 'long' })} au ${long(f)}`
  return `du ${d.getUTCDate()} au ${long(f)}`
}

/** Campaigns offered in a list: those of the dossier, the month of a date, and the months around. */
export function campagnesProposees(rangement: Rangement, date: string): string[] {
  const ids = new Set(rangement.campagnes.map((c) => c.id))
  if (date) ids.add(moisDe(date))
  return [...ids].sort((a, b) => b.localeCompare(a))
}

// ---- Recognition helpers (pure) ------------------------------------------------------------

/** Names of discharge points: treatment outlets, stacks, effluents. */
const REJET = /rejet|effluent|sortie\s*(de\s*)?(station|traitement|unit|filtre|charbon|cag)|chemin[ée]e|\bstep\b|\bcag\b|pompage.?traitement|venting|extraction des gaz/i
/** Indoor or ambient air samples: AI1, AA-2, "air intérieur", "ambiant", "extérieur". */
const AIR = /^(ai|aa|ae|amb|air|ext|int)[\s_.-]?\d|air\s*(int|amb|ext)|ambiant|int[ée]rieur|ext[ée]rieur/i

/**
 * Matrix of a lab report, from its units and its samples' names: /kg → soils,
 * a mass per support or per m³ → soil gas or air, /l → groundwater; a file
 * or samples named after a treatment outlet → discharges.
 */
export function matriceDuRapport(unites: string[], echantillons: string[], nomFichier: string): { matrice: Matrice; sur: boolean } {
  const u = unites.join(' ')
  const rejet = REJET.test(nomFichier) || echantillons.some((e) => REJET.test(e))
  const kg = /\/\s*kg/i.test(u)
  const litre = /\/\s*l\b/i.test(u)
  const air = /g\s*\/\s*(n?m\s*[3³]|support|supp|[ée]ch|tube|cartouche|badge|filtre|t[êe]te|m[ée]dia|cassette)/i.test(u)
  if (rejet) return { matrice: 'rejet', sur: true }
  if (kg && !litre) return { matrice: 'sol', sur: true }
  if (air && !litre && !kg) {
    const nbAir = echantillons.filter((e) => AIR.test(e)).length
    return nbAir > echantillons.length / 2 ? { matrice: 'air', sur: true } : { matrice: 'gaz', sur: nbAir === 0 }
  }
  if (litre && !kg) return { matrice: 'eau', sur: true }
  if (kg) return { matrice: 'sol', sur: false }
  return { matrice: 'eau', sur: false }
}

/** Families of a lab report's parameters, PFAS recognised by name. */
export function famillesDe(parametres: { famille: string; nom: string }[]): string[] {
  const f = new Set<string>()
  for (const p of parametres) {
    if (/pfas|perfluor|polyfluor|\bpf[a-z]{2,4}\b|fluorot[ée]lom|\bfts\b|genx|hfpo/i.test(`${p.famille} ${p.nom}`)) f.add('PFAS')
    else if (p.famille) f.add(p.famille)
  }
  return [...f].sort((a, b) => a.localeCompare(b, 'fr'))
}

/** Names that look like a chromatogram: "chromato", "C10-C40", "HCT", "GC-FID". */
export const estNomChromato = (nom: string) => /chromat|c10.?c40|\bhct\b|gc.?fid|empreinte/i.test(nom)

const pluriel = (n: number, mot: string) => `${n} ${mot}${n > 1 ? 's' : ''}`

/** Short count by matrix for a campaign: "8 eaux · 6 sols". */
export function resumeMatrices(c: Pick<Campagne, 'matrices'>): string {
  return MATRICES.filter((m) => c.matrices[m])
    .map((m) => `${LIBELLES_MATRICE[m]} (${pluriel(c.matrices[m]!, 'fichier')})`)
    .join(' · ')
}
