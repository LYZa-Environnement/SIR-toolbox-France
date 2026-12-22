/**
 * Time-series reading of a monitoring history, series by series (one well,
 * one compound), then for the whole network.
 *
 * Per series, on the analysis window and the results not set aside:
 * - quantification frequency, range, mean and median with results below
 *   the LQ at half the LQ (directive 2009/90/CE, art. 5), comparison to the
 *   reference value, exceedances;
 * - Mann-Kendall test and Theil-Sen slope with its confidence interval,
 *   seasonal Kendall when high- and low-water campaigns alternate, Pettitt
 *   change point, LOWESS smoothing;
 * - a trend class after MAROS (AFCEE, 2004) — the confidence in the sign
 *   of S and the coefficient of variation — with the significance level
 *   chosen by the user: "hausse"/"baisse" at p ≤ α (two-sided), "probable"
 *   at p ≤ 2α, else "stable" (COV < 1) or "sans tendance nette";
 * - for a significant decrease, a first-order decay constant and half-life
 *   (Theil-Sen on ln C), and the time the fitted decrease would take to
 *   reach the reference value — an indicative projection;
 * - doubtful results: residuals from the Theil-Sen line on log values
 *   beyond 4 robust standard deviations and a factor 3.
 *
 * Results below the LQ enter the rank tests by one of three conventions:
 * - "lq-max" (default): censored at the highest LQ of the series — every
 *   result below it, quantified or not, is a tie at that level (Helsel,
 *   2012): no trend can be produced by a change of LQ;
 * - "lq": the LQ itself (HYPE, BRGM);
 * - "demi-lq": half the LQ (directive 2009/90/CE, CIS guidance n° 18).
 * With one LQ throughout, the three give the same ranks, hence the same test.
 *
 * Network-wide: key facts ranked by importance, prompts for the monitoring
 * programme (families of compounds or wells that could be dropped), the
 * chloroethene dechlorination over time, water levels and their link with
 * concentrations, upgradient / downgradient comparison by campaign.
 *
 * Pure.
 */

import { CHAINES, compact } from '../resultats/expert/diagnostics.ts'
import { familleSomme } from '../resultats/campagnes.ts'
import { valeurGuideEn } from '../resultats/guides.ts'
import { formatDate } from './dates.ts'
import { influencesNappe, NOMS_SENS, type Influence, type InfluencesNappe } from './saison.ts'
import type { Base, Campagne, Compose, Corrections, Niveau, Ouvrage, Resultat } from './modele.ts'
import {
  ecartType,
  kendallSaisonnier,
  kendallTau,
  lowess,
  mannKendall,
  mediane,
  moyenne,
  pettitt,
  sen,
  type KendallSaisonnier,
  type MannKendall,
  type Sen,
} from './stats.ts'

// ---- Settings -----------------------------------------------------------------------------------

export type Censure = 'lq-max' | 'lq' | 'demi-lq'

export const LIBELLES_CENSURE: Record<Censure, { court: string; long: string }> = {
  'lq-max': {
    court: 'Censure à la LQ la plus élevée',
    long: 'Tout résultat inférieur à la LQ la plus élevée de la chronique, quantifié ou non, est traité comme un ex aequo à ce niveau (Helsel, 2012) : un changement de LQ ne peut pas créer de tendance.',
  },
  lq: { court: 'Remplacement par la LQ', long: 'Les résultats < LQ prennent la valeur de leur LQ (convention de l’outil HYPE du BRGM).' },
  'demi-lq': {
    court: 'Remplacement par LQ/2',
    long: 'Les résultats < LQ prennent la moitié de leur LQ (directive 2009/90/CE, art. 5 ; guide européen CIS n° 18).',
  },
}

export interface Reglages {
  /** Significance level of the trend tests (two-sided). */
  alpha: number
  /** Fewest results for a test. */
  nMin: number
  /** Results from which a series is long enough for a robust reading (HYPE asks 10). */
  nRobuste: number
  censure: Censure
  /** Analysis window (ISO), null for the whole history. */
  debut: string | null
  fin: string | null
  /** Share of the reference value from which a rising series calls for attention (arrêté du 17 décembre 2008, art. 9 : 75 %). */
  vigilance: number
  /** Coefficient of variation below which a series without trend is "stable" (MAROS). */
  covStable: number
  /** End of an active remediation (ISO), to look for a rebound after it. */
  finTraitement: string | null
}

export const REGLAGES_DEFAUT: Reglages = { alpha: 0.05, nMin: 4, nRobuste: 10, censure: 'lq-max', debut: null, fin: null, vigilance: 0.75, covStable: 1, finTraitement: null }

// ---- Classes ------------------------------------------------------------------------------------

export type Classe = 'hausse' | 'hausse-probable' | 'sans-tendance' | 'stable' | 'baisse-probable' | 'baisse' | 'non-quantifie' | 'insuffisant'

export const CLASSES: Record<Classe, { libelle: string; court: string; symbole: string; couleur: string; fond: string; texte: string }> = {
  hausse: { libelle: 'Hausse significative', court: 'Hausse', symbole: '▲', couleur: '#B42318', fond: '#FBE3E0', texte: '#8A1C12' },
  'hausse-probable': { libelle: 'Hausse probable', court: 'Hausse prob.', symbole: '△', couleur: '#D9730D', fond: '#FCEBD7', texte: '#8A4A06' },
  'sans-tendance': { libelle: 'Sans tendance nette (variabilité forte)', court: 'Variable', symbole: '≈', couleur: '#8A6D3B', fond: '#F4EEDF', texte: '#5E4A26' },
  stable: { libelle: 'Stable', court: 'Stable', symbole: '●', couleur: '#5B6B7A', fond: '#E9EDF1', texte: '#3B4856' },
  'baisse-probable': { libelle: 'Baisse probable', court: 'Baisse prob.', symbole: '▽', couleur: '#3A8F6A', fond: '#E1F2E9', texte: '#1F5E42' },
  baisse: { libelle: 'Baisse significative', court: 'Baisse', symbole: '▼', couleur: '#1F6B45', fond: '#D3EBDD', texte: '#14482E' },
  'non-quantifie': { libelle: 'Jamais quantifié', court: '< LQ', symbole: '○', couleur: '#A6ADB4', fond: '#F4F5F6', texte: '#6B7480' },
  insuffisant: { libelle: 'Données insuffisantes', court: 'n insuffisant', symbole: '·', couleur: '#C3C8CD', fond: '#FAFAFA', texte: '#8A9199' },
}

export const ORDRE_CLASSES: Classe[] = ['hausse', 'hausse-probable', 'sans-tendance', 'stable', 'baisse-probable', 'baisse', 'non-quantifie', 'insuffisant']

// ---- Series -------------------------------------------------------------------------------------

export interface Reference {
  valeur: number
  source: string
  /** Chosen by the user rather than from the ERM table. */
  saisie: boolean
}

export interface PointSerie {
  resultat: Resultat
  t: number
  date: string
  valeur: number
  inferieur: boolean
  regime: 'HE' | 'BE' | null
  exclu: boolean
  dansFenetre: boolean
  atypique: boolean
  /** Value used by the rank tests (after the censoring convention). */
  rang: number
}

export interface Horizon {
  /** Decimal year at which the fitted line meets the reference value. */
  annee: number
  /** Range from the confidence interval of the slope (null when open-ended). */
  plusTot: number | null
  plusTard: number | null
  sens: 'sous' | 'au-dessus'
}

export interface AnalyseSerie {
  cle: string
  ouvrage: Ouvrage
  compose: Compose
  reference: Reference | null
  points: PointSerie[]
  retenus: PointSerie[]
  n: number
  nQ: number
  frequence: number
  premiere: PointSerie | null
  derniere: PointSerie | null
  min: number | null
  max: number | null
  maxPoint: PointSerie | null
  moyenne: number | null
  mediane: number | null
  cov: number | null
  ratioDernier: number | null
  ratioMax: number | null
  depassements: number
  /** Last campaigns in a row above the reference. */
  depassementsConsecutifs: number
  lqMin: number | null
  lqMax: number | null
  lqVariable: boolean
  lqSuperieureReference: boolean
  /** LQ of the latest result below the LQ. */
  lqDerniere: number | null
  statut: 'non-quantifie' | 'insuffisant' | 'teste'
  classe: Classe
  mk: MannKendall | null
  sen: Sen | null
  /** Theil-Sen slope over the median of the series, % per year. */
  senRelatif: number | null
  saisonnier: KendallSaisonnier | null
  rupture: { indice: number; entre: [string, string]; t: number; p: number; hausse: boolean; avant: number; apres: number } | null
  decroissance: { k: number; demiVie: number; kBas: number | null; kHaut: number | null } | null
  horizon: Horizon | null
  lissage: { t: number; v: number }[] | null
  apparition: boolean
  disparition: boolean
  /** Below the reference now, above it before in the window. */
  repasseSous: boolean
  /** Rising and at or above `vigilance` × reference. */
  vigilance: boolean
  courte: boolean
  avertissements: string[]
}

const quantifies = (ps: PointSerie[]) => ps.filter((p) => !p.inferieur)
const demiLQ = (p: PointSerie) => (p.inferieur ? p.valeur / 2 : p.valeur)

/** Values for the rank tests under the censoring convention. */
function rangs(ps: PointSerie[], censure: Censure): number[] {
  if (censure === 'lq') return ps.map((p) => p.valeur)
  if (censure === 'demi-lq') return ps.map(demiLQ)
  const lqs = ps.filter((p) => p.inferieur).map((p) => p.valeur)
  if (!lqs.length) return ps.map((p) => p.valeur)
  const L = Math.max(...lqs)
  return ps.map((p) => (p.inferieur || p.valeur < L ? L : p.valeur))
}

function classer(mk: MannKendall | null, cov: number | null, r: Reglages): Classe {
  if (!mk) return 'insuffisant'
  if (mk.S > 0 && mk.pBilateral <= r.alpha) return 'hausse'
  if (mk.S < 0 && mk.pBilateral <= r.alpha) return 'baisse'
  if (mk.S > 0 && mk.pBilateral <= 2 * r.alpha) return 'hausse-probable'
  if (mk.S < 0 && mk.pBilateral <= 2 * r.alpha) return 'baisse-probable'
  return cov !== null && cov < r.covStable ? 'stable' : 'sans-tendance'
}

/** Doubtful results: far from the Theil-Sen line fitted on log values. */
function atypiques(ps: PointSerie[]): Set<PointSerie> {
  const q = ps.filter((p) => !p.inferieur && p.valeur > 0)
  const out = new Set<PointSerie>()
  if (q.length < 6) return out
  const t = q.map((p) => p.t)
  const y = q.map((p) => Math.log10(p.valeur))
  const s = sen(t, y)
  if (!s) return out
  const residus = y.map((v, i) => v - (s.ordonnee + s.pente * t[i]))
  const m = mediane(residus)
  const mad = mediane(residus.map((e) => Math.abs(e - m))) * 1.4826
  q.forEach((p, i) => {
    const e = residus[i] - m
    if (Math.abs(e) > Math.max(4 * mad, Math.log10(3))) out.add(p)
  })
  return out
}

