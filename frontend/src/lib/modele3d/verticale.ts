/**
 * How the model's heights are read: as elevations (m NGF) or as depths below
 * the ground at the same place. The model itself is built in elevations; the
 * choice changes what the scales, the cards, the tables and the tooltips
 * say. A model with no elevation anywhere (`relatif`) is read in depths
 * whatever the choice.
 */

import { fr, frM } from './format.ts'

export type Verticale = 'ngf' | 'profondeur'

export const LIBELLES_VERTICALE: Record<Verticale, string> = {
  ngf: 'Cote NGF',
  profondeur: 'Profondeur sous le sol',
}

/** « 3,2 m sous le sol », « 0,4 m au-dessus du sol ». */
export function profondeurTexte(d: number): string {
  return d >= -0.005 ? `${frM(Math.max(0, d))} sous le sol` : `${frM(-d)} au-dessus du sol`
}

/**
 * An elevation `z` where the ground stands at `sol`, read as chosen:
 * « 154,2 m NGF » or « 3,2 m sous le sol »; with `avecAutre`, the other
 * reading follows in brackets.
 */
export function cote(m: { relatif: boolean }, mode: Verticale, z: number, sol: number, avecAutre = false): string {
  const prof = profondeurTexte(sol - z)
  if (m.relatif) return prof
  const ngf = `${fr(z)} m NGF`
  if (mode === 'profondeur') return avecAutre ? `${prof} (${ngf})` : prof
  return avecAutre ? `${ngf} (${prof})` : ngf
}

/**
 * Elevation ticks of the frame: round values of the elevation, or of the
 * depth below the ground at the edge where they stand (`sol`), between the
 * base and the top of the model. Each tick: its elevation and its label.
 */
export function graduations(m: { relatif: boolean }, mode: Verticale, zmin: number, zmax: number, sol: number, pas: number): { z: number; texte: string }[] {
  const out: { z: number; texte: string }[] = []
  if (!(pas > 0)) return out
  if (mode === 'profondeur' || m.relatif) {
    for (let d = Math.ceil((sol - zmax) / pas) * pas; sol - d >= zmin - 1e-6; d += pas) {
      const z = sol - d
      if (z > zmax + 1e-6) continue
      const v = Math.abs(d) < 1e-9 ? 0 : d
      out.push({ z, texte: v === 0 ? '0 m (sol)' : v > 0 ? `${fr(v)} m` : `+${fr(-v)} m` })
    }
    return out
  }
  for (let z = Math.ceil(zmin / pas) * pas; z <= zmax + 1e-6; z += pas) out.push({ z, texte: `${fr(z)} m NGF` })
  return out
}
