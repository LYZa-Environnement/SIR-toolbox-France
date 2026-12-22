/**
 * The model's heavy calculations, run in a Web Worker (worker.ts) so that
 * the page never freezes while the geology, the kriging or the volumes are
 * computed: the same functions, called by name with their arguments
 * (structured-cloned there and back).
 */

import { analyser, REGLAGES_DEFAUT, type Classe } from '../suivi/analyse.ts'
import type { Base, Corrections } from '../suivi/modele.ts'
import { cartesPanache } from './cartes2d.ts'
import { delimitationsParCampagne, delimiterPanache } from './delimitation.ts'
import { isopiezesCarte } from '../cartographie/isopiezes.ts'
import { volumesFilieres } from './filieres.ts'
import { construireModele, enveloppeSols, evolutionPanache } from './modele.ts'
import { calculerPanache3D } from './panache3d.ts'
import { assembler, type Donnees, type PointRepere } from './assemblage.ts'
import { ouvragesConnus, placerParNom, placerSurLesPoints } from './placement.ts'
import type { Source } from './types.ts'

export interface Tendance {
  ouvrage: string
  compose: string
  classe: Classe
  /** Theil–Sen slope, in the compound's unit per year. */
  pente: number | null
  n: number
}

/**
 * The trend of every well × compound series over the whole monitoring, as
 * Suivi temporel reads it (Mann-Kendall, Sen slope, MAROS classes, default
 * settings; the comparison values entered there are kept).
 */
export function tendances(base: Base, corrections: Corrections): Tendance[] {
  if (base.campagnes.length < 2) return []
  const a = analyser(base, corrections, REGLAGES_DEFAUT)
  return a.series.map((s) => ({ ouvrage: s.ouvrage.cle, compose: s.compose.cle, classe: s.classe, pente: s.sen?.pente ?? null, n: s.n }))
}

/**
 * The sources put together, their samples on their wells first (placement.ts):
 * in the worker, as a large monitoring takes seconds to merge.
 */
export function preparerDonnees(sources: Source[], points: (PointRepere & { famille: string })[]): Donnees | null {
  if (!sources.length) return null
  const placer = placerParNom(ouvragesConnus(sources, points))
  const placees = sources.map((s) => (s.id.startsWith('dossier:jeu:') || s.origine === 'exemple' ? s : placerSurLesPoints(s, placer)))
  return assembler(placees, points)
}

export const CALCULS = { preparerDonnees, construireModele, enveloppeSols, evolutionPanache, delimiterPanache, delimitationsParCampagne, volumesFilieres, tendances, calculerPanache3D, cartesPanache, isopiezesCarte }

export type NomCalcul = keyof typeof CALCULS