function analyserSerie(ouvrage: Ouvrage, compose: Compose, resultats: Resultat[], reference: Reference | null, regimes: Map<string, 'HE' | 'BE' | null>, r: Reglages): AnalyseSerie {
  const dans = (date: string) => (!r.debut || date >= r.debut) && (!r.fin || date <= r.fin)
  const points: PointSerie[] = resultats.map((x) => ({
    resultat: x,
    t: x.t,
    date: x.date,
    valeur: x.valeur,
    inferieur: x.inferieur,
    regime: regimes.get(x.campagne) ?? null,
    exclu: x.exclu,
    dansFenetre: dans(x.date),
    atypique: false,
    rang: x.valeur,
  }))
  const fenetre = points.filter((p) => p.dansFenetre)
  for (const p of atypiques(fenetre.filter((x) => !x.exclu))) p.atypique = true
  const retenus = fenetre.filter((p) => !p.exclu)
  const rs = rangs(retenus, r.censure)
  retenus.forEach((p, i) => (p.rang = rs[i]))
  const q = quantifies(retenus)
  const n = retenus.length
  const nQ = q.length
  const avertissements: string[] = []
  const valeursDemi = retenus.map(demiLQ)
  const moy = n ? moyenne(valeursDemi) : null
  const sd = n > 1 ? ecartType(valeursDemi) : null
  const cov = moy && sd !== null && moy > 0 ? sd / moy : null
  const lqs = retenus.filter((p) => p.inferieur).map((p) => p.valeur)
  const lqMin = lqs.length ? Math.min(...lqs) : null
  const lqMax = lqs.length ? Math.max(...lqs) : null
  const lqVariable = lqMin !== null && lqMax !== null && lqMin > 0 && lqMax / lqMin >= 2
  const ref = reference?.valeur ?? null
  const lqSuperieureReference = ref !== null && lqMax !== null && lqMax > ref
  const derniereCensuree = [...retenus].reverse().find((p) => p.inferieur)
  const lqDerniere = derniereCensuree?.valeur ?? null
  const premiere = retenus[0] ?? null
  const derniere = retenus[n - 1] ?? null
  const maxPoint = q.length ? q.reduce((a, b) => (b.valeur > a.valeur ? b : a)) : null
  const depasse = (p: PointSerie) => ref !== null && !p.inferieur && p.valeur > ref
  let depassementsConsecutifs = 0
  for (let i = n - 1; i >= 0 && depasse(retenus[i]); i--) depassementsConsecutifs++

  let statut: AnalyseSerie['statut'] = 'teste'
  let mk: MannKendall | null = null
  let s: Sen | null = null
  if (nQ === 0) statut = 'non-quantifie'
  else if (n < r.nMin) statut = 'insuffisant'
  if (statut === 'teste') {
    mk = mannKendall(rs)
    s = mk ? sen(retenus.map((p) => p.t), rs, mk.varS, r.alpha) : null
  }
  const classe: Classe = statut === 'non-quantifie' ? 'non-quantifie' : statut === 'insuffisant' ? 'insuffisant' : classer(mk, cov, r)
  const med = n ? mediane(valeursDemi) : null
  const senRelatif = s && med && med > 0 ? (s.pente / med) * 100 : null

  // Seasonal Kendall: both regimes with 3 results at least.
  let saisonnier: KendallSaisonnier | null = null
  if (statut === 'teste') {
    const parRegime = (g: 'HE' | 'BE') => retenus.map((p, i) => ({ p, v: rs[i] })).filter((x) => x.p.regime === g)
    const he = parRegime('HE')
    const be = parRegime('BE')
    if (he.length >= 3 && be.length >= 3) {
      saisonnier = kendallSaisonnier([
        { saison: 'HE', t: he.map((x) => x.p.t), x: he.map((x) => x.v) },
        { saison: 'BE', t: be.map((x) => x.p.t), x: be.map((x) => x.v) },
      ])
    }
  }

  // Change point.
  let rupture: AnalyseSerie['rupture'] = null
  if (statut === 'teste' && n >= 8) {
    const pt = pettitt(rs)
    if (pt && pt.p <= r.alpha && pt.indice < n - 1) {
      const avant = retenus.slice(0, pt.indice + 1).map(demiLQ)
      const apres = retenus.slice(pt.indice + 1).map(demiLQ)
      rupture = {
        indice: pt.indice,
        entre: [retenus[pt.indice].date, retenus[pt.indice + 1].date],
        t: (retenus[pt.indice].t + retenus[pt.indice + 1].t) / 2,
        p: pt.p,
        hausse: pt.hausse,
        avant: mediane(avant),
        apres: mediane(apres),
      }
    }
  }

  // First-order decrease, and the time to the reference value.
  let decroissance: AnalyseSerie['decroissance'] = null
  let horizon: Horizon | null = null
  const positifs = retenus.every((p) => demiLQ(p) > 0)
  if (statut === 'teste' && nQ >= 4 && positifs && mk) {
    const ln = retenus.map((p) => Math.log(demiLQ(p)))
    const sl = sen(retenus.map((p) => p.t), ln, mk.varS, r.alpha)
    if (sl) {
      if ((classe === 'baisse' || classe === 'baisse-probable') && sl.pente < 0) {
        const k = -sl.pente
        decroissance = { k, demiVie: Math.LN2 / k, kBas: sl.haute !== null ? -sl.haute : null, kHaut: sl.basse !== null ? -sl.basse : null }
      }
      if (ref !== null && ref > 0 && derniere) {
        const lnRef = Math.log(ref)
        const ajuste = sl.ordonnee + sl.pente * derniere.t
        // Every line of the interval goes through the median point of the series.
        const tMed = mediane(retenus.map((p) => p.t))
        const yMed = sl.ordonnee + sl.pente * tMed
        const atteinte = (pente: number | null) => {
          if (!pente) return null
          const a = derniere.t + (lnRef - (yMed + pente * (derniere.t - tMed))) / pente
          return a >= derniere.t && a - derniere.t < 200 ? a : null
        }
        if ((classe === 'baisse' || classe === 'baisse-probable') && sl.pente < 0 && ajuste > lnRef) {
          const a = atteinte(sl.pente)
          const tot = sl.basse !== null && sl.basse < 0 ? atteinte(sl.basse) : null
          const tard = sl.haute !== null && sl.haute < 0 ? atteinte(sl.haute) : null
          if (a !== null) horizon = { annee: a, plusTot: tot, plusTard: tard, sens: 'sous' }
        } else if ((classe === 'hausse' || classe === 'hausse-probable') && sl.pente > 0 && ajuste < lnRef) {
          const a = atteinte(sl.pente)
          const tot = sl.haute !== null && sl.haute > 0 ? atteinte(sl.haute) : null
          const tard = sl.basse !== null && sl.basse > 0 ? atteinte(sl.basse) : null
          if (a !== null) horizon = { annee: a, plusTot: tot, plusTard: tard, sens: 'au-dessus' }
        }
      }
    }
  }

  // Smoothing on log values when all are positive (the charts are often logarithmic).
  let lissage: AnalyseSerie['lissage'] = null
  if (n >= 6 && nQ >= 3) {
    const v = retenus.map(demiLQ)
    const log = v.every((x) => x > 0)
    const y = log ? v.map((x) => Math.log10(x)) : v
    const l = lowess(retenus.map((p) => p.t), y, 0.6)
    lissage = retenus.map((p, i) => ({ t: p.t, v: log ? 10 ** l[i] : l[i] }))
  }

  // Appearance / disappearance at the end of the window.
  const fin = retenus.slice(-2)
  const debut = retenus.slice(0, -2)
  const apparition = n >= 4 && fin.some((p) => !p.inferieur) && debut.length >= 2 && debut.every((p) => p.inferieur)
  const disparition = n >= 4 && fin.length === 2 && fin.every((p) => p.inferieur) && debut.some((p) => !p.inferieur)
  const repasseSous = ref !== null && !!derniere && !depasse(derniere) && retenus.slice(0, -1).some(depasse) && fin.every((p) => !depasse(p))
  const ratio = (p: PointSerie | null) => (p && ref ? (p.inferieur ? 0 : p.valeur / ref) : null)
  const ratioDernier = ratio(derniere)
  const vigilance = (classe === 'hausse' || classe === 'hausse-probable') && ratioDernier !== null && ratioDernier >= r.vigilance

  const courte = statut === 'teste' && n < r.nRobuste
  if (courte) avertissements.push(`Chronique courte (${n} résultats, ${r.nRobuste} recommandés pour un test robuste).`)
  if (statut === 'teste' && nQ / n < 0.2) avertissements.push('Plus de 80 % de résultats < LQ : tendance peu informative.')
  if (lqVariable) avertissements.push(`LQ variables (${fr(lqMin!)} à ${fr(lqMax!)} ${compose.unite}).`)
  if (lqSuperieureReference) avertissements.push(`LQ (${fr(lqMax!)}) supérieure à la valeur de référence (${fr(ref!)}).`)

  return {
    cle: `${ouvrage.cle}|${compose.cle}`,
    ouvrage,
    compose,
    reference,
    points,
    retenus,
    n,
    nQ,
    frequence: n ? nQ / n : 0,
    premiere,
    derniere,
    min: q.length ? Math.min(...q.map((p) => p.valeur)) : null,
    max: maxPoint?.valeur ?? null,
    maxPoint,
    moyenne: moy,
    mediane: med,
    cov,
    ratioDernier,
    ratioMax: ratio(maxPoint),
    depassements: retenus.filter(depasse).length,
    depassementsConsecutifs,
    lqMin,
    lqMax,
    lqVariable,
    lqSuperieureReference,
    lqDerniere,
    statut,
    classe,
    mk,
    sen: s,
    senRelatif,
    saisonnier,
    rupture,
    decroissance,
    horizon,
    lissage,
    apparition,
    disparition,
    repasseSous,
    vigilance,
    courte,
    avertissements,
  }
}

// ---- Formatting -----------------------------------------------------------------------------------

export function fr(x: number | null | undefined, chiffres = 3): string {
  if (x === null || x === undefined || !Number.isFinite(x)) return '–'
  if (x === 0) return '0'
  return Number(x.toPrecision(chiffres)).toLocaleString('fr-FR', { maximumFractionDigits: 10 })
}

export function frP(p: number | null | undefined): string {
  if (p === null || p === undefined) return '–'
  if (p < 0.001) return '< 0,001'
  return p.toLocaleString('fr-FR', { maximumFractionDigits: 3, minimumFractionDigits: 3 })
}

const annee = (t: number) => Math.floor(t)
/** "p = 0,033" or "p < 0,001". */
export const pTexte = (p: number | null | undefined) => (p === null || p === undefined ? 'p –' : p < 0.001 ? 'p < 0,001' : `p = ${frP(p)}`)

export const frAnnee = (t: number | null) => (t === null ? '–' : String(annee(t)))

/** "+12 µg/l/an (+8 %/an)" */
export function frPente(s: AnalyseSerie): string {
  if (!s.sen) return '–'
  const signe = s.sen.pente > 0 ? '+' : ''
  const rel = s.senRelatif !== null && Number.isFinite(s.senRelatif) ? ` (${s.senRelatif > 0 ? '+' : ''}${fr(s.senRelatif, 2)} %/an)` : ''
  return `${signe}${fr(s.sen.pente)} ${s.compose.unite}/an${rel}`
}

// ---- Network ---------------------------------------------------------------------------------------

export type NiveauFait = 'alerte' | 'vigilance' | 'favorable' | 'info'

export interface Fait {
  niveau: NiveauFait
  titre: string
  detail: string
  ouvrage?: string
  compose?: string
  /** For ranking: higher first. */
  poids: number
}

export type VerdictPiste = 'retirer' | 'a-confirmer' | 'conserver'

export const LIBELLES_PISTE: Record<VerdictPiste, { libelle: string; couleur: string; fond: string }> = {
  retirer: { libelle: 'Suppression envisageable', couleur: '#1F6B45', fond: '#DDF0E4' },
  'a-confirmer': { libelle: 'À confirmer', couleur: '#8A5300', fond: '#FCE8C8' },
  conserver: { libelle: 'À conserver', couleur: '#3B4856', fond: '#E9EDF1' },
}

/** « BTEX (sauf PZ5) ». */
export const ciblePiste = (p: Piste) => (p.sauf.length ? `${p.cible} (sauf ${p.sauf.join(', ')})` : p.cible)

/** Share of the wells, the upgradient ones aside, from which a family must be removable: « a large part of the wells ». */
export const PART_FAMILLE = 2 / 3

/** Can a whole family of compounds, or a well, leave the monitoring programme? */
export interface Piste {
  verdict: VerdictPiste
  portee: 'famille' | 'ouvrage'
  cle: string
  cible: string
  /** Wells that keep the family, when it can only leave a large part of the network. */
  sauf: string[]
  /** What the results show, then what stands in the way or remains to be checked. */
  texte: string
  /** Campaigns with results in the window. */
  campagnes: number
  /** Highest quantified result over its reference value (null: nothing quantified, or no reference value). */
  ratioMax: number | null
}

export interface EspeceTemps {
  code: string
  libelle: string
  couleur: string
  chlores: number
}

export interface MelangeMoyen {
  /** Molar share of each species. */
  parts: number[]
  total: number
  chlores: number
}

export interface Degradation {
  ouvrage: Ouvrage
  especes: EspeceTemps[]
  /** Per campaign: µmol/l of each species (0 when < LQ), total, mean chlorine number. */
  campagnes: { campagne: Campagne; moles: number[]; total: number; chlores: number | null }[]
  tendanceChlores: MannKendall | null
  /** Trend of the total of the chloroethenes in moles: dilution or transformation. */
  tendanceTotal: MannKendall | null
  /** Ethene / ethane among the analyses (end of the chain). */
  finAnalysee: boolean
  /** Reading of the last campaigns. */
  stade: 'stagnation-dce' | 'accumulation-cv' | 'complete' | null
  /** Mean composition of the first and last campaigns quantified (up to three each). */
  debut: MelangeMoyen
  fin: MelangeMoyen
  /** One-line reading, for the overview of the wells. */
  bilan: { niveau: 'ok' | 'vigilance' | 'alerte' | 'neutre'; texte: string }
  /** Sentences explaining what the mean chlorine number and the total say. */
  lecture: string[]
}

export interface EcoulementCampagne {
  campagne: Campagne
  /** Wells used (coordinates and head known). */
  n: number
  /** Hydraulic gradient (m/m). */
  gradient: number
  /** Direction the water flows to, in degrees from north, clockwise. */
  azimut: number
  /** Fit of the plane through the heads. */
  r2: number
}

