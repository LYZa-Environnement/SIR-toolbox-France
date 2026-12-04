/**
 * Sampling conditions of soil gas samples as entered (duration, flows), as
 * text the user types, and their reading into a Prelevement.
 */
import { lireNombre, type Prelevement } from './calc'
import { ficheDe, retenir, type FicheGaz, type SourceDebit, type SourceDuree } from './fichesGaz'

export type Champ = 'duree' | 'debitDebut' | 'debitFin'
export type Saisie = Record<Champ, string>

export const CHAMPS: { champ: Champ; libelle: string; aide: string }[] = [
  { champ: 'duree', libelle: 'Durée (min)', aide: 'Temps de prélèvement' },
  { champ: 'debitDebut', libelle: 'Débit début (L/min)', aide: 'Débit mesuré en début de prélèvement' },
  { champ: 'debitFin', libelle: 'Débit fin (L/min)', aide: 'Optionnel : le débit retenu est alors la moyenne début / fin' },
]

export const SAISIE_VIDE: Saisie = { duree: '', debitDebut: '', debitFin: '' }

export const enTexte = (x: number | null) => (x === null ? '' : String(Math.round(x * 1e6) / 1e6).replace('.', ','))

/** Duration and flows read on the sampling sheets, as entries of the
 *  sampling table — for the samples matched to a sheet. */
export function saisiesFiches(
  noms: string[],
  fiches: FicheGaz[],
  manuelle: Record<string, number>,
  sourceDuree: SourceDuree,
  sourceDebit: SourceDebit,
): Record<string, Saisie> {
  const suite: Record<string, Saisie> = {}
  for (const nom of noms) {
    const i = manuelle[nom] ?? ficheDe(nom, fiches)
    if (i < 0 || !fiches[i]) continue
    const r = retenir(fiches[i], sourceDuree, sourceDebit)
    suite[nom] = { duree: enTexte(r.duree), debitDebut: enTexte(r.debitDebut), debitFin: enTexte(r.debitFin) }
  }
  return suite
}

export const SANS_PRELEVEMENT: Prelevement = { duree: null, debitDebut: null, debitFin: null }

export function versPrelevement(s: Saisie | undefined): Prelevement {
  return { duree: lireNombre(s?.duree ?? ''), debitDebut: lireNombre(s?.debitDebut ?? ''), debitFin: lireNombre(s?.debitFin ?? '') }
}
