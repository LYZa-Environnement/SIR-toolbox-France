/**
 * The points of a location file matched to the wells the dossier already
 * knows: the boreholes of the logs, the wells of the lab results and of the
 * sampling sheets. A surveyor's table or a Field Maps export often names the
 * points its own way ("Piezo 1", "P1", "SC-03") while the logs and the lab
 * say "PZ1" and "S3"; the other tools match the points by name, so a point
 * misnamed here is a well without coordinates there.
 *
 * Each point of the files gets the known well of the same name, else a
 * proposal (the same root, or the same number for a single well of its
 * kind), to be confirmed; the user may also type any name. The choices are
 * kept with the files (points.json) and applied before the files are merged
 * (synthese.ts), so that every tool reads the corrected names.
 *
 * Pure.
 */

import { aDesEchantillons, familleDeNom, familleParNom } from '../dossier/association'
import type { JeuDonnees, Matrice } from '../dossier/donnees'
import { proposerHarmonisation, racineOuvrage } from '../dossier/harmonisation'
import { cleOuvrage } from '../dossier/points'
import type { Famille } from './types'

/** A well named in the dossier's data, with where it is named. */
export interface OuvrageConnu {
  nom: string
  famille: Famille
  /** "logs", "résultats eaux 2023, 2024", "fiches de prélèvement". */
  sources: string[]
}

/** What the user chose for a point of the files (key: `cleNom` of the name in the file). */
export interface Correction {
  /** Name the point takes; absent: its name in the file. */
  nom?: string
  /** Kind the point takes; absent: as read, or the well's kind. */
  famille?: Famille
}

export type Corrections = Record<string, Correction>

const FAMILLES: Famille[] = ['piezometre', 'sondage', 'gaz-sol', 'sous-dalle', 'air', 'traitement', 'eau-surface', 'autre']
const enFamille = (f: string | undefined): Famille => (FAMILLES.includes(f as Famille) ? (f as Famille) : 'autre')

const MATRICE: Record<Matrice, string> = { eau: 'eaux', sol: 'sols', gaz: 'gaz du sol', air: 'air', rejet: 'rejets' }

const naturel = (a: string, b: string) => a.localeCompare(b, 'fr', { numeric: true, sensitivity: 'base' })

/**
 * The wells the dossier's data name, apart from the points files: the
 * boreholes of the logs (a well when screened), the wells of the lab
 * results and sampling sheets — as the samples were attached to them, or
 * by the root of their names (harmonisation.ts). Blanks and duplicates are
 * no wells.
 */
export function ouvragesConnus(jeux: JeuDonnees[]): OuvrageConnu[] {
  const parCle = new Map<string, { nom: string; famille: Famille; sources: Map<string, Set<string>> }>()
  const ajouter = (nom: string, famille: string, source: string, detail = '') => {
    const cle = cleOuvrage(nom)
    if (!cle) return
    let o = parCle.get(cle)
    if (!o) parCle.set(cle, (o = { nom, famille: enFamille(famille), sources: new Map() }))
    else if (o.famille === 'autre') o.famille = enFamille(famille)
    if (!o.sources.has(source)) o.sources.set(source, new Set())
    if (detail) o.sources.get(source)!.add(detail)
  }

  // The logs first: their names and kinds are the field team's.
  for (const j of jeux) {
    if (j.type !== 'logs') continue
    for (const nom of j.ouvrages) {
      // A soil gas probe is screened too: the logs call it a well, its name says what it is.
      const parNom = familleParNom(nom)
      ajouter(nom, parNom === 'gaz-sol' || parNom === 'sous-dalle' ? parNom : (j.typesOuvrages?.[nom] ?? parNom), 'logs')
    }
  }

  // Lab results and sheets, by well (the user's associations, else the root).
  const echantillonnes = jeux.filter(aDesEchantillons)
  const h = proposerHarmonisation(echantillonnes, [])
  const famillesH = new Map(h.ouvrages.map((o) => [o.nom, o.famille]))
  for (const e of h.echantillons) {
    if (!e.ouvrage) continue
    const annees = [...new Set(e.dates.map((d) => d.slice(0, 4)))]
    if (!e.matrices.length) ajouter(e.ouvrage, famillesH.get(e.ouvrage) ?? 'autre', 'résultats')
    for (const m of e.matrices) for (const a of annees.length ? annees : ['']) ajouter(e.ouvrage, famillesH.get(e.ouvrage) ?? familleDeNom(e.ouvrage, [m]), `résultats ${MATRICE[m]}`, a)
  }
  // Sampling sheets name the wells sampled (no lab samples to harmonise).
  for (const j of jeux) {
    if (j.type !== 'fiches') continue
    for (const nom of j.ouvrages) {
      const ouvrage = j.associations?.[nom] ?? racineOuvrage(nom)
      if (ouvrage) ajouter(ouvrage, familleDeNom(ouvrage, ['eau']), 'fiches de prélèvement', j.date.slice(0, 4))
    }
  }

  return [...parCle.values()]
    .map((o) => ({
      nom: o.nom,
      famille: o.famille,
      sources: [...o.sources].map(([s, d]) => (d.size ? `${s} ${[...d].sort().join(', ')}` : s)),
    }))
    .sort((a, b) => naturel(a.nom, b.nom))
}

