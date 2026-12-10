/**
 * A lab file read for Résultats labo: the workbook's sheets into one
 * reading, dated, before and after the processing done on the whole
 * campaign. Pure but for the file reading.
 */
import { lireFeuilles } from '../fichiers'
import { dateDepuisNom, datesPrelevement } from '../suivi/dates'
import { ordonnerCOHV } from './cohv'
import { ordonnerParProfondeur } from './expert/profondeur'
import type { Matrice } from './guides'
import { LectureImpossible, lireClasseur, type Cell, type Lecture } from './parse'
import { ajouterSommesCalculees } from './sommes'

/** A lab file as read, before the processing done on the whole campaign
 *  (computed sums, ordering) — so that two files can be merged first. */
export async function lireBrut(fichier: File, matrice: Matrice): Promise<Lecture> {
  const feuilles = await lireFeuilles(fichier)
  return dater(lireBrutFeuilles(feuilles, matrice), feuilles, fichier.name)
}

/** Each sample's sampling date, as the report gives it (else the date in the file's name): for the export's filters. */
export function dater(l: Lecture, feuilles: { nom: string; grille: Cell[][] }[], nomFichier: string): Lecture {
  const { parEchantillon, toutes } = datesPrelevement(feuilles, l)
  const parDefaut = toutes.length && new Set(toutes).size === 1 ? toutes[0] : (dateDepuisNom(nomFichier) ?? '')
  if (!Object.keys(parEchantillon).length && !parDefaut) return l
  return { ...l, points: l.points.map((p) => (parEchantillon[p.nom] || parDefaut ? { ...p, date: parEchantillon[p.nom] || parDefaut } : p)) }
}

export function lireBrutFeuilles(feuilles: { nom: string; grille: Cell[][] }[], matrice: Matrice): Lecture {
  if (matrice !== 'air') return lireClasseur(feuilles, 'tout')
  const essayer = (mode: 'support' | 'concentration') => {
    try {
      return lireClasseur(feuilles, mode)
    } catch (e) {
      if (!(e instanceof LectureImpossible)) throw e
      return null
    }
  }
  // Concentrations the lab already gives (canisters, bags, passive samplers
  // such as Radiello, where the lab applies the uptake rate) are taken as
  // they are, with no conversion — even when the report also lists the
  // mass on each tube. Masses per support are converted only when the lab
  // gives no concentration for the compounds.
  const support = essayer('support')
  const concentration = essayer('concentration')
  const lecture =
    concentration && (!support || concentration.parametres.CM.length >= support.parametres.CM.length) ? concentration : support
  return lecture ?? lireClasseur(feuilles, 'support')
}

export function finaliser(brute: Lecture, matrice: Matrice): Lecture {
  const lecture = ordonnerCOHV(brute)
  if (matrice === 'eau') return ajouterSommesCalculees(lecture)
  return matrice === 'sol' ? ordonnerParProfondeur(lecture) : lecture
}

/** A file whose units belong to another matrix is most likely a wrong pick. */
export function avertissementMatrice(matrice: Matrice, l: Lecture): string | null {
  const u = l.unites.join(' ').toLowerCase()
  if (matrice === 'eau' && /\/\s*kg/.test(u)) return 'Ce fichier contient des unités en /kg : il semble s’agir de résultats sur sols.'
  if (matrice === 'sol' && /\/\s*l\b/.test(u) && !/\/\s*kg/.test(u)) return 'Ce fichier contient des unités en /l : il semble s’agir de résultats sur eaux.'
  return null
}