export interface Ecoulement {
  campagnes: EcoulementCampagne[]
  azimutMoyen: number
  /** Circular standard deviation of the directions (degrees). */
  dispersion: number
  gradientMedian: number
  /** Wells along the mean flow, upgradient first, with the position the flow gives them. */
  ordre: { ouvrage: Ouvrage; abscisse: number; attendue: 'amont' | 'droit' | 'aval' }[]
  /** Declared upgradient but downgradient along the flow, or the reverse. */
  incoherences: { ouvrage: Ouvrage; declaree: string; attendue: string }[]
}

export interface PiezoOuvrage {
  ouvrage: Ouvrage
  /** Head (m NGF) when known, else minus the depth to water. */
  serie: { t: number; date: string; v: number; campagne: string | null }[]
  enCharge: boolean
  amplitude: number | null
  mk: MannKendall | null
  sen: Sen | null
}

export interface AmontAvalCompose {
  compose: Compose
  /** Per campaign: highest result upgradient, on site, downgradient (null: no well or not analysed). */
  campagnes: { campagne: Campagne; amont: PointMax | null; droit: PointMax | null; aval: PointMax | null }[]
  /** Share of campaigns where the compound is quantified upgradient. */
  frequenceAmont: number
}

export interface FluxContinu {
  compose: Compose
  /** Campaigns where the compound is higher downgradient than upgradient (factor 2, or not quantified upgradient). */
  campagnes: number
  /** Of the campaigns with results both upgradient and downgradient. */
  comparables: number
  /** Including the last two. */
  recent: boolean
  depasse: boolean
  /** A metal: the natural background is to be considered before concluding to a site impact. */
  metal: boolean
}

export type StatutGrille = 'ok' | 'partiel' | 'non' | 'a-verifier'

export const LIBELLES_STATUT_GRILLE: Record<StatutGrille, { libelle: string; couleur: string; fond: string }> = {
  ok: { libelle: 'Satisfait', couleur: '#1F6B45', fond: '#DDF0E4' },
  partiel: { libelle: 'Partiel', couleur: '#8A5300', fond: '#FCE8C8' },
  non: { libelle: 'Non satisfait', couleur: '#9C2A1C', fond: '#F8D7D3' },
  'a-verifier': { libelle: 'À vérifier', couleur: '#3B4856', fond: '#E9EDF1' },
}

/** One point of the reading grid of the guide « Évolution et arrêt de la surveillance des eaux souterraines » (BRGM/INERIS, déc. 2022). */
export interface PointGrille {
  etape: 2 | 3 | 4
  code: string
  intitule: string
  statut: StatutGrille
  constat: string
  /** Page of the guide (x/52). */
  page: number
}

export interface PointMax {
  valeur: number
  inferieur: boolean
  ouvrage: string
}

export interface IndicateurCampagne {
  campagne: Campagne
  prelevements: number
  quantifies: number
  depassements: number
  ouvragesDepassement: string[]
}

export interface Analyse {
  base: Base
  reglages: Reglages
  campagnes: Campagne[]
  ouvrages: Ouvrage[]
  series: AnalyseSerie[]
  parCle: Map<string, AnalyseSerie>
  references: Map<string, Reference | null>
  /** Compounds quantified at least once in the window. */
  composesQuantifies: Compose[]
  /** Analysed in the window, never quantified. */
  composesJamais: Compose[]
  comptes: Record<Classe, number>
  faits: Fait[]
  pistes: Piste[]
  indicateurs: IndicateurCampagne[]
  degradation: Degradation[]
  piezo: PiezoOuvrage[]
  /** Concentrations in high and in low water. */
  influences: InfluencesNappe
  ecoulement: Ecoulement | null
  amontAval: AmontAvalCompose[]
  /** Checks of the BRGM/INERIS 2022 guide on changing or stopping groundwater monitoring. */
  grille: PointGrille[]
  /** Compounds higher downgradient than upgradient campaign after campaign (guide 2022, p. 18). */
  fluxContinu: FluxContinu[]
  /** Series falling while the water table is low (guide 2022, p. 17). */
  baissesNappeBasse: AnalyseSerie[]
  /** After the end of the remediation: series with a rebound, and the number of campaigns since. */
  rebonds: { series: AnalyseSerie[]; campagnesApres: number } | null
  /** First and last date of the window as analysed. */
  debut: string
  fin: string
}

export function reference(c: Compose, corrections: Corrections): Reference | null {
  if (c.cle in corrections.references) {
    const v = corrections.references[c.cle]
    return v === null ? null : { valeur: v, source: 'saisie', saisie: true }
  }
  if (c.terrain) return null
  const g = valeurGuideEn('eau', c.parametre, { metaux: 'sur site', repere: 'r1' }, c.unite)
  return g ? { valeur: g.valeur, source: g.source, saisie: false } : null
}

/** A daughter product of the chlorinated solvents is kept while its parents are present. */
const FILLES: Record<string, string[]> = {
  chloruredevinyle: ['tetrachloroethylene', 'trichloroethylene', 'cis12dichloroethylene', '11dichloroethylene', 'trans12dichloroethylene'],
  chloroethylene: ['tetrachloroethylene', 'trichloroethylene', 'cis12dichloroethylene'],
  cis12dichloroethylene: ['tetrachloroethylene', 'trichloroethylene'],
  trans12dichloroethylene: ['tetrachloroethylene', 'trichloroethylene'],
  '11dichloroethylene': ['trichloroethylene', '111trichloroethane'],
  trichloroethylene: ['tetrachloroethylene'],
  '11dichloroethane': ['111trichloroethane'],
  chloroethane: ['11dichloroethane', '111trichloroethane'],
}

export function analyser(base: Base, corrections: Corrections, r: Reglages): Analyse {
  const ouvrages = base.ouvrages.filter((o) => !o.exclu)
  const dans = (date: string) => (!r.debut || date >= r.debut) && (!r.fin || date <= r.fin)
  const campagnes = base.campagnes.filter((c) => dans(c.date))
  const regimes = new Map(base.campagnes.map((c) => [c.id, c.regime]))
  const references = new Map(base.composes.map((c) => [c.cle, reference(c, corrections)]))

  const parSerie = new Map<string, Resultat[]>()
  for (const x of base.resultats) {
    const k = `${x.ouvrage}|${x.compose}`
    ;(parSerie.get(k) ?? parSerie.set(k, []).get(k)!).push(x)
  }
  const series: AnalyseSerie[] = []
  for (const c of base.composes) {
    for (const o of ouvrages) {
      const rs = parSerie.get(`${o.cle}|${c.cle}`)
      if (!rs?.length) continue
      series.push(analyserSerie(o, c, rs, references.get(c.cle) ?? null, regimes, r))
    }
  }
  const parCle = new Map(series.map((s) => [s.cle, s]))
  const actives = series.filter((s) => s.n > 0)
  const composesQuantifies = base.composes.filter((c) => actives.some((s) => s.compose === c && s.nQ > 0))
  const composesJamais = base.composes.filter((c) => !c.terrain && actives.some((s) => s.compose === c) && !actives.some((s) => s.compose === c && s.nQ > 0))
  const comptes = Object.fromEntries(ORDRE_CLASSES.map((k) => [k, 0])) as Record<Classe, number>
  for (const s of actives) if (!s.compose.terrain) comptes[s.classe]++

  const indicateurs: IndicateurCampagne[] = campagnes.map((c) => {
    const rs = base.resultats.filter((x) => x.campagne === c.id && !x.exclu && ouvrages.some((o) => o.cle === x.ouvrage))
    const dep = rs.filter((x) => {
      const ref = references.get(x.compose)
      const comp = base.composes.find((k) => k.cle === x.compose)
      return ref && !comp?.calcule && !x.inferieur && x.valeur > ref.valeur
    })
    return {
      campagne: c,
      prelevements: new Set(rs.map((x) => x.ouvrage)).size,
      quantifies: rs.filter((x) => !x.inferieur && !base.composes.find((k) => k.cle === x.compose)?.terrain).length,
      depassements: dep.length,
      ouvragesDepassement: [...new Set(dep.map((x) => x.ouvrage))],
    }
  })

  const degradation = degradations(base, ouvrages, campagnes, r)
  const piezo = piezometrie(base, ouvrages, r)
  const influences = influencesNappe(actives, piezo, ouvrages, campagnes, r)
  const ecoulement = ecoulements(base, ouvrages, campagnes)
  const amontAval = comparaisonAmontAval(base, ouvrages, campagnes, composesQuantifies)
  const fluxContinu = fluxAmontAval(amontAval, references)
  const baissesNappeBasse = baissesAvecNappeBasse(actives, piezo)
  const rebonds = r.finTraitement ? rebondsApres(actives, campagnes, r) : null
  const pistes = pistesSurveillance(actives, ouvrages, campagnes, r, ecoulement, rebonds, baissesNappeBasse)

  const resultat: Analyse = {
    base,
    reglages: r,
    campagnes,
    ouvrages,
    series,
    parCle,
    references,
    composesQuantifies,
    composesJamais,
    comptes,
    faits: [],
    pistes,
    indicateurs,
    degradation,
    piezo,
    influences,
    ecoulement,
    amontAval,
    grille: [],
    fluxContinu,
    baissesNappeBasse,
    rebonds,
    debut: campagnes[0]?.date ?? '',
    fin: campagnes[campagnes.length - 1]?.date ?? '',
  }
  resultat.grille = grilleGuide(resultat)
  resultat.faits = faitsParFamille(resultat)
  return resultat
}

/** Families of the compounds analysed, in the order of the laboratory (field readings and computed sums apart). */
export function famillesAnalysees(a: Analyse): string[] {
  return [...new Set(a.base.composes.filter((c) => !c.terrain && !c.calcule && a.series.some((s) => s.compose === c && s.n > 0)).map((c) => c.famille))]
}

/** Families whose sum is the computed compound: "Somme COHV" goes with the family of the solvents. */
function famillesDeSomme(a: Analyse): Map<string, Set<string>> {
  const m = new Map<string, Set<string>>()
  for (const c of a.base.composes) {
    if (c.terrain || c.calcule) continue
    const f = familleSomme(c.parametre)
    if (f) (m.get(f) ?? m.set(f, new Set()).get(f)!).add(c.famille)
  }
  return m
}

/** Whether a compound belongs to the families chosen (none chosen: every family); a computed sum follows its compounds. */
export function filtreFamilles(a: Analyse, familles: string[]): (c: Compose) => boolean {
  if (!familles.length) return () => true
  const sommes = famillesDeSomme(a)
  return (c) => (c.calcule ? [...(sommes.get(c.calcule) ?? [])].some((f) => familles.includes(f)) : familles.includes(c.famille))
}

/** The key facts of the families chosen (none chosen: every family), most important first. */
export function faitsParFamille(a: Analyse, familles: string[] = []): Fait[] {
  const garde = filtreFamilles(a, familles)
  const ethenes = a.base.composes.filter((c) => CHAINES[0].especes.some((e) => e.variantes.includes(compact(c.nom))))
  const faits = faitsMarquants(
    a.series.filter((s) => s.n > 0 && garde(s.compose)),
    a.composesJamais.filter(garde),
    a.campagnes,
    ethenes.some(garde) ? a.degradation : [],
    a.influences.series.filter((x) => garde(x.serie.compose) && !x.serie.compose.calcule),
    a.amontAval.filter((x) => garde(x.compose)),
    a.reglages,
    a.ecoulement,
  )
  faits.push(
    ...faitsGuide(
      a.fluxContinu.filter((f) => garde(f.compose)),
      a.baissesNappeBasse.filter((s) => garde(s.compose)),
      a.rebonds && { ...a.rebonds, series: a.rebonds.series.filter((s) => garde(s.compose)) },
      a.reglages,
    ),
  )
  return faits.sort((x, y) => y.poids - x.poids)
}

/** Facts kept per level (alerte, vigilance…): beyond, they no longer stand out. */
export const FAITS_PAR_NIVEAU = 10

export function faitsPrincipaux(faits: Fait[], limite = FAITS_PAR_NIVEAU): Fait[] {
  const vus: Partial<Record<NiveauFait, number>> = {}
  return faits.filter((f) => (vus[f.niveau] = (vus[f.niveau] ?? 0) + 1) <= limite)
}

// ---- Key facts ---------------------------------------------------------------------------------------

const nomSerie = (s: AnalyseSerie) => `${s.compose.nom} sur ${s.ouvrage.nom}`

