/**
 * A lab file read for Résultats labo: the workbook's sheets into one
 * reading, dated, before and after the processing done on the whole
 * campaign. Pure but for the file reading.
 */
import { lireFeuilles } from '../fichiers'
import { dateDepuisNom, datesPrelevement } from '../suivi/dates'
import { ordonnerCOHV } from './cohv'
import { estEdd, libelleExtrait, lireEdd, type PartieEdd } from './edd'
import { ordonnerParProfondeur } from './expert/profondeur'
import type { Matrice } from './guides'
import { LectureImpossible, lireClasseur, type Cell, type Lecture } from './parse'
import { ajouterSommesCalculees } from './sommes'

/** A lab file as read, before the processing done on the whole campaign
 *  (computed sums, ordering) — so that two files can be merged first. */
export async function lireBrut(fichier: File, matrice: Matrice): Promise<Lecture> {
  return (await lireBrutCampagnes(fichier, matrice)).lecture
}

/** One campaign of the chosen matrix in a multi-campaign export (EQuIS). */
export interface CampagneFichier {
  /** Key of the part in its file (edd.ts). */
  extrait: string
  /** "déc. 2018, eaux". */
  libelle: string
  /** First sampling date (ISO), or ''. */
  date: string
  lecture: Lecture
}

const LIBELLES_MATRICE: Record<Matrice, string> = { eau: 'les eaux souterraines', sol: 'les sols', air: 'les gaz du sol ou l’air' }
const LIBELLES_PARTIE: Record<PartieEdd['matrice'], string> = { eau: 'eaux souterraines', sol: 'sols', gaz: 'gaz du sol', air: 'air' }
const deLaMatrice = (m: Matrice) => (p: PartieEdd) => (m === 'air' ? p.matrice === 'gaz' || p.matrice === 'air' : p.matrice === m)

/**
 * A lab file as read, and when it is a multi-campaign export (EQuIS EDD),
 * every campaign it holds of the chosen matrix, most recent first: the
 * reading is the one asked (`extrait`), else the most recent. `campagnes`
 * is empty for an ordinary report.
 */
export async function lireBrutCampagnes(
  fichier: File,
  matrice: Matrice,
  extrait?: string,
): Promise<{ lecture: Lecture; campagnes: CampagneFichier[]; choisie: string }> {
  const feuilles = await lireFeuilles(fichier)
  if (!estEdd(feuilles)) return { lecture: dater(lireBrutFeuilles(feuilles, matrice), feuilles, fichier.name), campagnes: [], choisie: '' }
  const { parties } = lireEdd(feuilles)
  const siennes = parties.filter(deLaMatrice(matrice))
  if (!siennes.length) {
    const autres = [...new Set(parties.map((p) => LIBELLES_PARTIE[p.matrice]))].join(', ')
    throw new LectureImpossible(`Ce fichier EQuIS ne contient aucun résultat sur ${LIBELLES_MATRICE[matrice]} (il contient : ${autres}). Choisissez la matrice correspondante.`)
  }
  const choisie = siennes.find((p) => p.extrait === extrait) ?? siennes[0]
  return {
    lecture: choisie.lecture,
    choisie: choisie.extrait,
    campagnes: siennes.length > 1 ? siennes.map((p) => ({ extrait: p.extrait, libelle: libelleExtrait(p.extrait), date: p.debut, lecture: p.lecture })) : [],
  }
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
