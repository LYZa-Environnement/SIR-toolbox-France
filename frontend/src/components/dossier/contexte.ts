import { createContext, useContext } from 'react'
import type { PointRef } from '../../lib/dossier/association'
import type { JeuDonnees } from '../../lib/dossier/donnees'

/** What the dossier's components share: its points (with the logs' boreholes) and its datasets. */
export interface ContexteDossier {
  ref: PointRef[]
  jeux: JeuDonnees[]
}

export const Contexte = createContext<ContexteDossier>({ ref: [], jeux: [] })
export const useContexteDossier = () => useContext(Contexte)
