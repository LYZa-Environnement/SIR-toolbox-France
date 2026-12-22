/** Helpers and types shared by the time-series page and its components. */

import { CLASSES, fr, frPente, pTexte, type AnalyseSerie } from './analyse.ts'

export const nomFichier = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Za-z0-9 _.,()+-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 90)

export function infoSerie(s: AnalyseSerie): string {
  const d = s.derniere
  return [
    `${s.ouvrage.nom} · ${s.compose.nom}`,
    CLASSES[s.classe].libelle + (s.mk ? ` (${pTexte(s.mk.pBilateral)})` : ''),
    s.sen && s.statut === 'teste' ? `Sen ${frPente(s)}` : '',
    `${s.n} résultats, ${s.nQ} quantifiés`,
    d ? `dernier : ${d.inferieur ? '<' : ''}${fr(d.valeur)} ${s.compose.unite}${s.ratioDernier ? ` (${fr(s.ratioDernier, 2)} × la valeur de référence)` : ''}` : '',
  ]
    .filter(Boolean)
    .join('\n')
}

export type ModeVue = 'compose' | 'ouvrage' | 'serie'

export interface Selection {
  mode: ModeVue
  compose: string
  ouvrage: string
  /** Wells shown for a compound (empty: all). */
  ouvrages: string[]
  /** Compounds shown for a well (empty: the quantified ones of the family). */
  composes: string[]
}

export interface OptionsVue {
  log: 'auto' | 'lin' | 'log'
  sen: boolean
  lissage: boolean
  niveaux: boolean
  fenetreSeule: boolean
}

export const OPTIONS_VUE: OptionsVue = { log: 'auto', sen: true, lissage: false, niveaux: false, fenetreSeule: false }


/** What each section of the results shows; an empty list: everything. */
export interface Filtres {
  faits: string[]
  matrice: string[]
  /** Matrix: every quantified compound, not only those that rise, fall or exceed. */
  matriceComplete: boolean
  fiches: string[]
  tableauComposes: string[]
  tableauOuvrages: string[]
  influence: string[]
}

export const FILTRES_VIDES: Filtres = { faits: [], matrice: [], matriceComplete: false, fiches: [], tableauComposes: [], tableauOuvrages: [], influence: [] }
