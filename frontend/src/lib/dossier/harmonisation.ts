/**
 * Well names harmonised across campaigns, proposed when lab files are
 * dropped. A monitoring imported in one go (an EQuIS export of eight years,
 * a pile of reports) names one well "PZ1" one year, "Pz1" the next,
 * "Pz1-20261104" or "Pz9-20241217-J1-1200" (a pumping test) another; a blank
 * reads "BlancTerrain Pz5". With the dossier's points, a sample is matched
 * to the point whose name it contains (association.ts); without them, each
 * spelling would be a well of its own.
 *
 * So the wells are read from the samples themselves: the well-like root of
 * each name ("PZ1", "SS3", "AP20bis"; dates, times, campaign and lab codes
 * dropped), the same root under any case or separator making one well,
 * named as the dossier already names it (a point, an earlier choice), else
 * as most samples write it. Blanks and duplicates are left without a well.
 * The proposal is stored as the samples' associations (the user's choices),
 * so that every tool reads it — and the wells it names join the dossier's
 * list of wells (`referentiel`).
 *
 * Pure.
 */

import { associer, aDesEchantillons, familleDeNom, profondeurDe, suffixeApres, type PointRef } from './association'
import { cleOuvrage } from './points'
import type { JeuDonnees, Matrice } from './donnees'
import { qualifierAuto, type TypeEchantillon } from '../resultats/qualite'

/**
 * The well-like root of a sample name: letters then a number ("PZ 01",
 * "Pz9", "SS3"), with a glued suffix that may name another well ("MW2D",
 * "AP20bis"). What follows (date, time, depth, campaign or lab code) is
 * left out. A name with no such root ("AE", "Puits Martin") is kept whole,
 * without what is in brackets.
 */