function faitsMarquants(
  series: AnalyseSerie[],
  jamais: Compose[],
  campagnes: Campagne[],
  degr: Degradation[],
  influences: Influence[],
  amontAval: AmontAvalCompose[],
  r: Reglages,
  ecoulement: Ecoulement | null,
): Fait[] {
  const faits: Fait[] = []
  const pAlpha = (s: AnalyseSerie) => (s.mk ? pTexte(s.mk.pBilateral) : '')
  const rupt = (s: AnalyseSerie) =>
    s.rupture
      ? `saut de niveau entre le ${formatDate(s.rupture.entre[0])} et le ${formatDate(s.rupture.entre[1])} (test de Pettitt, ${pTexte(s.rupture.p)}) : médiane ${fr(s.rupture.avant)} puis ${fr(s.rupture.apres)} ${s.compose.unite}`
      : ''
  const enHausse = (s: AnalyseSerie) => s.classe === 'hausse' || s.classe === 'hausse-probable'
  const enBaisse = (s: AnalyseSerie) => s.classe === 'baisse' || s.classe === 'baisse-probable'
  /** Wells with a rising individual compound: their family sums add nothing. */
  const ouvragesEnHausse = new Set(series.filter((s) => enHausse(s) && !s.compose.calcule && !s.compose.terrain).map((s) => s.ouvrage.cle))
  const lqInadaptees = new Map<string, AnalyseSerie[]>()
  for (const s of series) {
    if (s.compose.terrain) continue
    const ref = s.reference
    const derniere = s.derniere
    const base = { ouvrage: s.ouvrage.cle, compose: s.compose.cle }
    const valeurDerniere = derniere ? `${derniere.inferieur ? '<' : ''}${fr(derniere.valeur)} ${s.compose.unite}` : ''
    const posRef = ref && s.ratioDernier !== null && s.ratioDernier > 0 ? ` (${fr(s.ratioDernier, 2)} × la valeur de référence de ${fr(ref.valeur)})` : ''
    const ruptureMemeSens = !!s.rupture && ((s.rupture.hausse && enHausse(s)) || (!s.rupture.hausse && enBaisse(s)))
    // A monotonic trend always shows a Pettitt change point; it is worth telling only as a marked step.
    const palier = ruptureMemeSens && s.rupture!.avant > 0 && Math.max(s.rupture!.apres / s.rupture!.avant, s.rupture!.avant / Math.max(s.rupture!.apres, 1e-12)) >= 8
    if (enHausse(s) && !(s.compose.calcule && ouvragesEnHausse.has(s.ouvrage.cle))) {
      const forte = s.classe === 'hausse'
      const audessus = !!ref && s.ratioDernier !== null && s.ratioDernier > 1
      faits.push({
        ...base,
        niveau: audessus || s.vigilance ? 'alerte' : 'vigilance',
        titre: `${forte ? 'Hausse significative' : 'Hausse probable'} : ${nomSerie(s)}`,
        detail: `${frPente(s)}, ${pAlpha(s)} ; dernier résultat ${valeurDerniere}${posRef}.${palier ? ` Évolution par palier : ${rupt(s)}.` : ''}${s.horizon?.sens === 'au-dessus' ? ` À ce rythme, la valeur de référence serait atteinte vers ${frAnnee(s.horizon.annee)}.` : ''}${s.vigilance && !audessus ? ` Au-delà de ${Math.round(r.vigilance * 100)} % de la valeur de référence.` : ''}`,
        poids: (forte ? 90 : 70) + (audessus ? 10 : 0) + Math.min(9, Math.log10(1 + (s.ratioDernier ?? 0)) * 5),
      })
    }
    if (s.apparition) {
      faits.push({
        ...base,
        niveau: ref && s.ratioDernier !== null && s.ratioDernier > 1 ? 'alerte' : 'vigilance',
        titre: `Apparition : ${nomSerie(s)}`,
        detail: `Quantifié aux dernières campagnes après ${s.retenus.slice(0, -2).length} campagnes sous la LQ ; dernier résultat ${valeurDerniere}${posRef}.`,
        poids: 75,
      })
    }
    if (s.rupture && !ruptureMemeSens && !s.compose.calcule) {
      faits.push({
        ...base,
        niveau: s.rupture.hausse ? 'vigilance' : 'favorable',
        titre: `Rupture ${s.rupture.hausse ? 'à la hausse' : 'à la baisse'} : ${nomSerie(s)}`,
        detail: `${rupt(s).charAt(0).toUpperCase()}${rupt(s).slice(1)} ; sur l'ensemble de la période : ${CLASSES[s.classe].libelle.toLowerCase()}.`,
        poids: s.rupture.hausse ? 72 : 40,
      })
    }
    if (ref && s.depassementsConsecutifs > 0 && !enHausse(s) && !s.compose.calcule) {
      const n = s.depassementsConsecutifs
      faits.push({
        ...base,
        niveau: n > 1 ? 'alerte' : 'vigilance',
        titre: `${n > 1 ? 'Dépassement persistant' : 'Dépassement à la dernière campagne'} : ${nomSerie(s)}`,
        detail: `${n > 1 ? `Au-dessus de la valeur de référence (${fr(ref.valeur)} ${s.compose.unite}) aux ${n} dernières campagnes` : `Dernier résultat ${valeurDerniere}, au-dessus de la valeur de référence (${fr(ref.valeur)} ${s.compose.unite})${s.depassements > 1 ? ` — ${s.depassements} dépassements sur la période` : ' — premier dépassement de la période'}`} ; ${CLASSES[s.classe].libelle.toLowerCase()}${enBaisse(s) ? ` (${frPente(s)})` : ''}.${s.horizon?.sens === 'sous' ? ` Projection de la décroissance : valeur de référence atteinte vers ${frAnnee(s.horizon.annee)}${s.horizon.plusTot && s.horizon.plusTard ? ` (${frAnnee(s.horizon.plusTot)} à ${frAnnee(s.horizon.plusTard)})` : ''}.` : ''}`,
        poids: (n > 1 ? 60 : 52) + Math.min(9, Math.log10(1 + (s.ratioDernier ?? 0)) * 5),
      })
    }
    if (s.classe === 'baisse') {
      faits.push({
        ...base,
        niveau: 'favorable',
        titre: `Baisse significative : ${nomSerie(s)}`,
        detail: `${frPente(s)}, ${pAlpha(s)}${s.decroissance ? ` ; demi-vie apparente ${fr(s.decroissance.demiVie, 2)} an${s.decroissance.demiVie >= 2 ? 's' : ''}` : ''} ; dernier résultat ${valeurDerniere}${posRef}.${palier ? ` Évolution par palier : ${rupt(s)}.` : ''}`,
        poids: (s.compose.calcule ? 32 : 30) + Math.min(9, Math.log10(1 + (s.ratioMax ?? 0)) * 5),
      })
    }
    if (s.repasseSous) {
      faits.push({
        ...base,
        niveau: 'favorable',
        titre: `Retour sous la valeur de référence : ${nomSerie(s)}`,
        detail: `Sous ${fr(ref!.valeur)} ${s.compose.unite} aux deux dernières campagnes, après ${s.depassements} dépassement${s.depassements > 1 ? 's' : ''} sur la période.`,
        poids: 35,
      })
    }
    if (ref && s.nQ === 0 && s.lqDerniere !== null && s.lqDerniere > ref.valeur) {
      ;(lqInadaptees.get(s.compose.cle) ?? lqInadaptees.set(s.compose.cle, []).get(s.compose.cle)!).push(s)
    }
  }
  for (const ss of lqInadaptees.values()) {
    const s = ss[0]
    faits.push({
      compose: s.compose.cle,
      niveau: 'vigilance',
      titre: `LQ inadaptée : ${s.compose.nom}`,
      detail: `Jamais quantifié sur ${ss.map((x) => x.ouvrage.nom).join(', ')}, mais la LQ actuelle (${fr(Math.max(...ss.map((x) => x.lqDerniere!)))} ${s.compose.unite}) dépasse la valeur de référence (${fr(s.reference!.valeur)}) : l'absence de dépassement n'est pas démontrée.`,
      poids: 50,
    })
  }
  for (const d of degr) {
    if (d.stade === 'stagnation-dce' || d.stade === 'accumulation-cv') {
      faits.push({
        ouvrage: d.ouvrage.cle,
        niveau: 'vigilance',
        titre: `${d.stade === 'stagnation-dce' ? 'Déchloration bloquée au stade DCE ?' : 'Accumulation de chlorure de vinyle'} : ${d.ouvrage.nom}`,
        detail: d.lecture.filter((t) => /représente/.test(t)).join(' '),
        poids: 58,
      })
    }
    if (d.tendanceChlores && d.tendanceChlores.pBilateral <= r.alpha) {
      const baisse = d.tendanceChlores.S < 0
      faits.push({
        ouvrage: d.ouvrage.cle,
        niveau: baisse ? 'info' : 'vigilance',
        titre: `${baisse ? 'Déchloration en cours' : 'Composition plus chlorée'} : ${d.ouvrage.nom}`,
        detail: baisse
          ? `Le nombre moyen d'atomes de chlore des chloroéthènes baisse significativement (${pTexte(d.tendanceChlores.pBilateral)}) : les produits de dégradation prennent le pas sur les composés parents.`
          : `Le nombre moyen d'atomes de chlore des chloroéthènes augmente (${pTexte(d.tendanceChlores.pBilateral)}) : apport de composés parents ou dégradation ralentie.`,
        poids: baisse ? 38 : 55,
      })
    }
  }
  if (ecoulement) {
    for (const x of ecoulement.incoherences) {
      faits.push({
        ouvrage: x.ouvrage.cle,
        niveau: 'vigilance',
        titre: `Position à vérifier : ${x.ouvrage.nom}`,
        detail: `Déclaré ${x.declaree === 'amont' ? 'en amont' : 'en aval'}, mais situé ${x.attendue === 'amont' ? 'en amont' : 'en aval'} le long de l'écoulement déduit des cotes de la nappe (vers le ${direction(ecoulement.azimutMoyen)}) : la lecture amont / aval et les pistes qui en dépendent sont à revoir.`,
        poids: 56,
      })
    }
    faits.push({
      niveau: 'info',
      titre: `Écoulement vers le ${direction(ecoulement.azimutMoyen)}`,
      detail: `Gradient hydraulique médian ${fr(ecoulement.gradientMedian * 1000, 2)} ‰ sur ${ecoulement.campagnes.length} campagne${ecoulement.campagnes.length > 1 ? 's' : ''} (plan ajusté sur les cotes de la nappe) ; ${ecoulement.dispersion > 45 ? `direction variable d'une campagne à l'autre (écart circulaire ${Math.round(ecoulement.dispersion)}°) : le rôle amont / aval des ouvrages peut changer selon la saison.` : `direction stable (écart circulaire ${Math.round(ecoulement.dispersion)}°).`}`,
      poids: ecoulement.dispersion > 45 ? 45 : 18,
    })
  }
  for (const x of influences) {
    const { serie, attendu } = x
    if (attendu !== null) {
      faits.push({
        ouvrage: serie.ouvrage.cle,
        compose: serie.compose.cle,
        niveau: 'vigilance',
        titre: `Conforme, mais mesuré en ${NOMS_SENS[x.sens === 'haut' ? 'bas' : 'haut']} : ${nomSerie(serie)}`,
        detail: `Dernier résultat ${fr(serie.derniere!.valeur)} ${serie.compose.unite}, sous la valeur de référence (${fr(serie.reference!.valeur)}) ; les concentrations sont d’ordinaire ${fr(Math.max(x.regime!.facteur, 1 / x.regime!.facteur), 2)} fois plus fortes en ${NOMS_SENS[x.sens!]}, soit environ ${fr(attendu)} ${serie.compose.unite} attendus. À vérifier par une campagne en ${NOMS_SENS[x.sens!]}.`,
        poids: 52,
      })
    }
  }
  for (const sens of ['haut', 'bas'] as const) {
    const nettes = influences.filter((x) => x.verdict === 'nette' && x.sens === sens)
    if (!nettes.length) continue
    faits.push({
      ...(nettes.length === 1 ? { ouvrage: nettes[0].serie.ouvrage.cle, compose: nettes[0].serie.compose.cle } : {}),
      niveau: 'info',
      titre: `Concentrations plus fortes en ${NOMS_SENS[sens]} : ${nettes.length === 1 ? nomSerie(nettes[0].serie) : `${nettes.length} séries`}`,
      detail: `${nettes.map((x) => `${nomSerie(x.serie)} (${x.regime ? `×${fr(Math.max(x.regime.facteur, 1 / x.regime.facteur), 2)}` : `tau ${fr(x.niveau!.c.tau, 2)}`})`).join(', ')}. ${sens === 'haut' ? 'Remobilisation dans la zone de battement ou lessivage de la zone non saturée possibles' : 'Moindre dilution possible'} ; garder une campagne en ${NOMS_SENS[sens]} dans le programme.`,
      poids: 30,
    })
  }
  for (const a of amontAval) {
    if (a.frequenceAmont >= 0.5 && !a.compose.calcule && !a.compose.terrain) {
      faits.push({
        compose: a.compose.cle,
        niveau: 'info',
        titre: `Présent à l'amont : ${a.compose.nom}`,
        detail: `Quantifié à l'amont à ${Math.round(a.frequenceAmont * 100)} % des campagnes : un apport extérieur au site (ou un fond géochimique pour un métal) est à considérer.`,
        poids: 28,
      })
    }
  }
  const hors = jamais.filter((c) => !c.calcule)
  if (hors.length) {
    faits.push({
      niveau: 'info',
      titre: `${hors.length} composé${hors.length > 1 ? 's' : ''} jamais quantifié${hors.length > 1 ? 's' : ''} sur la période`,
      detail: hors.map((c) => c.nom).join(', ') + '.',
      poids: 20,
    })
  }
  if (campagnes.length && campagnes.length < r.nRobuste) {
    faits.push({
      niveau: 'info',
      titre: `Chronique de ${campagnes.length} campagne${campagnes.length > 1 ? 's' : ''}`,
      detail: `En dessous de ${r.nRobuste} résultats par série, les tests de tendance restent indicatifs (l'outil HYPE du BRGM en demande au moins 10).`,
      poids: 15,
    })
  }
  return faits.sort((a, b) => b.poids - a.poids)
}

