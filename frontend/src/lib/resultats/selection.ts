/**
 * The samples to put in the exported tables, and the filters that help pick
 * them: the well or borehole, the type of well (by its name's prefix), the
 * sampled depth, the sampling date, controls (blanks, duplicates), results
 * above the comparison value, the hydraulic position.
 *
 * Pure.
 */

import type { Position } from './expert/amontAval.ts'
import { lireProfondeur } from './expert/profondeur.ts'
import type { Point } from './parse.ts'
import { estControle, LIBELLES_TYPE, type Qualification } from './qualite.ts'

export interface EchantillonSortie {
  /** Key of the selection: the name in the main campaign, "k|name" in the k-th other one. */
  cle: string
  nom: string
  /** The campaign's short label, when several are compared. */
  campagne?: string
  /** The well or borehole the sample belongs to, from its name. */
  ouvrage: string
  /** The well's kind, from its name's prefix ("PZ", "S", "PA"…). */
  type: string
  /** Sampled interval (m): from the name (below ground), else from the sampling sheet (below its measuring point). */
  profondeur: { haut: number; bas: number } | null
  /** Where the depth comes from: 'nom', or how the sheet gave it. */
  origineProfondeur: string | null
  /** Sampling date (ISO) or ''. */
  date: string
  /** Blank or duplicate: its label, else null. */
  controle: string | null
  position: Position | null
  /** Number of results above their comparison value. */
  depassements: number
}

/** "PZ3-HE 980CW" → PZ3, "AP20bis 980CW" → AP20bis, "S3 (0,5-1)" → S3, "MW 1" → MW 1. */
export function ouvrageDuNom(nom: string): string {
  const p = lireProfondeur(nom)
  if (p?.sondage) return p.sondage.replace(/[\s_-]+$/, '')
  const m = nom.trim().match(/^[A-Za-zÀ-ÿ]+[\s_-]?\d+(?:bis|ter|[A-Za-z](?![A-Za-z]))?/i)
  return (m ? m[0] : nom.replace(/\s*[([].*$/, '')).trim()
}

/** The prefix letters of a well's name, in capitals: "Pz3" → PZ, "AP20bis" → AP; '' for a name without. */
export function typeOuvrage(ouvrage: string): string {
  return (ouvrage.match(/^[A-Za-zÀ-ÿ]+/)?.[0] ?? '').toUpperCase()
}

export function decrireEchantillons(
  points: Point[],
  qualifications: Record<string, Qualification>,
  positions: Record<string, Position> = {},
  depassements: Record<string, number> = {},
  fiches: Record<string, { haut: number; bas: number; note: string }> = {},
  campagne: { prefixe?: string; libelle?: string; date?: string } = {},
): EchantillonSortie[] {
  return points.map((p) => {
    const ouvrage = ouvrageDuNom(p.nom)
    const prof = lireProfondeur(p.nom)
    const q = qualifications[p.nom]
    return {
      cle: `${campagne.prefixe ?? ''}${p.nom}`,
      ...(campagne.libelle ? { campagne: campagne.libelle } : {}),
      nom: p.nom,
      ouvrage,
      type: typeOuvrage(ouvrage),
      profondeur: prof ? { haut: prof.haut, bas: prof.bas } : fiches[p.nom] ? { haut: fiches[p.nom].haut, bas: fiches[p.nom].bas } : null,
      origineProfondeur: prof ? 'nom' : (fiches[p.nom]?.note ?? null),
      date: p.date || campagne.date || '',
      controle: estControle(q) ? LIBELLES_TYPE[q!.type] : null,
      position: positions[p.nom] ?? null,
      depassements: depassements[p.nom] ?? 0,
    }
  })
}

export interface Filtres {
  /** Part of the sample's or the well's name. */
  texte: string
  /** Kinds of well kept; empty: all. */
  types: string[]
  /** Depth range (m below ground); null: open. */
  profMin: number | null
  profMax: number | null
  /** Keep the samples whose name gives no depth when a depth range is set. */
  sansProfondeur: boolean
  /** Dates kept; empty: all. */
  dates: string[]
  /** Show blanks and duplicates. */
  controles: boolean
  /** Only the samples with a result above its comparison value. */
  depassement: boolean
  /** Positions kept; empty: all. */
  positions: Position[]
}

export const FILTRES_VIDES: Filtres = { texte: '', types: [], profMin: null, profMax: null, sansProfondeur: true, dates: [], controles: true, depassement: false, positions: [] }

const sansAccents = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

export function filtrer(liste: EchantillonSortie[], f: Filtres): EchantillonSortie[] {
  const texte = sansAccents(f.texte.trim())
  const avecProf = f.profMin !== null || f.profMax !== null
  return liste.filter((e) => {
    if (texte && !sansAccents(`${e.nom} ${e.ouvrage}`).includes(texte)) return false
    if (f.types.length && !f.types.includes(e.type)) return false
    if (avecProf) {
      if (!e.profondeur) {
        if (!f.sansProfondeur) return false
      } else {
        // The sampled interval meets the range.
        if (f.profMin !== null && e.profondeur.bas < f.profMin) return false
        if (f.profMax !== null && e.profondeur.haut > f.profMax) return false
      }
    }
    if (f.dates.length && !f.dates.includes(e.date)) return false
    if (!f.controles && e.controle) return false
    if (f.depassement && !e.depassements) return false
    if (f.positions.length && (!e.position || !f.positions.includes(e.position))) return false
    return true
  })
}

/** Whether a filter is set (to offer to clear them). */
export const filtresActifs = (f: Filtres) => JSON.stringify(f) !== JSON.stringify(FILTRES_VIDES)

/** The samples by well, wells in natural order, samples from the top down. */
export function parOuvrage(liste: EchantillonSortie[]): { ouvrage: string; echantillons: EchantillonSortie[] }[] {
  const groupes = new Map<string, EchantillonSortie[]>()
  for (const e of liste) {
    const g = groupes.get(e.ouvrage) ?? []
    g.push(e)
    groupes.set(e.ouvrage, g)
  }
  const naturel = (a: string, b: string) => a.localeCompare(b, 'fr', { numeric: true, sensitivity: 'base' })
  return [...groupes.entries()]
    .sort(([a], [b]) => naturel(a, b))
    .map(([ouvrage, echantillons]) => ({
      ouvrage,
      echantillons: [...echantillons].sort((a, b) => (a.profondeur?.haut ?? Infinity) - (b.profondeur?.haut ?? Infinity) || a.date.localeCompare(b.date) || naturel(a.nom, b.nom)),
    }))
}

/** Key of a sample of the k-th campaign (0: the main one) in the selection. */
export const cleSortie = (k: number, nom: string) => (k === 0 ? nom : `${k}|${nom}`)
