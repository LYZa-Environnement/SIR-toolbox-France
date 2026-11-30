/**
 * A file read as a source of the model: the ERM logs workbook, a lab report
 * (soils, groundwater, soil gas in µg/m³), sampling sheets or a history
 * table. Shared by the files dropped in the tool and the dossier's data.
 */

import type { Matrice } from '../dossier/donnees.ts'
import { lireFeuilles } from '../fichiers.ts'
import { lireFichier } from '../suivi/import.ts'
import { gazDeResultats } from './dossier.ts'
import { lireClasseurLogs } from './logs.ts'
import type { Origine, Source } from './types.ts'

export interface OptionsFichier {
  origine?: Origine
  /** Matrix known beforehand (the dossier's), else guessed from the units. */
  matrice?: Matrice | null
  /** Sampling date and regime set in the dossier, over what the report says. */
  date?: string
  regime?: 'HE' | 'BE' | null
  /** Name shown in the list of sources. */
  nom?: string
  /** First words of the summary ("Mars 2026"). */
  prefixe?: string
}

/** The model's source in a file; null when the file holds nothing the model uses. */
export async function sourceDeFichier(f: File, id: string, o: OptionsFichier = {}): Promise<Source | null> {
  const origine = o.origine ?? 'fichier'
  const nom = o.nom ?? f.name
  const avant = o.prefixe ? `${o.prefixe} · ` : ''
  const logs = lireClasseurLogs(await lireFeuilles(f, { cellDates: true }), f.name)
  if (logs) return { ...logs, id, origine, nom, resume: `${avant}${logs.resume}` }
  const fl = await lireFichier(f)
  const lot = fl.lots[0]
  if (lot && o.date) {
    lot.date = o.date
    lot.origineDate = 'saisie'
  }
  if (lot && o.regime) lot.regime = o.regime
  const unites = lot?.lecture.unites.join(' ') ?? ''
  const matrice = fl.type !== 'labo' ? 'eau' : (o.matrice ?? (/\/\s*kg/i.test(unites) ? 'sol' : /g\s*\/\s*m\s*[3³]/i.test(unites) && !/\/\s*l\b/i.test(unites) ? 'gaz' : 'eau'))
  if (fl.type === 'labo' && lot && matrice === 'sol')
    return { id, origine, nom, resume: `${avant}Résultats sur sols · ${fl.resume}`, forages: [], parametresSol: [], sols: [{ fichier: f.name, lecture: lot.lecture, date: lot.date }], eaux: null, avertissements: [] }
  if (fl.type === 'labo' && lot && matrice === 'gaz') {
    if (!/g\s*\/\s*m\s*[3³]/i.test(unites)) return null
    const g = gazDeResultats({ lecture: { ...lot.lecture, mode: 'concentration' }, infoPrincipale: { date: lot.date } }, f.name)
    return g ? { id, origine, nom, resume: `${avant}Gaz du sol · ${fl.resume}`, forages: [], parametresSol: [], sols: [], eaux: null, gaz: [g.gaz], avertissements: [] } : null
  }
  if (fl.type === 'labo' && matrice !== 'eau') return null
  return {
    id,
    origine,
    nom,
    resume: `${avant}Eaux souterraines · ${fl.resume}`,
    forages: [],
    parametresSol: [],
    sols: [],
    eaux: { lots: fl.lots, campagnes: [], releves: fl.releves, ouvrages: fl.ouvrages, corrections: null },
    avertissements: fl.avertissements,
  }
}