// ---- Monitoring programme prompts ---------------------------------------------------------------

/** Reference to the guide « Évolution et arrêt de la surveillance des eaux souterraines » (BRGM/INERIS pour le MTECT, déc. 2022). */
const GUIDE = (p: number | string) => `guide BRGM/INERIS « Évolution et arrêt de la surveillance des eaux souterraines » (2022), p. ${p}`

/** Fewest wells left after an abandonment: 3 (1 upgradient, 2 downgradient), 5 when the flow direction varies (guide 2022, p. 12 and 19). */
export function reseauMinimal(ecoulement: Ecoulement | null): number {
  return ecoulement && ecoulement.dispersion > 45 ? 5 : 3
}

/** Campaigns paired by campaign between two series of the same compound. */
function paires(a: AnalyseSerie, b: AnalyseSerie): { x: number; y: number }[] {
  const parCampagne = new Map(b.retenus.map((p) => [p.resultat.campagne, p.rang]))
  return a.retenus.flatMap((p) => {
    const y = parCampagne.get(p.resultat.campagne)
    return y === undefined ? [] : [{ x: p.rang, y }]
  })
}

/**
 * Adapting the monitoring programme means dropping a whole family of
 * compounds, on every well or on a large part of them, or a well; never one
 * compound here and there.
 *
 * - A family can leave the wells where it is never quantified, or stable or
 *   falling and always below the reference values. Everywhere: it leaves the
 *   programme. On two thirds of the wells at least (PART_FAMILLE): it leaves
 *   those, and stays on the others and upgradient, for comparison.
 * - A well can leave when all its compounds are stable or falling and below
 *   their reference values. Only one of the two (stable but above, or below
 *   but rising): to be confirmed. Both missing for a compound: kept.
 * - To be confirmed as well: history too short (4 campaigns, 2 years, high
 *   and low water), no reference value, or a well redundant with a neighbour
 *   (guide 2022, p. 19 and 46).
 * - An upgradient well always stays, and the network keeps 3 wells (5 when
 *   the flow direction varies) with 2 downgradient (p. 12, 19 and 30).
 */
function pistesSurveillance(
  series: AnalyseSerie[],
  ouvrages: Ouvrage[],
  campagnes: Campagne[],
  r: Reglages,
  ecoulement: Ecoulement | null,
  rebonds: Analyse['rebonds'],
  nappeBasse: AnalyseSerie[],
): Piste[] {
  const labo = series.filter((s) => !s.compose.terrain && !s.compose.calcule)
  const minimum = reseauMinimal(ecoulement)
  const parDate = new Map(campagnes.map((c) => [c.id, c]))
  const liste = (xs: string[], max = 4) => {
    const u = [...new Set(xs)]
    return u.length > max ? `${u.slice(0, max).join(', ')} et ${u.length - max} autre${u.length - max > 1 ? 's' : ''}` : u.join(', ')
  }

  const nom = (s: AnalyseSerie) => s.compose.nom
  /** `ouvrage`: a well leaves on « stable and / or below »; a family needs both. */
  function lire(ss: AnalyseSerie[], ouvrage: boolean) {
    const blocages: string[] = []
    const reserves: string[] = []
    const monte = (s: AnalyseSerie) => s.classe === 'hausse' || s.classe === 'hausse-probable'
    const calme = (s: AnalyseSerie) => s.classe === 'stable' || s.classe === 'baisse' || s.classe === 'baisse-probable'
    const toutDepasse = ss.filter((s) => s.depassements > 0)
    const toutMonte = ss.filter(monte)
    const depasse = toutDepasse.filter((s) => !ouvrage || !calme(s))
    // Rising below its reference value; without one, nothing says that it is low.
    const hausses = toutMonte.filter((s) => !ouvrage || !s.reference || s.depassements > 0)
    const calmesHautes = toutDepasse.filter((s) => !depasse.includes(s))
    const haussesBasses = toutMonte.filter((s) => !hausses.includes(s))
    if (calmesHautes.length) reserves.push(`stables ou en baisse, mais au-dessus de la valeur de référence sur la période : ${liste(calmesHautes.map(nom))}`)
    if (haussesBasses.length) reserves.push(`sous la valeur de référence, mais en hausse : ${liste(haussesBasses.map(nom))}`)
    const variables = ss.filter((s) => s.classe === 'sans-tendance' && !s.depassements && (s.ratioMax ?? 0) >= r.vigilance)
    const lq = ss.filter((s) => s.reference && s.lqDerniere !== null && s.derniere?.inferieur && s.lqDerniere > s.reference.valeur)
    const rebond = ss.filter((s) => rebonds?.series.includes(s))
    if (depasse.length) blocages.push(`au-dessus de la valeur de référence sur la période : ${liste(depasse.map(nom))}`)
    if (hausses.length) blocages.push(`en hausse : ${liste(hausses.map(nom))}`)
    if (rebond.length) blocages.push(`en remontée depuis l'arrêt du traitement : ${liste(rebond.map(nom))}`)
    if (variables.length) (ouvrage ? reserves : blocages).push(`variations fortes à l'approche de la valeur de référence : ${liste(variables.map(nom))}`)
    if (lq.length) (ouvrage ? reserves : blocages).push(`LQ actuelle au-dessus de la valeur de référence : ${liste(lq.map(nom))}`)

    const prelevees = [...new Set(ss.flatMap((s) => s.retenus.map((p) => p.resultat.campagne)))].map((id) => parDate.get(id)).filter((c): c is Campagne => !!c)
    const ts = prelevees.map((c) => c.t)
    const duree = ts.length ? Math.max(...ts) - Math.min(...ts) : 0
    const n = prelevees.length
    if (n < 4 || duree < 2) reserves.push(`recul insuffisant (${n} campagne${n > 1 ? 's' : ''} sur ${fr(duree, 2)} an${duree >= 2 ? 's' : ''})`)
    if (new Set(prelevees.map((c) => c.regime).filter(Boolean)).size < 2) reserves.push('hautes et basses eaux non couvertes')
    const quantifiees = ss.filter((s) => s.nQ > 0)
    const sansRef = quantifiees.filter((s) => !s.reference)
    if (sansRef.length) reserves.push(`sans valeur de référence : ${liste(sansRef.map((s) => s.compose.nom))}`)
    const courtes = ss.filter((s) => s.nQ > 0 && s.statut === 'insuffisant')
    if (courtes.length && n >= 4) reserves.push(`trop peu de résultats pour juger la stabilité : ${liste(courtes.map(nom))}`)
    // Without a reference value, `variables` cannot see a strong variability.
    const instables = quantifiees.filter((s) => s.classe === 'sans-tendance' && !variables.includes(s))
    if (instables.length) reserves.push(`concentrations variables : ${liste(instables.map(nom))}`)
    const basses = ss.filter((s) => nappeBasse.includes(s))
    if (basses.length) reserves.push(`baisse récente avec une nappe basse, à revoir en hautes eaux : ${liste(basses.map(nom))}`)

    const ratios = quantifiees.flatMap((s) => (s.ratioMax !== null ? [s.ratioMax] : []))
    const ratioMax = ratios.length ? Math.max(...ratios) : null
    const recul = `sur ${n} campagne${n > 1 ? 's' : ''}`
    const constat = !quantifiees.length
      ? `jamais quantifié ${recul}`
      : `concentrations stables ou en baisse ${recul}${ratioMax !== null ? `, au plus ${Math.round(ratioMax * 100)} % de la valeur de référence` : ''}`
    return { blocages, reserves, n, ratioMax, constat }
  }
  const phrase = (t: string) => `${t.charAt(0).toUpperCase()}${t.slice(1)}.`
  const conclure = (l: ReturnType<typeof lire>, p: Pick<Piste, 'portee' | 'cle' | 'cible' | 'sauf'>): Piste => ({
    ...p,
    verdict: l.blocages.length ? 'conserver' : l.reserves.length ? 'a-confirmer' : 'retirer',
    texte: l.blocages.length ? phrase(l.blocages.join(' ; ')) : l.reserves.length ? phrase(`suppression possible, à confirmer — ${l.reserves.join(' ; ')}`) : phrase(l.constat),
    campagnes: l.n,
    ratioMax: l.ratioMax,
  })

  const pistes: Piste[] = []

  // ---- Families, over the whole network or a large part of it ----
  const quantifies = new Map(labo.filter((s) => s.nQ > 0).map((s) => [compact(s.compose.nom), s.compose]))
  for (const f of new Set(labo.map((s) => s.compose.famille))) {
    const ss = labo.filter((s) => s.compose.famille === f)
    const base = { portee: 'famille' as const, cle: f, cible: f || 'Sans famille' }
    // Degradation products of compounds present in another family.
    const filles = [...new Set(ss.map((s) => s.compose))].filter((c) => FILLES[compact(c.nom)]?.some((p) => quantifies.has(p) && quantifies.get(p)!.famille !== f))
    const parOuvrage = ouvrages.map((o) => ({ o, ss: ss.filter((s) => s.ouvrage === o) })).filter((x) => x.ss.length).map((x) => ({ ...x, l: lire(x.ss, false) }))
    const garde = parOuvrage.filter((x) => x.l.blocages.length)
    const jugees = parOuvrage.filter((x) => x.o.position !== 'amont')
    const libres = jugees.filter((x) => !x.l.blocages.length)
    if (garde.length && !filles.length && libres.length >= 2 && libres.length >= PART_FAMILLE * jugees.length) {
      const l = lire(libres.flatMap((x) => x.ss), false)
      const amont = parOuvrage.filter((x) => x.o.position === 'amont' && !garde.includes(x))
      const p = conclure(l, { ...base, sauf: [...garde, ...amont].map((x) => x.o.nom) })
      const raisons = [...garde.map((x) => `${x.o.nom} (${x.l.blocages.join(' ; ')})`), ...amont.map((x) => `${x.o.nom} (amont, pour comparaison)`)]
      p.texte = `Sur ${libres.length} ouvrages sur ${parOuvrage.length} (${libres.map((x) => x.o.nom).join(', ')}) : ${p.texte.charAt(0).toLowerCase()}${p.texte.slice(1)} À garder sur ${raisons.join(', ')}.`
      pistes.push(p)
      continue
    }
    const l = lire(ss, false)
    // Kept: which wells hold it back.
    if (garde.length) l.blocages = [`${garde.length} ouvrage${garde.length > 1 ? 's' : ''} sur ${parOuvrage.length} à suivre (${liste(garde.map((x) => x.o.nom), 6)}) — ${l.blocages.join(' ; ')}`]
    if (filles.length) l.blocages.push(`produits de dégradation de composés présents : ${liste(filles.map((c) => c.nom))}`)
    pistes.push(conclure(l, { ...base, sauf: [] }))
  }

  // ---- Wells ----
  const redondants = ouvragesRedondants(labo, ouvrages, r)
  const nAval = ouvrages.filter((o) => o.position === 'aval').length
  for (const o of ouvrages) {
    const ss = labo.filter((s) => s.ouvrage === o)
    if (!ss.length) continue
    const l = lire(ss, true)
    const structure: string[] = []
    if (o.position === 'amont') structure.push('ouvrage amont, référence de la qualité des eaux arrivant sur le site')
    else if (ouvrages.length - 1 < minimum) structure.push(`le réseau passerait sous le minimum de ${minimum} ouvrages`)
    else if (o.position === 'aval' && nAval <= 2) structure.push("il ne resterait pas deux ouvrages à l'aval")
    if (o.position === 'autre') l.reserves.push("position amont / aval à renseigner (étape 3)")
    const voisins = redondants.get(o.cle)
    const enHausse = ss.some((s) => s.classe === 'hausse' || s.classe === 'hausse-probable')
    const p = conclure({ ...l, blocages: [...structure, ...l.blocages] }, { portee: 'ouvrage', cle: o.cle, cible: o.nom, sauf: [] })
    if (voisins && !structure.length && !enHausse && p.verdict === 'conserver') {
      p.verdict = 'a-confirmer'
      p.texte = `Mêmes composés, mêmes niveaux et mêmes évolutions que ${voisins.join(', ')} : un seul des deux pourrait suffire, à démontrer par la cartographie du panache. ${p.texte}`
    }
    pistes.push(p)
  }
  const ordre: VerdictPiste[] = ['retirer', 'a-confirmer', 'conserver']
  return pistes.sort((a, b) => ordre.indexOf(a.verdict) - ordre.indexOf(b.verdict))
}

