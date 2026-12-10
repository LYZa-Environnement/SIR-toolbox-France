/**
 * Readings of dropped files that take time (a lab workbook of several
 * megabytes takes seconds to decode): run in a worker (worker.ts) so that the
 * page never freezes — Chrome kills a tab whose page stays blocked too long.
 * Files and results cross to the worker and back as they are (structured
 * clone).
 */

import { reconnaitre } from '../dossier/reconnaissance.ts'
import { lireFeuilles } from '../fichiers.ts'
import { lireClasseurLogs } from '../modele3d/logs.ts'
import { sourceDeFichier } from '../modele3d/fichiers.ts'
import { lireFichier } from '../suivi/import.ts'
import { lireClasseur, type Mode } from '../resultats/parse.ts'
import { extraireEdd, nomExtrait } from '../resultats/edd.ts'

export const LECTURES = {
  reconnaitre,
  sourceDeFichier,
  /** Suivi temporel's reading: lab report, sampling sheets or history table. */
  lireFichierSuivi: (f: File) => lireFichier(f),
  /** The ERM logs workbook, or null. */
  lireLogs: async (f: File) => lireClasseurLogs(await lireFeuilles(f, { cellDates: true }), f.name),
  /** A lab report as Résultats labo reads it (`tout`, or `concentration` for air already in µg/m³). */
  lireLabo: async (f: File, mode: Mode) => lireClasseur(await lireFeuilles(f), mode),
  /** One part of a multi-campaign export (edd.ts) as a file of its own; null when the file has no such part. */
  extraire: async (f: File, extrait: string): Promise<File | null> => {
    const texte = extraireEdd(await lireFeuilles(f), extrait)
    return texte === null ? null : new File([texte], nomExtrait(f.name, extrait), { type: 'text/csv' })
  },
}

export type NomLecture = keyof typeof LECTURES
