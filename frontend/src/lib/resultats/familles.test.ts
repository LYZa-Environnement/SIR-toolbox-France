import { describe, expect, it } from 'vitest'
import { construireFamilles, type EntreeFamilles, type Variable } from './familles.ts'

const compose = (cle: string, libelle: string, classe: string): Variable => ({ cle, libelle, groupe: 'compose', unite: 'µg/l', log: true, classe })
const variables: Variable[] = [
  { cle: 't:orp', libelle: 'Redox', groupe: 'terrain', unite: 'mV', log: false },
  compose('pce', 'Tétrachloroéthylène', 'COHV'),
  compose('tce', 'Trichloroéthylène', 'COHV'),
  compose('cv', 'Chlorure de vinyle', 'COHV'),
  compose('b', 'Benzène', 'BTEX'),
  compose('t', 'Toluène', 'BTEX'),
]
/** Values in the order of `variables`; a negative one is below that LQ. */
const entree = (points: Record<string, number[]>): EntreeFamilles => ({
  echantillons: Object.keys(points),
  variables,
  mesures: Object.fromEntries(
    Object.entries(points).map(([e, v]) => [e, Object.fromEntries(variables.map((x, i) => [x.cle, x.groupe === 'terrain' ? { valeur: v[i], inferieur: false } : { valeur: Math.abs(v[i]), inferieur: v[i] < 0 }]))]),
  ),
})

describe('noms des familles de points', () => {
  const r = construireFamilles(
    entree({
      A1: [250, -0.5, -0.5, -0.5, -0.5, -0.5],
      A2: [240, -0.5, -0.5, -0.5, -0.5, -0.5],
      S1: [100, 900, 400, -0.5, -0.5, -0.5],
      S2: [110, 800, 500, -0.5, -0.5, -0.5],
      B1: [-150, -0.5, -0.5, -0.5, 300, 200],
      B2: [-140, -0.5, -0.5, -0.5, 250, 260],
    }),
    3,
  )!
  const nom = (e: string) => r.familles.find((f) => f.membres.includes(e))!.nom

  it('dit ce qui distingue chaque famille', () => {
    expect(nom('S1')).toMatch(/^Riche en COHV/)
    expect(nom('B1')).toBe('Riche en BTEX · eau plus réductrice')
    expect(nom('A1')).toBe('Peu ou pas de polluants quantifiés · eau plus oxydante')
  })

  it('donne des noms différents, quel que soit le nombre de familles', () => {
    for (let k = 2; k <= 5; k++) {
      const noms = construireFamilles(entree(Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`P${i}`, [100 + i, 10 ** (i % 3), 5 + i, 2, 10 ** (i % 2), 3 + i]]))), k)!.familles.map((f) => f.nom)
      expect(new Set(noms).size).toBe(noms.length)
    }
  })
})