/** Wells carrying the same information: same compounds, medians within a factor 2, moving together (tau ≥ 0.6) for each of them. */
function ouvragesRedondants(labo: AnalyseSerie[], ouvrages: Ouvrage[], r: Reglages): Map<string, string[]> {
  const out = new Map<string, string[]>()
  const nonAmont = ouvrages.filter((o) => o.position !== 'amont')
  for (let i = 0; i < nonAmont.length; i++)
    for (let j = i + 1; j < nonAmont.length; j++) {
      const a = nonAmont[i]
      const b = nonAmont[j]
      const liens = labo
        .filter((s) => s.ouvrage === a && s.nQ >= 4)
        .flatMap((sa) => {
          const sb = labo.find((x) => x.ouvrage === b && x.compose === sa.compose && x.nQ >= 4)
          if (!sb || !sa.mediane || !sb.mediane) return []
          const ps = paires(sa, sb)
          if (ps.length < 6) return []
          const c = kendallTau(ps.map((p) => p.x), ps.map((p) => p.y))
          return [{ c, rapport: sa.mediane / sb.mediane }]
        })
      const nA = labo.filter((s) => s.ouvrage === a && s.nQ > 0).length
      const nB = labo.filter((s) => s.ouvrage === b && s.nQ > 0).length
      if (!liens.length || liens.length !== nA || nA !== nB) continue
      if (!liens.every((l) => l.c && l.c.tau >= 0.6 && l.c.p <= r.alpha && l.rapport >= 0.5 && l.rapport <= 2)) continue
      out.set(a.cle, [...(out.get(a.cle) ?? []), b.nom])
      out.set(b.cle, [...(out.get(b.cle) ?? []), a.nom])
    }
  return out
}

// ---- Guide 2022: upgradient → downgradient, low water, rebound ---------------------------------------

/**
 * Concentrations higher downgradient than upgradient over several
 * campaigns point to a continuous flux to the groundwater, hence a
 * possibly uncontrolled source (guide 2022, p. 18): campaigns where the
 * compound is quantified on site or downgradient and either not quantified
 * upgradient or at least twice the upgradient result.
 */
function fluxAmontAval(amontAval: AmontAvalCompose[], references: Map<string, Reference | null>): FluxContinu[] {
  const out: FluxContinu[] = []
  for (const x of amontAval) {
    if (x.compose.calcule || x.compose.terrain) continue
    const comparables = x.campagnes.filter((l) => l.amont && (l.aval || l.droit))
    if (comparables.length < 3) continue
    const plus = comparables.map((l) => {
      const v = [l.aval, l.droit].filter((p): p is PointMax => !!p && !p.inferieur).sort((a, b) => b.valeur - a.valeur)[0]
      return !!v && (l.amont!.inferieur ? v.valeur > l.amont!.valeur : v.valeur >= 2 * l.amont!.valeur)
    })
    const n = plus.filter(Boolean).length
    if (n < 3) continue
    const ref = references.get(x.compose.cle)
    const depasse = !!ref && x.campagnes.some((l) => [l.aval, l.droit].some((p) => p && !p.inferieur && p.valeur > ref.valeur))
    out.push({ compose: x.compose, campagnes: n, comparables: comparables.length, recent: plus.slice(-2).every(Boolean), depasse, metal: /m[ée]tal|m[ée]taux|[ée]l[ée]ments? traces?/i.test(x.compose.famille) })
  }
  return out
}

/**
 * A recent fall of the concentrations together with a low water table:
 * the fall may only reflect an exceptionally low water level (guide 2022,
 * p. 17). Series falling (or no longer quantified) whose well stood, at the
 * last two campaigns, among the lowest fifth of its levels.
 */
function baissesAvecNappeBasse(series: AnalyseSerie[], piezo: PiezoOuvrage[]): AnalyseSerie[] {
  const out: AnalyseSerie[] = []
  for (const p of piezo) {
    if (p.serie.length < 5) continue
    const tries = p.serie.map((x) => x.v).sort((a, b) => a - b)
    const bas = tries[Math.floor((tries.length - 1) * 0.2)]
    const derniers = p.serie.slice(-2)
    if (!derniers.every((x) => x.v <= bas)) continue
    for (const s of series) {
      if (s.ouvrage !== p.ouvrage || s.compose.terrain || s.compose.calcule) continue
      if (s.classe === 'baisse' || s.classe === 'baisse-probable' || s.disparition || s.repasseSous || (s.rupture && !s.rupture.hausse)) out.push(s)
    }
  }
  return out
}

/** After the end of the remediation: series rising since (Mann-Kendall p ≤ 2α), or whose last result doubles the lowest since. */
function rebondsApres(series: AnalyseSerie[], campagnes: Campagne[], r: Reglages): NonNullable<Analyse['rebonds']> {
  const fin = r.finTraitement!
  const apres = campagnes.filter((c) => c.date > fin).length
  const out: AnalyseSerie[] = []
  for (const s of series) {
    if (s.compose.terrain || s.compose.calcule) continue
    const post = s.retenus.filter((p) => p.date > fin)
    if (post.length < 3 || post.every((p) => p.inferieur)) continue
    const mk = mannKendall(post.map((p) => p.rang))
    const min = Math.min(...post.map((p) => p.valeur))
    const der = post[post.length - 1]
    if ((mk && mk.S > 0 && mk.pBilateral <= 2 * r.alpha) || (!der.inferieur && der.valeur >= 2 * min && der.valeur > post[0].valeur)) out.push(s)
  }
  return { series: out, campagnesApres: apres }
}

function faitsGuide(flux: FluxContinu[], basses: AnalyseSerie[], rebonds: Analyse['rebonds'], r: Reglages): Fait[] {
  const faits: Fait[] = []
  const recents = flux.filter((f) => f.recent)
  if (recents.length) {
    faits.push({
      niveau: recents.some((f) => f.depasse) ? 'alerte' : 'vigilance',
      titre: 'Concentrations plus fortes à l’aval qu’à l’amont, campagne après campagne',
      detail: `${recents.map((f) => `${f.compose.nom} (${f.campagnes} campagnes sur ${f.comparables})`).join(', ')} : pour des substances liées au site, une augmentation d'amont en aval sur plusieurs campagnes indique un flux continu de polluants vers la nappe et donc la présence potentielle d'une source non maîtrisée, qu'il conviendra de gérer (${GUIDE(18)}).${recents.some((f) => f.metal) ? ` Pour les métaux (${recents.filter((f) => f.metal).map((f) => f.compose.nom).join(', ')}), le fond géochimique local est à considérer avant de conclure.` : ''}`,
      poids: recents.some((f) => f.depasse) ? 84 : 62,
    })
  }
  if (basses.length) {
    faits.push({
      niveau: 'vigilance',
      titre: 'Baisse récente avec une nappe basse',
      detail: `${basses.map((s) => `${s.compose.nom} sur ${s.ouvrage.nom}`).join(', ')} : la baisse coïncide avec des niveaux parmi les plus bas de la chronique aux deux dernières campagnes. Elle peut tenir à une nappe exceptionnellement basse plutôt qu'à une amélioration durable — à confirmer en hautes eaux avant d'appuyer une demande d'allègement ou d'arrêt (${GUIDE(17)}).`,
      poids: 57,
    })
  }
  if (rebonds?.series.length) {
    faits.push({
      niveau: 'alerte',
      titre: `Effet rebond après l'arrêt du traitement (${r.finTraitement})`,
      detail: `${rebonds.series.map((s) => `${s.compose.nom} sur ${s.ouvrage.nom}`).join(', ')} : concentrations en remontée sur les ${rebonds.campagnesApres} campagnes suivant l'arrêt (${GUIDE('12 et 18')}).`,
      poids: 86,
    })
  }
  return faits
}

// ---- Guide 2022: reading grid ----------------------------------------------------------------------------

/**
 * The points of the guide's reading grid (§ 2.4 to 2.6, logigramme p. 9)
 * that the data loaded can answer, checked one by one; the others are
 * listed « à vérifier » with what to look at.
 */
