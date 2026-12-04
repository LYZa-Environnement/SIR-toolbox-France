/**
 * Depth of soil samples, read from their names: sample names often carry the
 * borehole and the depth interval — "MW6 (4-4,5)", "S3 (0,5-1 m)", "T2 (2 m)",
 * "MW1 0.5-1.0 m", "MW1_2-2,5".
 * Used to sort the samples by borehole then depth, and to print the sampled
 * interval under each sample in the result tables.
 */

import { enMetres, profondeurDe } from '../../dossier/association.ts'
import type { Lecture } from '../parse.ts'

export interface Profondeur {
  sondage: string
  haut: number
  bas: number
  milieu: number
}

const NOMBRE = String.raw`(\d+(?:[.,]\d+)?)`
const INTERVALLE = new RegExp(String.raw`^(.*?)[\s_-]*\(\s*${NOMBRE}\s*(?:m\s*)?(?:[-–/à]|a)\s*${NOMBRE}\s*m?\s*\)\s*$`, 'i')
const PONCTUELLE = new RegExp(String.raw`^(.*?)[\s_-]*\(\s*${NOMBRE}\s*m?\s*\)\s*$`, 'i')

const nb = (s: string) => Number(s.replace(',', '.'))
const N2 = String.raw`(\d{1,2}(?:[.,]\d{1,2})?)`
const SANS_PARENTHESES = new RegExp(String.raw`^([A-Za-z]{1,6}[\s_-]?\d{1,4}[A-Za-z]?)[\s_-]+${N2}\s*m?\s*(?:-|–|à|a|/|_)\s*${N2}\s*m?$`, 'i')

/** "MW6 (4-4,5)" → { sondage: "MW6", haut: 4, bas: 4.5, milieu: 4.25 } */
export function lireProfondeur(brut: string): Profondeur | null {
  const nom = enMetres(brut)
  const i = nom.match(INTERVALLE)
  if (i && i[1].trim()) {
    const haut = nb(i[2])
    const bas = nb(i[3])
    if (bas >= haut && bas < 100) return { sondage: i[1].trim(), haut, bas, milieu: (haut + bas) / 2 }
  }
  const p = nom.match(PONCTUELLE)
  if (p && p[1].trim()) {
    const z = nb(p[2])
    if (z < 100) return { sondage: p[1].trim(), haut: z, bas: z, milieu: z }
  }
  // Without parentheses: "MW1 0.5-1.0 m", "MW1_2-2,5", "S3-0,5-1" — a borehole name, then two depths.
  const s = nom.match(SANS_PARENTHESES)
  if (s) {
    const haut = nb(s[2])
    const bas = nb(s[3])
    if (bas >= haut && bas < 100) return { sondage: s[1].replace(/[\s_-]+$/, ''), haut, bas, milieu: (haut + bas) / 2 }
  }
  // Otherwise as the dossier reads it ("S3 3 m", "S1 1.5"), after the borehole's name. A name
  // with something left (a duplicate "D") keeps no depth: it must not be taken for the sample itself.
  const sondage = /^([A-Za-z]{1,6}[\s_-]?\d{1,4})(?![\d])/.exec(nom)?.[1]
  const d = sondage ? profondeurDe(nom, sondage) : null
  if (sondage && d && !d.reste) return { sondage, haut: d.haut, bas: d.bas, milieu: (d.haut + d.bas) / 2 }
  return null
}

const fr = (x: number) => String(x).replace('.', ',')

/** "4 – 4,5" (interval) or "2" (single depth), in metres. */
export const libelleProfondeur = (p: Profondeur) => (p.haut === p.bas ? fr(p.haut) : `${fr(p.haut)} – ${fr(p.bas)}`)

const naturel = new Intl.Collator('fr', { numeric: true, sensitivity: 'base' })

/** Samples by borehole (natural order: S2 before S10), then from the top
 *  down; samples without a readable depth (duplicates, blanks…) come last,
 *  in the lab's order. */
export function ordonnerParProfondeur(lecture: Lecture): Lecture {
  const cles = new Map(lecture.points.map((p) => [p.nom, lireProfondeur(p.nom)]))
  if (![...cles.values()].some(Boolean)) return lecture
  const points = [...lecture.points].sort((a, b) => {
    const pa = cles.get(a.nom)
    const pb = cles.get(b.nom)
    if (!pa || !pb) return Number(!pa) - Number(!pb)
    return naturel.compare(pa.sondage, pb.sondage) || pa.haut - pb.haut || pa.bas - pb.bas
  })
  return { ...lecture, points }
}
