/**
 * Contours of the water table at one campaign for the 2D map: the 3D
 * model's own kriging (modele.ts), brought back to the map's coordinates.
 */

import type { Donnees } from '../modele3d/assemblage.ts'
import { construireModele, isolignes, nappeCampagne, niveauxIsolignes } from '../modele3d/modele.ts'

export interface Isopiezes {
  lignes: { niveau: number; segments: [number, number, number, number][] }[]
  /** Direction the water flows to (degrees from north), or null. */
  azimut: number | null
  /** Wells with a head at this campaign. */
  n: number
}

export function isopiezesCarte(d: Donnees, campagne: string): Isopiezes | null {
  if (!d.base) return null
  const m = construireModele(d, { sansGeologie: true })
  const nappe = nappeCampagne(m, d.base, campagne)
  const { x: ox, y: oy } = m.origine
  return {
    n: nappe.charges.length,
    azimut: nappe.ecoulement?.azimut ?? null,
    lignes: nappe.grille
      ? isolignes(nappe.grille, niveauxIsolignes(nappe.grille)).map((l) => ({
          niveau: l.niveau,
          segments: l.segments.map(([x1, y1, x2, y2]) => [x1 + ox, y1 + oy, x2 + ox, y2 + oy] as [number, number, number, number]),
        }))
      : [],
  }
}