function grilleGuide(a: Analyse): PointGrille[] {
  const g: PointGrille[] = []
  const nC = a.campagnes.length
  const ouvrages = a.ouvrages
  const amont = ouvrages.filter((o) => o.position === 'amont')
  const aval = ouvrages.filter((o) => o.position === 'aval')
  const minimum = reseauMinimal(a.ecoulement)
  const labo = a.series.filter((s) => s.n > 0 && !s.compose.terrain && !s.compose.calcule)
  const noms = (ss: AnalyseSerie[]) => [...new Set(ss.map((s) => `${s.compose.nom} (${s.ouvrage.nom})`))].slice(0, 8).join(', ')

  // Step 2.
  g.push({
    etape: 2,
    code: '2.a',
    intitule: 'Réseau minimal après évolution',
    statut: ouvrages.length >= minimum && amont.length >= 1 && aval.length >= 2 ? 'ok' : ouvrages.length >= minimum ? 'partiel' : 'non',
    constat: `${ouvrages.length} ouvrages analysés, dont ${amont.length} amont et ${aval.length} aval ; minimum ${minimum}${minimum === 5 ? " (sens d'écoulement variable)" : ' (1 amont, 2 aval)'}. ${ouvrages.length > minimum ? `Jusqu'à ${ouvrages.length - minimum} ouvrage(s) abandonnable(s) au regard de ce seul critère, jamais l'amont.` : "Aucun abandon d'ouvrage envisageable."}`,
    page: 12,
  })
  const audessus = labo.filter((s) => (s.ratioDernier ?? 0) > 1)
  g.push({
    etape: 2,
    code: '2.b',
    intitule: "Abandon de substances : aucune au-dessus d'un critère de gestion",
    statut: audessus.length ? 'partiel' : 'ok',
    constat: audessus.length
      ? `Abandon impossible pour : ${[...new Set(audessus.map((s) => s.compose.nom))].join(', ')} (au-dessus de la valeur de référence à la dernière campagne).`
      : 'Aucune substance au-dessus de sa valeur de référence à la dernière campagne.',
    page: 9,
  })
  // Step 3.
  const eCamp = a.ecoulement?.campagnes.length ?? 0
  const sansCote = a.piezo.filter((p) => !p.enCharge)
  g.push({
    etape: 3,
    code: 'A',
    intitule: "Sens d'écoulement déterminé à chaque campagne",
    statut: eCamp && eCamp >= nC ? 'ok' : eCamp ? 'partiel' : 'non',
    constat: a.ecoulement
      ? `Calculé pour ${eCamp} campagne(s) sur ${nC} : vers le ${direction(a.ecoulement.azimutMoyen)}, écart entre campagnes ${Math.round(a.ecoulement.dispersion)}°.`
      : !a.piezo.length
        ? 'Aucun niveau d’eau chargé.'
        : sansCote.length
          ? 'Niveaux connus en profondeur sous repère seulement : sens d’écoulement non calculable sans cotes NGF.'
          : 'Coordonnées des ouvrages manquantes (au moins trois, non alignés).',
    page: 14,
  })
  g.push({
    etape: 3,
    code: 'B',
    intitule: 'Rôle de chaque ouvrage explicité (amont, aval…)',
    statut: ouvrages.every((o) => o.position !== 'autre') && amont.length ? 'ok' : amont.length ? 'partiel' : 'non',
    constat: `${ouvrages.filter((o) => o.position === 'autre').length} ouvrage(s) sans position ; ${amont.length ? `amont : ${amont.map((o) => o.nom).join(', ')}` : "aucun ouvrage amont identifié"}.${a.ecoulement?.incoherences.length ? ` Positions à vérifier au regard de l'écoulement : ${a.ecoulement.incoherences.map((x) => x.ouvrage.nom).join(', ')}.` : ''}`,
    page: 14,
  })
  g.push({
    etape: 3,
    code: 'C',
    intitule: 'Ouvrages : nivellement en m NGF, coupes et crépines',
    statut: a.piezo.length && !sansCote.length ? 'partiel' : 'non',
    constat: `${a.piezo.length && !sansCote.length ? 'Cotes NGF disponibles pour tous les ouvrages suivis en piézométrie.' : sansCote.length ? `Repère sans cote NGF : ${sansCote.map((p) => p.ouvrage.nom).join(', ')}.` : 'Aucune cote NGF.'} Coupes techniques et position des crépines (captage des plus hautes eaux, produits plongeants) à vérifier dans le dossier.`,
    page: 14,
  })
  const parents = a.composesQuantifies.some((c) => /^(tetrachloroethylene|trichloroethylene)$/.test(compact(c.nom)))
  if (parents) {
    const analyses = new Set(a.base.composes.map((c) => compact(c.nom)))
    const ok = ['cis12dichloroethylene', '12cisdichloroethylene', '12dichloroethylene'].some((v) => analyses.has(v)) && ['chloruredevinyle', 'chloroethylene'].some((v) => analyses.has(v))
    g.push({
      etape: 3,
      code: 'D.1',
      intitule: 'Produits de dégradation recherchés (solvants chlorés)',
      statut: ok ? 'ok' : 'non',
      constat: ok ? 'PCE / TCE quantifiés, DCE et chlorure de vinyle analysés.' : 'PCE / TCE quantifiés sans recherche complète du DCE et du chlorure de vinyle.',
      page: 15,
    })
  }
  const terrain = new Set(a.base.composes.filter((c) => c.terrain).map((c) => c.terrain))
  const nTerrain = (['ph', 'od', 'orp'] as const).filter((t) => terrain.has(t)).length
  g.push({
    etape: 3,
    code: 'D.2',
    intitule: 'Paramètres physico-chimiques (pH, O2, redox) suivis',
    statut: nTerrain === 3 ? 'ok' : nTerrain ? 'partiel' : 'non',
    constat: nTerrain ? `${nTerrain} sur 3 suivis (fiches de prélèvement).` : 'Aucun paramètre de terrain chargé.',
    page: 15,
  })
  g.push({
    etape: 3,
    code: 'E',
    intitule: "Plan d'échantillonnage identique sur toute la période",
    statut: 'a-verifier',
    constat: "Matériel, position de la pompe, conditions de purge et de prélèvement à comparer d'une campagne à l'autre (fiches de prélèvement) ; en cas de changement de protocole, les deux mis en œuvre en parallèle.",
    page: 15,
  })
  // The LQ that matters is the current one: the last result of the series, below an LQ above the reference.
  const lq = labo.filter((s) => s.reference && s.derniere?.inferieur && s.derniere.valeur > s.reference.valeur)
  g.push({
    etape: 3,
    code: 'F.1',
    intitule: 'Limites de quantification inférieures aux valeurs de référence',
    statut: lq.length ? 'non' : 'ok',
    constat: lq.length ? `LQ actuelle au-dessus de la référence : ${[...new Set(lq.map((s) => s.compose.nom))].join(', ')}.` : 'LQ actuelles sous les valeurs de référence pour tous les composés comparés. Incertitude analytique à reporter.',
    page: 15,
  })
  const campagnesNGF = a.campagnes.filter((c) => a.ouvrages.every((o) => a.base.niveaux.some((n) => n.ouvrage === o.cle && n.campagne === c.id && n.charge !== null))).length
  g.push({
    etape: 3,
    code: 'F.2',
    intitule: 'Piézométrie en m NGF à chaque campagne (chronique et carte)',
    statut: campagnesNGF === nC && nC ? 'ok' : campagnesNGF || a.piezo.length ? 'partiel' : 'non',
    constat: `${campagnesNGF} campagne(s) sur ${nC} avec une cote NGF sur tous les ouvrages.${sansCote.length ? ' Profondeurs sous repère seulement pour une partie des ouvrages.' : ''} Cartes piézométriques à joindre.`,
    page: 16,
  })
  g.push({ etape: 3, code: 'G', intitule: 'Schéma conceptuel à jour', statut: 'a-verifier', constat: 'Contexte hydrogéologique, sources, ouvrages et crépines, enjeux (dont dégazage vers l’air intérieur pour les composés volatils) : dans le dossier.', page: 16 })
  const duree = nC ? a.campagnes[nC - 1].t - a.campagnes[0].t : 0
  const regimes = new Set(a.campagnes.map((c) => c.regime).filter(Boolean)).size
  g.push({
    etape: 3,
    code: 'H',
    intitule: 'Représentativité de la période de surveillance',
    statut: duree >= 3.5 && regimes >= 2 && nC >= 8 ? 'ok' : nC >= 4 ? 'partiel' : 'non',
    constat: `${nC} campagnes sur ${fr(duree, 2)} an(s), ${regimes >= 2 ? 'hautes et basses eaux' : 'un seul régime hydrologique'}.${a.baissesNappeBasse.length ? ' Baisse récente concomitante d’une nappe basse sur certains ouvrages.' : ''} Temps de transfert et cinétique des phénomènes à discuter.`,
    page: 16,
  })
  // Step 4.
  g.push({
    etape: 4,
    code: '4.1',
    intitule: 'Écarts amont / aval analysés',
    statut: !amont.length || !(aval.length || ouvrages.some((o) => o.position === 'droit')) ? 'non' : a.fluxContinu.some((f) => f.recent) ? 'partiel' : 'ok',
    constat: !amont.length
      ? 'Pas d’ouvrage amont : pas de comparaison à l’environnement local témoin.'
      : a.fluxContinu.some((f) => f.recent)
        ? `Plus fort à l'aval qu'à l'amont sur plusieurs campagnes : ${a.fluxContinu.filter((f) => f.recent).map((f) => f.compose.nom).join(', ')} — flux continu, source potentiellement non maîtrisée.`
        : 'Pas de concentrations plus fortes à l’aval qu’à l’amont campagne après campagne.',
    page: 17,
  })
  if (a.degradation.length)
    g.push({
      etape: 4,
      code: '4.2',
      intitule: 'Ratios entre molécules mères et filles',
      statut: 'ok',
      constat: `Parts molaires et chlore moyen suivis sur ${a.degradation.length} ouvrage(s)${a.degradation.some((d) => d.stade === 'stagnation-dce' || d.stade === 'accumulation-cv') ? ' ; blocage ou accumulation détecté' : ''}.`,
      page: 18,
    })
  g.push({
    etape: 4,
    code: '4.3',
    intitule: 'Données physico-chimiques prises en compte',
    statut: nTerrain ? 'ok' : 'non',
    constat: nTerrain ? 'Tendances des paramètres de terrain calculées comme pour les composés (tableau des tendances).' : 'Aucun paramètre de terrain.',
    page: 18,
  })
  const liens = a.influences.series.filter((x) => x.niveau)
  g.push({
    etape: 4,
    code: '4.4',
    intitule: 'Concentrations mises en relation avec les niveaux de la nappe',
    statut: liens.length ? 'ok' : a.piezo.length ? 'partiel' : 'non',
    constat: liens.length
      ? `Lien concentration – niveau testé sur ${liens.length} série(s), tendance retirée (tau de Kendall) ; influence nette du niveau ou de la saison sur ${a.influences.series.filter((x) => x.verdict === 'nette').length}.`
      : a.piezo.length
        ? 'Niveaux chargés mais trop peu de campagnes appariées (6 au moins) pour tester le lien.'
        : 'Aucun niveau d’eau.',
    page: 18,
  })
  g.push({ etape: 4, code: '4.5', intitule: 'Événements anthropiques et climatiques', statut: 'a-verifier', constat: 'Travaux, incidents, pompages voisins, épisodes de pluie ou d’étiage à rapprocher des ruptures et des valeurs atypiques signalées.', page: 18 })
  const hausses = labo.filter((s) => s.classe === 'hausse' || s.classe === 'hausse-probable')
  g.push({
    etape: 4,
    code: '4.6',
    intitule: 'Pérennité : pas de tendance à la hausse',
    statut: hausses.length ? 'non' : 'ok',
    constat: hausses.length ? `Hausse sur : ${noms(hausses)}.` : 'Aucune série en hausse sur la période.',
    page: 18,
  })
  g.push({
    etape: 4,
    code: '4.7',
    intitule: 'Pérennité : baisse non liée à une nappe exceptionnellement basse',
    statut: !a.piezo.length ? 'a-verifier' : a.baissesNappeBasse.length ? 'partiel' : 'ok',
    constat: !a.piezo.length ? 'Sans niveaux d’eau, à vérifier sur les données hydrologiques.' : a.baissesNappeBasse.length ? `À confirmer en hautes eaux : ${noms(a.baissesNappeBasse)}.` : 'Aucune baisse récente concomitante d’une nappe parmi les plus basses de la chronique.',
    page: 17,
  })
  g.push({
    etape: 4,
    code: '4.8',
    intitule: 'Pérennité : effets rebonds pris en compte',
    statut: !a.rebonds ? 'a-verifier' : a.rebonds.series.length ? 'non' : a.rebonds.campagnesApres >= 3 ? 'ok' : 'partiel',
    constat: !a.rebonds
      ? "Si un traitement a eu lieu, saisissez la date de son arrêt (réglages) pour rechercher un rebond."
      : a.rebonds.series.length
        ? `Remontée après l'arrêt du traitement : ${noms(a.rebonds.series)}.`
        : `${a.rebonds.campagnesApres} campagne(s) depuis l'arrêt du traitement, sans remontée détectée${a.rebonds.campagnesApres < 3 ? ' — trop peu pour conclure' : ''}.`,
    page: 17,
  })
  g.push({
    etape: 4,
    code: '4.9',
    intitule: 'Évaluation quantitative temporelle (optionnelle)',
    statut: labo.some((s) => s.statut === 'teste') ? 'ok' : 'non',
    constat: `Mann-Kendall et pente de Sen sur ${labo.filter((s) => s.statut === 'teste').length} série(s), comme l'outil HYPE du BRGM cité dans le guide.`,
    page: 37,
  })
  return g
}

// ---- Dechlorination over time -----------------------------------------------------------------------

/** End of the reductive dechlorination: no chlorine left. */
const FIN_CHAINE = [
  { code: 'Éthène', libelle: 'Éthène (éthylène)', variantes: ['ethylene', 'ethene'], masseMolaire: 28.05, chlores: 0, couleur: '#7f8c8d' },
  { code: 'Éthane', libelle: 'Éthane', variantes: ['ethane'], masseMolaire: 30.07, chlores: 0, couleur: '#b7bec4' },
]

/**
 * Chloroethenes in moles, campaign by campaign. The mean number of chlorine
 * atoms per molecule — Σ(moles × Cl) / Σ moles, PCE 4, TCE 3, DCE 2, vinyl
 * chloride 1, ethene and ethane 0 — falls as reductive dechlorination
 * proceeds. Read with the total in moles: a falling chlorine number with a
 * steady total is a transformation, a falling total with a steady
 * composition is rather dilution, dispersion or source depletion.
 */
