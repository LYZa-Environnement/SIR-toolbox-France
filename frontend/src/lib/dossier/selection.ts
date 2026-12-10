/** What « Analyser et exporter » takes from the dossier: campaigns, matrices, site data, files set aside. */
import { MATRICES, SITE, type JeuDonnees as Jeu, type Matrice } from './donnees'


export interface Selection {
  campagnes: string[] | null
  matrices: Matrice[]
  site: boolean
  exclus: string[]
}

export const SELECTION_DEFAUT: Selection = { campagnes: null, matrices: MATRICES, site: true, exclus: [] }

export function dansSelection(j: Jeu, place: Map<string, string | null>, s: Selection, toutes: string[]): boolean {
  const c = place.get(j.id) ?? null
  const campagnes = s.campagnes ?? [...toutes, '']
  if (c === SITE ? !s.site : !campagnes.includes(c ?? '')) return false
  if (j.matrice && c !== SITE && !s.matrices.includes(j.matrice)) return false
  return true
}
