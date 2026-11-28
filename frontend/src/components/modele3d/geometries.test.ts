import { describe, expect, it } from 'vitest'
import { nouvelleGrille, remplir } from '../../lib/modele3d/interpolation.ts'
import { geometrieBatiment, solDessine } from './geometries.ts'

describe('bâtiments posés sur le sol', () => {
  // Ground sloping 10 % to the east: z = 50 + 0.1·x.
  const pente = (x: number) => 50 + 0.1 * x
  const anneau: [number, number][] = [
    [0, 0],
    [20, 0],
    [20, 10],
    [0, 10],
    [0, 0],
  ]

  it('toit au-dessus du point le plus haut, murs jusqu’au sol de chaque côté', () => {
    const exag = 3
    const g = geometrieBatiment(anneau, (x) => pente(x), 6, exag, 1)!
    // The highest ground under the footprint: its east side, 52.
    expect(g.zRef).toBeCloseTo(52)
    const pos = g.geometrie.getAttribute('position')
    const ys = Array.from({ length: pos.count }, (_, i) => pos.getY(i))
    // Roof 6 m (not exaggerated) above the anchor.
    expect(Math.max(...ys)).toBeCloseTo(6.03, 2)
    // West wall down to the ground there: (50 − 52) × 3, a little below.
    expect(Math.min(...ys)).toBeCloseTo(-6.03, 2)
    // Every wall foot at or under the ground below it (scene units around the anchor).
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i) + g.cx
      const y = pos.getY(i)
      if (y < 0) expect(y).toBeLessThanOrEqual((pente(x) - g.zRef) * exag + 1e-6)
    }
    const groupes = g.geometrie.groups
    expect(groupes).toHaveLength(2)
    expect(groupes[0].materialIndex).toBe(0)
    expect(groupes[1].materialIndex).toBe(1)
  })

  it('un creux ou une bosse à l’intérieur de l’emprise est vu', () => {
    // A hump of 3 m in the middle of the footprint, flat edges at 50: seen by the sampling, and exactly at a node of the mesh.
    const bosse = (x: number, y: number) => 50 + Math.max(0, 3 - Math.hypot(x - 10, y - 5))
    expect(geometrieBatiment(anneau, bosse, 6, 1, 1)!.zRef).toBeGreaterThan(52)
    expect(geometrieBatiment(anneau, bosse, 6, 1, 1, false, [[10, 5], [40, 5]])!.zRef).toBeCloseTo(53)
  })

  it('anneau dégénéré : rien', () => {
    expect(geometrieBatiment([[0, 0], [1, 1], [0, 0]], pente, 6, 1, 1)).toBeNull()
  })

  it('le sol dessiné suit les triangles du maillage', () => {
    const g = remplir(nouvelleGrille(0, 0, 10, 10, 2, 2), (x, y) => (x === 10 && y === 10 ? 4 : 0))
    // Only the north-east node is raised: the south-west triangle stays flat, unlike the bilinear surface.
    expect(solDessine(g, 4, 4)).toBe(0)
    expect(solDessine(g, 10, 10)).toBe(4)
    expect(solDessine(g, 7.5, 7.5)).toBeCloseTo(2)
  })
})