function degradations(base: Base, ouvrages: Ouvrage[], campagnes: Campagne[], r: Reglages): Degradation[] {
  const especes = [...CHAINES[0].especes, ...FIN_CHAINE]
  const composesEspece = especes.map((e) => base.composes.find((c) => !c.calcule && e.variantes.includes(compact(c.nom))) ?? null)
  if (composesEspece.slice(0, CHAINES[0].especes.length).filter(Boolean).length < 2) return []
  const iDCE = especes.map((e, i) => (/DCE/.test(e.code) ? i : -1)).filter((i) => i >= 0)
  const iCV = especes.findIndex((e) => e.code === 'CV')
  const iFin = especes.map((e, i) => (e.chlores === 0 ? i : -1)).filter((i) => i >= 0)
  const out: Degradation[] = []
  for (const o of ouvrages) {
    const lignes: Degradation['campagnes'] = []
    for (const c of campagnes) {
      const moles = especes.map((e, i) => {
        const comp = composesEspece[i]
        if (!comp) return 0
        const x = base.resultats.find((y) => y.ouvrage === o.cle && y.compose === comp.cle && y.campagne === c.id && !y.exclu)
        if (!x || x.inferieur) return 0
        const ug = /mg/i.test(comp.unite) ? x.valeur * 1000 : /ng/i.test(comp.unite) ? x.valeur / 1000 : x.valeur
        return ug / e.masseMolaire
      })
      const total = moles.reduce((a, b) => a + b, 0)
      const analysee = composesEspece.some((comp) => comp && base.resultats.some((y) => y.ouvrage === o.cle && y.compose === comp.cle && y.campagne === c.id))
      if (!analysee) continue
      lignes.push({ campagne: c, moles, total, chlores: total > 0 ? moles.reduce((s2, m, i) => s2 + m * especes[i].chlores, 0) / total : null })
    }
    const quantifiees = lignes.filter((l) => l.total > 0)
    if (quantifiees.length < 3) continue
    const presentes = especes.map((_, i) => quantifiees.some((l) => l.moles[i] > 0))
    if (presentes.filter(Boolean).length < 2) continue
    const tendanceChlores = quantifiees.length >= 4 ? mannKendall(quantifiees.map((l) => l.chlores!)) : null
    const tendanceTotal = quantifiees.length >= 4 ? mannKendall(quantifiees.map((l) => l.total)) : null
    const finAnalysee = iFin.some((i) => composesEspece[i] !== null)
    // Composition of the last three campaigns.
    const fin = quantifiees.slice(-3)
    const part = (is: number[]) => fin.reduce((a, l) => a + is.reduce((b, i) => b + l.moles[i], 0) / l.total, 0) / fin.length
    const pDCE = part(iDCE)
    const pCV = iCV >= 0 ? part([iCV]) : 0
    const pFin = part(iFin)
    const signif = (mk: MannKendall | null, sens: number) => !!mk && mk.pBilateral <= r.alpha && Math.sign(mk.S) === sens
    let stade: Degradation['stade'] = null
    if (pFin >= 0.1) stade = 'complete'
    else if (pCV >= 0.3) stade = 'accumulation-cv'
    else if (pDCE >= 0.6 && pCV < 0.1 && !signif(tendanceChlores, -1)) stade = 'stagnation-dce'
    const clFin = fin.reduce((a, l) => a + l.chlores!, 0) / fin.length
    const lecture: string[] = []
    lecture.push(
      `Nombre moyen d'atomes de chlore aux dernières campagnes : ${fr(clFin, 2)} (4 = PCE seul, 3 = TCE, 2 = DCE, 1 = chlorure de vinyle, 0 = éthène / éthane)${tendanceChlores ? ` ; ${signif(tendanceChlores, -1) ? 'en baisse significative' : signif(tendanceChlores, 1) ? 'en hausse significative' : 'sans tendance significative'} (${pTexte(tendanceChlores.pBilateral)})` : ''}.`,
    )
    if (tendanceTotal) {
      const cl = signif(tendanceChlores, -1)
      const tb = signif(tendanceTotal, -1)
      const th = signif(tendanceTotal, 1)
      lecture.push(
        cl && !tb && !th
          ? `Total des chloroéthènes (en moles) sans tendance (${pTexte(tendanceTotal.pBilateral)}) : la composition se décale vers les produits de dégradation sans perte de matière dissoute — une transformation (déchloration) plutôt qu'une dilution.`
          : cl && tb
            ? `Total des chloroéthènes en baisse (${pTexte(tendanceTotal.pBilateral)}) en même temps que le chlore moyen : déchloration et diminution de la masse dissoute.`
            : !cl && tb
              ? `Total des chloroéthènes en baisse (${pTexte(tendanceTotal.pBilateral)}) sans changement de composition : dilution, dispersion, épuisement ou traitement de la source plutôt que déchloration réductrice.`
              : th
                ? `Total des chloroéthènes en hausse (${pTexte(tendanceTotal.pBilateral)}) : apport depuis la source ou arrivée du panache.`
                : `Total des chloroéthènes sans tendance nette (${pTexte(tendanceTotal.pBilateral)}).`,
      )
    }
    if (stade === 'stagnation-dce')
      lecture.push(
        `Le DCE représente ${Math.round(pDCE * 100)} % des moles aux dernières campagnes et le chlorure de vinyle reste minoritaire : la déchloration peut être bloquée au stade DCE (milieu insuffisamment réducteur ou populations déchlorantes absentes, Dehalococcoides notamment).`,
      )
    if (stade === 'accumulation-cv')
      lecture.push(
        `Le chlorure de vinyle représente ${Math.round(pCV * 100)} % des moles aux dernières campagnes${finAnalysee ? '' : " et l'éthène / l'éthane ne sont pas analysés"} : la dernière étape (CV → éthène) est à vérifier — c'est le composé le plus toxique de la chaîne.`,
      )
    if (stade === 'complete') lecture.push(`L'éthène / l'éthane représentent ${Math.round(pFin * 100)} % des moles : la déchloration va jusqu'à son terme sur cet ouvrage.`)
    if (!finAnalysee) lecture.push("Éthène et éthane non analysés : la fin de la chaîne n'est pas visible et le chlore moyen ne peut pas descendre sous 1.")
    // Overview: the two ends of the record, never sharing a campaign.
    const k = Math.min(3, Math.floor(quantifiees.length / 2))
    const melange = (ls: typeof quantifiees): MelangeMoyen => ({
      parts: especes.map((_, i) => ls.reduce((a, l) => a + l.moles[i] / l.total, 0) / ls.length),
      total: ls.reduce((a, l) => a + l.total, 0) / ls.length,
      chlores: ls.reduce((a, l) => a + l.chlores!, 0) / ls.length,
    })
    const enCours = signif(tendanceChlores, -1)
    const bilan: Degradation['bilan'] =
      stade === 'complete'
        ? { niveau: 'ok', texte: "Déchloration jusqu'à l'éthène" }
        : stade === 'accumulation-cv'
          ? { niveau: 'alerte', texte: enCours ? 'Déchloration en cours, le CV s’accumule' : 'Accumulation de CV' }
          : stade === 'stagnation-dce'
            ? { niveau: 'vigilance', texte: 'Blocage possible au stade DCE' }
            : enCours
              ? { niveau: 'ok', texte: 'Déchloration en cours' }
              : signif(tendanceChlores, 1)
                ? { niveau: 'vigilance', texte: 'Mélange de plus en plus chloré : apport de composés parents' }
                : signif(tendanceTotal, -1)
                  ? { niveau: 'neutre', texte: 'Baisse sans déchloration nette (dilution, source)' }
                  : signif(tendanceTotal, 1)
                    ? { niveau: 'vigilance', texte: 'Total en hausse, composition inchangée' }
                    : { niveau: 'neutre', texte: 'Pas d’évolution nette' }
    out.push({
      debut: melange(quantifiees.slice(0, k)),
      fin: melange(quantifiees.slice(-k)),
      bilan,
      ouvrage: o,
      especes: especes.map((e) => ({ code: e.code, libelle: e.libelle, couleur: e.couleur, chlores: e.chlores })),
      campagnes: lignes,
      tendanceChlores,
      tendanceTotal,
      finAnalysee,
      stade,
      lecture,
    })
  }
  return out
}

// ---- Water levels ----------------------------------------------------------------------------------------

function piezometrie(base: Base, ouvrages: Ouvrage[], r: Reglages): PiezoOuvrage[] {
  const out: PiezoOuvrage[] = []
  const dans = (date: string) => (!r.debut || date >= r.debut) && (!r.fin || date <= r.fin)
  for (const o of ouvrages) {
    const ns: Niveau[] = base.niveaux.filter((n) => n.ouvrage === o.cle && dans(n.date))
    if (!ns.length) continue
    // Heads when they are the most complete record, else depths — never the two mixed in one series.
    const enCharge = ns.filter((n) => n.charge !== null).length >= ns.filter((n) => n.profondeur !== null).length
    const serie = ns
      .map((n) => ({ t: n.t, date: n.date, v: enCharge ? (n.charge ?? NaN) : n.profondeur !== null ? -n.profondeur : NaN, campagne: n.campagne }))
      .filter((x) => Number.isFinite(x.v))
    if (!serie.length) continue
    const vs = serie.map((x) => x.v)
    const mk = serie.length >= 4 ? mannKendall(vs) : null
    out.push({
      ouvrage: o,
      serie,
      enCharge,
      amplitude: vs.length > 1 ? Math.max(...vs) - Math.min(...vs) : null,
      mk,
      sen: mk ? sen(serie.map((x) => x.t), vs, mk.varS) : null,
    })
  }
  return out
}

// ---- Groundwater flow ----------------------------------------------------------------------------------

/**
 * Flow direction and hydraulic gradient of each campaign: the plane
 * h = a·x + b·y + c fitted by least squares through the heads of the wells
 * whose coordinates are known (3 wells at least, not aligned). The water
 * flows down the slope, towards −(a, b). Coordinates in metres (Lambert 93
 * or any projected system).
 */
function ecoulements(base: Base, ouvrages: Ouvrage[], campagnes: Campagne[]): Ecoulement | null {
  const places = ouvrages.filter((o) => o.x !== null && o.y !== null)
  if (places.length < 3) return null
  const xm = places.reduce((a, o) => a + o.x!, 0) / places.length
  const ym = places.reduce((a, o) => a + o.y!, 0) / places.length
  const parCampagne: EcoulementCampagne[] = []
  for (const c of campagnes) {
    const pts = places.flatMap((o) => {
      const n = base.niveaux.find((x) => x.ouvrage === o.cle && x.campagne === c.id && x.charge !== null)
      return n ? [{ x: o.x! - xm, y: o.y! - ym, h: n.charge! }] : []
    })
    if (pts.length < 3) continue
    // Normal equations for [a, b, c].
    let sxx = 0, sxy = 0, syy = 0, sx = 0, sy = 0, sh = 0, sxh = 0, syh = 0
    for (const p of pts) {
      sxx += p.x * p.x; sxy += p.x * p.y; syy += p.y * p.y; sx += p.x; sy += p.y; sh += p.h; sxh += p.x * p.h; syh += p.y * p.h
    }
    const n = pts.length
    const M = [[sxx, sxy, sx], [sxy, syy, sy], [sx, sy, n]]
    const v = [sxh, syh, sh]
    const det = (m: number[][]) => m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0])
    const D = det(M)
    const echelle = (sxx + syy) ** 1.5 * n || 1
    if (Math.abs(D) < 1e-9 * echelle) continue // wells aligned
    const col = (k: number) => M.map((ligne, i) => ligne.map((x, j) => (j === k ? v[i] : x)))
    const a = det(col(0)) / D
    const b = det(col(1)) / D
    const c0 = det(col(2)) / D
    const hm = sh / n
    const ssTot = pts.reduce((s2, p) => s2 + (p.h - hm) ** 2, 0)
    const ssRes = pts.reduce((s2, p) => s2 + (p.h - (a * p.x + b * p.y + c0)) ** 2, 0)
    const gradient = Math.hypot(a, b)
    if (gradient === 0) continue
    const azimut = ((Math.atan2(-a, -b) * 180) / Math.PI + 360) % 360
    parCampagne.push({ campagne: c, n, gradient, azimut, r2: ssTot > 0 ? 1 - ssRes / ssTot : 1 })
  }
  if (!parCampagne.length) return null
  const rad = parCampagne.map((e) => (e.azimut * Math.PI) / 180)
  const S = rad.reduce((s2, x) => s2 + Math.sin(x), 0) / rad.length
  const C = rad.reduce((s2, x) => s2 + Math.cos(x), 0) / rad.length
  const azimutMoyen = ((Math.atan2(S, C) * 180) / Math.PI + 360) % 360
  const R = Math.min(1, Math.hypot(S, C))
  const dispersion = R > 0 ? (Math.sqrt(-2 * Math.log(R)) * 180) / Math.PI : 180
  const ux = Math.sin((azimutMoyen * Math.PI) / 180)
  const uy = Math.cos((azimutMoyen * Math.PI) / 180)
  const abscisses = places.map((o) => ({ ouvrage: o, abscisse: (o.x! - xm) * ux + (o.y! - ym) * uy }))
  const amin = Math.min(...abscisses.map((x) => x.abscisse))
  const amax = Math.max(...abscisses.map((x) => x.abscisse))
  const tiers = (amax - amin) / 3
  const ordre = abscisses
    .sort((p, q) => p.abscisse - q.abscisse)
    .map((x) => ({ ...x, attendue: (x.abscisse <= amin + tiers ? 'amont' : x.abscisse >= amax - tiers ? 'aval' : 'droit') as 'amont' | 'droit' | 'aval' }))
  const incoherences =
    parCampagne.length >= 2 && dispersion <= 60
      ? ordre
          .filter((x) => (x.ouvrage.position === 'amont' && x.attendue === 'aval') || (x.ouvrage.position === 'aval' && x.attendue === 'amont'))
          .map((x) => ({ ouvrage: x.ouvrage, declaree: x.ouvrage.position, attendue: x.attendue }))
      : []
  const gs = parCampagne.map((e) => e.gradient).sort((p, q) => p - q)
  return { campagnes: parCampagne, azimutMoyen, dispersion, gradientMedian: gs[Math.floor(gs.length / 2)], ordre, incoherences }
}

const ROSE = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSO', 'SO', 'OSO', 'O', 'ONO', 'NO', 'NNO']
/** "SE (135°)" */
export const direction = (azimut: number) => `${ROSE[Math.round(azimut / 22.5) % 16]} (${Math.round(azimut)}°)`

// ---- Upgradient / downgradient -------------------------------------------------------------------------

function comparaisonAmontAval(base: Base, ouvrages: Ouvrage[], campagnes: Campagne[], composes: Compose[]): AmontAvalCompose[] {
  const groupes = { amont: ouvrages.filter((o) => o.position === 'amont'), droit: ouvrages.filter((o) => o.position === 'droit'), aval: ouvrages.filter((o) => o.position === 'aval') }
  if (!groupes.amont.length && !groupes.aval.length) return []
  const out: AmontAvalCompose[] = []
  for (const c of composes) {
    if (c.terrain) continue
    const lignes = campagnes.map((k) => {
      const max = (os: Ouvrage[]): PointMax | null => {
        const rs = base.resultats.filter((x) => x.compose === c.cle && x.campagne === k.id && !x.exclu && os.some((o) => o.cle === x.ouvrage))
        if (!rs.length) return null
        const q = rs.filter((x) => !x.inferieur)
        const m = q.length ? q.reduce((a, b) => (b.valeur > a.valeur ? b : a)) : rs.reduce((a, b) => (b.valeur < a.valeur ? b : a))
        return { valeur: m.valeur, inferieur: m.inferieur, ouvrage: ouvrages.find((o) => o.cle === m.ouvrage)?.nom ?? m.ouvrage }
      }
      return { campagne: k, amont: max(groupes.amont), droit: max(groupes.droit), aval: max(groupes.aval) }
    })
    const avecAmont = lignes.filter((l) => l.amont)
    out.push({ compose: c, campagnes: lignes, frequenceAmont: avecAmont.length ? avecAmont.filter((l) => !l.amont!.inferieur).length / avecAmont.length : 0 })
  }
  return out
}