export function racineOuvrage(nom: string): string {
  const sansAccent = nom.normalize('NFD').replace(/[̀-ͯ]/g, '')
  // Letters, separators, digits, an optional glued suffix — not followed by more letters or digits.
  const re = /(?<![A-Za-z0-9])([A-Za-z]{1,6})[\s_.-]?(\d{1,4})(bis|ter|[A-Za-z](?![A-Za-z]))?(?![0-9])/g
  for (let m = re.exec(sansAccent); m; m = re.exec(sansAccent)) {
    // A month or a unit is not a well: "mars 2026", "m 3".
    if (/^(janv?|fevr?|mars|avr|mai|juin|juil|aout|sept?|oct|nov|dec|le|du|au|m|cm|mm|h|j|t|n)$/i.test(m[1])) continue
    // A lab or campaign prefix glued to the well ("ERM_PZ03") is skipped by the scan; a trailing code
    // after it ("980CW", "J1-1200") is not part of the root.
    return `${m[1]}${String(Number(m[2]))}${m[3] ?? ''}`
  }
  return nom.replace(/\s*[([].*$/, '').trim() || nom.trim()
}

/**
 * The well key of a sample matched to no point, for the tools used without
 * a dossier (Suivi temporel, comparison of campaigns): its root, so that
 * "PZ1", "Pz1" and "Pz9-20241217-J1-1200" (→ PZ9) fall on their well — but
 * the whole name when a letter or a depth follows the root ("PZ1-D",
 * "MW1 (5-9 m)"): another well, a duplicate or another level, never guessed.
 */
export function cleOuvrageHarmonisee(nom: string): string {
  const r = racineOuvrage(nom)
  if (suffixeApres(nom, r) || profondeurDe(nom, r)) return cleOuvrage(nom)
  return cleOuvrage(r)
}

/** Why a sample is proposed where it is. */
export type Motif = 'point' | 'choisi' | 'racine' | 'blanc' | 'doublon'

export const LIBELLES_MOTIF: Record<Motif, string> = {
  point: 'point du dossier',
  choisi: 'déjà associé',
  racine: 'nom harmonisé',
  blanc: 'blanc',
  doublon: 'doublon',
}

export interface EchantillonPropose {
  echantillon: string
  /** Proposed well; '' for none (blank, duplicate). */
  ouvrage: string
  motif: Motif
  /** Its well as the dossier reads it now (association, match, or its own name); null for none. */
  actuel: string | null
  /** Datasets holding the sample, and their matrices. */
  jeux: string[]
  matrices: Matrice[]
  /** Campaigns (first sampling date of its datasets), for the reader. */
  dates: string[]
  /** A letter after the root may name another well (MW2-D): to check. */
  suffixe?: string
}

export interface Harmonisation {
  echantillons: EchantillonPropose[]
  /** Samples whose well changes when the proposal is applied (another well, or none). */
  changements: EchantillonPropose[]
  /** Samples the proposal places (not on a point, not chosen yet): written when applied, so that their wells join the dossier's list. */
  aAppliquer: EchantillonPropose[]
  /** Wells of the proposal, in natural order, with their kind. */
  ouvrages: PointRef[]
}

const naturel = (a: string, b: string) => a.localeCompare(b, 'fr', { numeric: true, sensitivity: 'base' })

const CONTROLES: TypeEchantillon[] = ['blanc-terrain', 'blanc-transport', 'doublon']

/**
 * The proposal for the given datasets' samples: each to a well, named once
 * for all campaigns. `ref` is the dossier's points (points.ts, logs).
 */
export function proposerHarmonisation(jeux: JeuDonnees[], ref: PointRef[]): Harmonisation {
  // 1. Every sample name, with its datasets.
  const parNom = new Map<string, { jeux: JeuDonnees[] }>()
  for (const j of jeux) {
    if (!aDesEchantillons(j) || j.type === 'fiches') continue
    for (const e of j.ouvrages) {
      if (!parNom.has(e)) parNom.set(e, { jeux: [] })
      parNom.get(e)!.jeux.push(j)
    }
  }
  const noms = [...parNom.keys()]
  const qualif = qualifierAuto(noms.map((nom) => ({ nom, libelles: {} })))

  // 2. Names already given to wells: the points, then the user's earlier choices.
  const nomsConnus = new Map<string, string>()
  for (const p of ref) if (!nomsConnus.has(cleOuvrage(p.nom))) nomsConnus.set(cleOuvrage(p.nom), p.nom)
  for (const j of jeux) for (const v of Object.values(j.associations ?? {})) if (v && !nomsConnus.has(cleOuvrage(v))) nomsConnus.set(cleOuvrage(v), v)

  // 3. Roots, and how each root is written (the most frequent spelling names the well; ties: the latest).
  const ecritures = new Map<string, Map<string, { n: number; derniere: string }>>()
  const racineDe = new Map<string, string>()
  for (const [nom, { jeux: js }] of parNom) {
    const r = racineOuvrage(nom)
    racineDe.set(nom, r)
    const k = cleOuvrage(r)
    if (!ecritures.has(k)) ecritures.set(k, new Map())
    const e = ecritures.get(k)!.get(r) ?? { n: 0, derniere: '' }
    const derniere = js.map((j) => j.date).sort().pop() ?? ''
    ecritures.get(k)!.set(r, { n: e.n + js.length, derniere: derniere > e.derniere ? derniere : e.derniere })
  }
  const nomDuGroupe = (k: string) => {
    const connu = nomsConnus.get(k)
    if (connu) return connu
    return [...ecritures.get(k)!.entries()].sort((a, b) => b[1].n - a[1].n || b[1].derniere.localeCompare(a[1].derniere))[0][0]
  }

  // 4. Each sample's proposal.
  const echantillons: EchantillonPropose[] = []
  for (const [echantillon, { jeux: js }] of parNom) {
    const matrices = [...new Set(js.map((j) => j.matrice).filter((m): m is Matrice => !!m))]
    const choix = js.map((j) => j.associations?.[echantillon]).filter((v): v is string => v !== undefined)
    const auto = matrices.length ? associer(echantillon, matrices[0], ref) : associer(echantillon, null, ref)
    const actuel = choix.length ? choix[0] || null : (auto?.point ?? echantillon.replace(/\s*[([].*$/, '').trim())
    const base = { echantillon, actuel, jeux: js.map((j) => j.id), matrices, dates: [...new Set(js.map((j) => j.date).filter(Boolean))].sort() }
    const q = qualif[echantillon]?.type
    let p: Pick<EchantillonPropose, 'ouvrage' | 'motif' | 'suffixe'>
    if (choix.length) p = { ouvrage: choix[0], motif: 'choisi' }
    else if (q && CONTROLES.includes(q)) p = { ouvrage: '', motif: q === 'doublon' ? 'doublon' : 'blanc' }
    else if (auto && !auto.suffixe) p = { ouvrage: auto.point, motif: 'point' }
    else {
      const r = racineDe.get(echantillon)!
      const suffixe = suffixeApres(echantillon, r)
      p = { ouvrage: nomDuGroupe(cleOuvrage(r)), motif: 'racine', ...(suffixe ? { suffixe } : {}) }
    }
    echantillons.push({ ...base, ...p })
  }
  echantillons.sort((a, b) => naturel(a.ouvrage || '￿', b.ouvrage || '￿') || naturel(a.echantillon, b.echantillon))

  const aAppliquer = echantillons.filter((e) => e.motif !== 'choisi' && e.motif !== 'point')
  const changements = aAppliquer.filter((e) => (e.ouvrage ? cleOuvrage(e.ouvrage) : null) !== (e.actuel ? cleOuvrage(e.actuel) : null))
  const familles = new Map<string, Set<Matrice>>()
  for (const e of echantillons) {
    if (!e.ouvrage) continue
    if (!familles.has(e.ouvrage)) familles.set(e.ouvrage, new Set())
    for (const m of e.matrices) familles.get(e.ouvrage)!.add(m)
  }
  const ouvrages = [...familles.entries()]
    .map(([nom, ms]) => ref.find((p) => p.nom === nom) ?? { nom, famille: familleDeNom(nom, [...ms]) })
    .sort((a, b) => naturel(a.nom, b.nom))
  return { echantillons, changements, aAppliquer, ouvrages }
}

/**
 * The associations to write on each dataset for the chosen wells
 * (sample → well, '' for none): only the samples that change.
 */
export function associationsAEcrire(jeux: JeuDonnees[], choix: { echantillon: string; ouvrage: string }[]): Map<string, Record<string, string>> {
  const parNom = new Map(choix.map((c) => [c.echantillon, c.ouvrage]))
  const r = new Map<string, Record<string, string>>()
  for (const j of jeux) {
    let modifie = false
    const associations = { ...j.associations }
    for (const e of j.ouvrages) {
      const o = parNom.get(e)
      if (o === undefined || associations[e] === o) continue
      associations[e] = o
      modifie = true
    }
    if (modifie) r.set(j.id, associations)
  }
  return r
}
