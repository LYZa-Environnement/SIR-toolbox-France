/**
 * Influence of high and low water on the concentrations, series by series
 * (one compound in one well). Two readings of the same question:
 *  - the campaigns in high water against those in low water (Mann-Whitney);
 *  - the concentration against the level measured the same day (Kendall).
 *
 * Both on the logarithm of the concentrations, their trend removed first
 * (Theil-Sen line) when they have one: a plume that decreases while the
 * water table falls would otherwise look linked to it.
 */

import type { AnalyseSerie, PiezoOuvrage, Reglages } from './analyse.ts'
import type { Campagne, Ouvrage } from './modele.ts'
import { kendallTau, mannWhitney, mediane, sen, type Correlation } from './stats.ts'

/** Below this factor between high and low water, a difference is within the usual scatter of sampling and analysis (own threshold). */
export const FACTEUR_NOTABLE = 1.2
/** Results per regime, and campaigns with a level, from which each reading is tested. */
export const MIN_PAR_REGIME = 3
export const MIN_AVEC_NIVEAU = 6
/** Share of quantified results below which the comparison would mostly be one of detection limits. */
const PART_QUANTIFIEE = 0.5

export type Sens = 'haut' | 'bas'
export type VerdictInfluence = 'nette' | 'probable' | 'contradictoire' | 'aucune' | 'insuffisant'

export interface PointInfluence {
  date: string
  regime: Sens | null
  /** Level of the water table (m NGF, or minus the depth). */
  niveau: number | null
  /** Concentration brought to the middle of the period, its trend removed. */
  valeur: number
  inferieur: boolean
  brut: string
}

export interface Influence {
  serie: AnalyseSerie
  points: PointInfluence[]
  tendanceRetiree: boolean
  enCharge: boolean
  /** High over low water: factor between the typical concentrations, and its test. */
  regime: { nHaut: number; nBas: number; medianeHaut: number; medianeBas: number; facteur: number; p: number } | null
  /** Link with the level; `facteur`: concentration at the highest level over that at the lowest. */
  niveau: { c: Correlation; facteur: number } | null
  verdict: VerdictInfluence
  /** When the concentrations are the highest. */
  sens: Sens | null
  /** The readings behind the verdict. */
  appui: ('regime' | 'niveau')[]
  /** Why nothing could be tested. */
  motif: string | null
  /** The trend of the series once each regime is compared with itself only (seasonal Kendall). */
  tendance: 'confirmee' | 'a-confirmer' | null
  /** Latest result under the reference value, but which could exceed it in the other regime: the value expected there. */
  attendu: number | null
}

export interface InfluencesNappe {
  series: Influence[]
  /** Wells whose "high water" campaigns are not those of the highest levels. */
  regimesDouteux: { ouvrage: Ouvrage; haut: number; bas: number }[]
  /** Wells sampled in one regime only. */
  unSeulRegime: { ouvrage: Ouvrage; regime: Sens }[]
}

const SENS = { HE: 'haut', BE: 'bas' } as const