/** How a point of the files stands against the known wells. */
export type Statut = 'retrouve' | 'propose' | 'choisi' | 'absent'

export interface PointACorriger {
  /** Name in the file(s). */
  nomLu: string
  /** Kind as read. */
  familleLue: Famille
  /** Files giving it. */
  sources: string[]
  statut: Statut
  /** Name it takes: the user's choice, the well found or proposed, else its own. */
  nom: string
  famille: Famille
  /** The known well it is matched to, if any. */
  ouvrage: OuvrageConnu | null
  /** Why the proposal (for 'propose'). */
  raison?: string
}

/** Number and glued suffix of a well-like name ("PZ01" → "1", "AP20bis" → "20BIS"). */
function numeroDe(nom: string): string | null {
  const m = /^[A-Za-z]*?(\d+)([A-Za-z]*)$/.exec(racineOuvrage(nom))
  return m ? `${Number(m[1])}${m[2].toUpperCase()}` : null
}

/** Letters of a well-like name ("Piezo 01" → PIEZO). */
const lettresDe = (nom: string) => (/^([A-Za-z]*)/.exec(racineOuvrage(nom).normalize('NFD').replace(/[\u0300-\u036f]/g, ''))?.[1] ?? '').toUpperCase()

/** The letters of one name read in order in the other's ("PZ" in "PIEZO", "PA" in "PAIR"; not "PA" in "PIEZO"). */
function memesLettres(a: string, b: string): boolean {
  const [court, long] = a.length <= b.length ? [a, b] : [b, a]
  if (!court || court[0] !== long[0]) return false
  let i = 0
  for (const c of long) if (c === court[i]) i++
  return i === court.length
}

/**
 * The well proposed for a name of the files: the one of the same root
 * ("PZ-01 bis" → none, "PZ 01 (nouveau)" → PZ1), else the only well of the
 * same number and of the same kind ("Piezo 1" → PZ1 when there is no
 * other piezometer numbered 1), or of the same initial when a kind is
 * unknown ("P7" → PZ7).
 */