function influence(s: AnalyseSerie, piezo: PiezoOuvrage | undefined, r: Reglages): Influence {
  const vide: Influence = { serie: s, points: [], tendanceRetiree: false, enCharge: piezo?.enCharge ?? false, regime: null, niveau: null, verdict: 'insuffisant', sens: null, appui: [], motif: null, tendance: null, attendu: null }
  if (s.nQ / s.n < PART_QUANTIFIEE) return { ...vide, motif: 'plus de la moitié des résultats < LQ' }
  if (s.retenus.some((p) => !(p.rang > 0))) return { ...vide, motif: 'résultats nuls' }

  const t = s.retenus.map((p) => p.t)
  let y = s.retenus.map((p) => Math.log10(p.rang))
  const tendanceRetiree = ['hausse', 'hausse-probable', 'baisse', 'baisse-probable'].includes(s.classe)
  if (tendanceRetiree) {
    const pente = sen(t, y)?.pente ?? 0
    const milieu = mediane(t)
    y = y.map((v, i) => v - pente * (t[i] - milieu))
  }
  const points = s.retenus.map((p, i) => ({
    date: p.date,
    regime: p.regime && SENS[p.regime],
    niveau: piezo?.serie.find((x) => x.campagne === p.resultat.campagne)?.v ?? null,
    valeur: 10 ** y[i],
    inferieur: p.inferieur,
    brut: p.resultat.brut,
  }))

  const cote = (g: Sens) => y.filter((_, i) => points[i].regime === g)
  const [haut, bas] = [cote('haut'), cote('bas')]
  let regime: Influence['regime'] = null
  if (haut.length >= MIN_PAR_REGIME && bas.length >= MIN_PAR_REGIME) {
    const mw = mannWhitney(haut, bas)
    regime = { nHaut: haut.length, nBas: bas.length, medianeHaut: 10 ** mediane(haut), medianeBas: 10 ** mediane(bas), facteur: 10 ** mw.ecart, p: mw.p }
  }

  let niveau: Influence['niveau'] = null
  const paires = points.flatMap((p, i) => (p.niveau === null ? [] : [{ n: p.niveau, y: y[i] }]))
  if (paires.length >= MIN_AVEC_NIVEAU) {
    const ns = paires.map((x) => x.n)
    const ys = paires.map((x) => x.y)
    const c = kendallTau(ns, ys)
    const pente = sen(ns, ys)?.pente
    if (c && pente !== undefined) niveau = { c, facteur: 10 ** (pente * (Math.max(...ns) - Math.min(...ns))) }
  }
  if (!regime && !niveau) return { ...vide, points, tendanceRetiree, motif: `moins de ${MIN_PAR_REGIME} résultats par régime et de ${MIN_AVEC_NIVEAU} avec un niveau` }

  const lire = (cle: 'regime' | 'niveau', facteur: number, p: number) => (p <= 2 * r.alpha && Math.max(facteur, 1 / facteur) >= FACTEUR_NOTABLE ? [{ cle, p, sens: (facteur > 1 ? 'haut' : 'bas') as Sens }] : [])
  const signaux = [...(regime ? lire('regime', regime.facteur, regime.p) : []), ...(niveau ? lire('niveau', niveau.facteur, niveau.c.p) : [])]
  const contraires = new Set(signaux.map((x) => x.sens)).size > 1
  const verdict: VerdictInfluence = !signaux.length ? 'aucune' : contraires ? 'contradictoire' : signaux.some((x) => x.p <= r.alpha) ? 'nette' : 'probable'
  const sens = signaux.length && !contraires ? signaux[0].sens : null

  let attendu: number | null = null
  const d = s.derniere
  const ref = s.reference?.valeur
  if (sens && regime && signaux.some((x) => x.cle === 'regime') && d?.regime && SENS[d.regime] !== sens && !d.inferieur && ref && d.valeur <= ref) {
    const v = d.valeur * Math.max(regime.facteur, 1 / regime.facteur)
    if (v > ref) attendu = v
  }
  const ks = s.saisonnier
  return {
    ...vide,
    points,
    tendanceRetiree,
    regime,
    niveau,
    verdict,
    sens,
    appui: signaux.map((x) => x.cle),
    tendance: tendanceRetiree && ks ? (ks.pBilateral <= r.alpha && Math.sign(ks.S) === Math.sign(s.mk?.S ?? 0) ? 'confirmee' : 'a-confirmer') : null,
    attendu,
  }
}

const RANG: Record<VerdictInfluence, number> = { nette: 0, probable: 1, contradictoire: 2, aucune: 3, insuffisant: 4 }

export function influencesNappe(series: AnalyseSerie[], piezo: PiezoOuvrage[], ouvrages: Ouvrage[], campagnes: Campagne[], r: Reglages): InfluencesNappe {
  const regimes = new Map(campagnes.map((c) => [c.id, c.regime ? SENS[c.regime] : null]))
  const regimesDouteux: InfluencesNappe['regimesDouteux'] = []
  for (const p of piezo) {
    const niveaux = (g: Sens) => p.serie.filter((x) => x.campagne !== null && regimes.get(x.campagne) === g).map((x) => x.v)
    const [haut, bas] = [niveaux('haut'), niveaux('bas')]
    if (haut.length >= 2 && bas.length >= 2 && mediane(haut) <= mediane(bas)) regimesDouteux.push({ ouvrage: p.ouvrage, haut: mediane(haut), bas: mediane(bas) })
  }
  const unSeulRegime = ouvrages.flatMap((ouvrage) => {
    const vus = new Set(series.filter((s) => s.ouvrage === ouvrage).flatMap((s) => s.retenus.flatMap((p) => (p.regime ? [SENS[p.regime]] : []))))
    return vus.size === 1 ? [{ ouvrage, regime: [...vus][0] }] : []
  })
  const facteur = (x: Influence) => Math.abs(Math.log(x.regime?.facteur ?? x.niveau?.facteur ?? 1))
  return {
    series: series
      .filter((s) => !s.compose.terrain && s.nQ > 0)
      .map((s) => influence(s, piezo.find((p) => p.ouvrage === s.ouvrage), r))
      .sort((a, b) => RANG[a.verdict] - RANG[b.verdict] || facteur(b) - facteur(a)),
    regimesDouteux,
    unSeulRegime,
  }
}

// ---- Wording --------------------------------------------------------------------------------------

export const NOMS_SENS: Record<Sens, string> = { haut: 'hautes eaux', bas: 'basses eaux' }

export function lectureInfluence(x: Influence): string {
  switch (x.verdict) {
    case 'nette':
      return `Plus fort en ${NOMS_SENS[x.sens!]}`
    case 'probable':
      return `Plus fort en ${NOMS_SENS[x.sens!]}, à confirmer`
    case 'contradictoire':
      return 'Saison et niveau se contredisent'
    case 'aucune':
      return 'Pas d’influence détectée'
    case 'insuffisant':
      return 'Non testable'
  }
}

/** Computed sums left out: they repeat their compounds. */
export const influencees = (l: Influence[]) => l.filter((x) => !x.serie.compose.calcule && (x.verdict === 'nette' || x.verdict === 'probable'))