export function proposer(nom: string, famille: Famille, connus: OuvrageConnu[]): { ouvrage: OuvrageConnu; raison: string } | null {
  const cle = cleOuvrage(nom)
  const memeNom = connus.find((o) => cleOuvrage(o.nom) === cle)
  if (memeNom) return { ouvrage: memeNom, raison: 'même nom' }
  const racine = cleOuvrage(racineOuvrage(nom))
  const memeRacine = connus.filter((o) => cleOuvrage(racineOuvrage(o.nom)) === racine)
  if (memeRacine.length === 1) return { ouvrage: memeRacine[0], raison: 'même nom, à la graphie près' }
  const n = numeroDe(nom)
  if (!n) return null
  // Same number, and the same kind or the same letters (the kind unknown on either side: the letters alone).
  const lettres = lettresDe(nom)
  const candidats = connus
    .filter((o) => numeroDe(o.nom) === n)
    .map((o) => {
      const inconnu = famille === 'autre' || o.famille === 'autre'
      return { o, type: !inconnu && o.famille === famille, lettres: memesLettres(lettres, lettresDe(o.nom)), inconnu }
    })
    .filter((c) => (c.inconnu ? c.lettres : c.type || c.lettres))
  const retenus = candidats.length > 1 ? candidats.filter((c) => c.lettres && (c.type || c.inconnu)) : candidats
  if (retenus.length === 1) {
    const r = retenus[0]
    return { ouvrage: r.o, raison: r.type && r.lettres ? 'même numéro, même type, lettres proches' : r.type ? 'même numéro, même type' : 'même numéro, lettres proches' }
  }
  return null
}

/**
 * Each name of the files against the known wells, with the user's
 * corrections: in natural order, those to look at first (proposed, then
 * absent).
 */
export function confronter(points: { nom: string; famille: Famille; source: string }[], connus: OuvrageConnu[], corrections: Corrections, cleNom: (nom: string) => string): PointACorriger[] {
  const parNom = new Map<string, { nomLu: string; familleLue: Famille; sources: Set<string> }>()
  for (const p of points) {
    const k = cleNom(p.nom)
    const e = parNom.get(k)
    if (!e) parNom.set(k, { nomLu: p.nom, familleLue: p.famille, sources: new Set([p.source]) })
    else {
      e.sources.add(p.source)
      if (e.familleLue === 'autre') e.familleLue = p.famille
    }
  }
  const parCle = new Map(connus.map((o) => [cleOuvrage(o.nom), o]))
  const out: PointACorriger[] = []
  for (const [k, { nomLu, familleLue, sources }] of parNom) {
    const c = corrections[k]
    const base = { nomLu, familleLue, sources: [...sources] }
    if (c?.nom !== undefined || c?.famille !== undefined) {
      const nom = c.nom?.trim() || nomLu
      const ouvrage = parCle.get(cleOuvrage(nom)) ?? null
      out.push({ ...base, statut: 'choisi', nom, ouvrage, famille: c.famille ?? familleRetenue(familleLue, ouvrage) })
      continue
    }
    const p = proposer(nomLu, familleLue, connus)
    if (p && p.raison === 'même nom') out.push({ ...base, statut: 'retrouve', nom: nomLu, ouvrage: p.ouvrage, famille: familleRetenue(familleLue, p.ouvrage) })
    else if (p) out.push({ ...base, statut: 'propose', nom: nomLu, ouvrage: p.ouvrage, famille: familleLue, raison: p.raison })
    else out.push({ ...base, statut: 'absent', nom: nomLu, ouvrage: null, famille: familleLue })
  }
  const rang: Record<Statut, number> = { propose: 0, absent: 1, choisi: 2, retrouve: 3 }
  return out.sort((a, b) => rang[a.statut] - rang[b.statut] || naturel(a.nomLu, b.nomLu))
}

/** Kind of a point matched to a well: as read in the file, unless the file says nothing. */
export const familleRetenue = (lue: Famille, ouvrage: OuvrageConnu | null): Famille => (lue === 'autre' && ouvrage ? ouvrage.famille : lue)

/** The known wells no point of the files is matched to: wells without coordinates. */
export function ouvragesSansPoint(lignes: PointACorriger[], connus: OuvrageConnu[]): OuvrageConnu[] {
  const pris = new Set(lignes.filter((l) => l.statut !== 'propose').map((l) => cleOuvrage(l.nom)))
  return connus.filter((o) => !pris.has(cleOuvrage(o.nom)))
}

/** The corrections that accept every proposal. */
export function accepterPropositions(lignes: PointACorriger[], corrections: Corrections, cleNom: (nom: string) => string): Corrections {
  const suite = { ...corrections }
  for (const l of lignes) if (l.statut === 'propose' && l.ouvrage) suite[cleNom(l.nomLu)] = { nom: l.ouvrage.nom }
  return suite
}
