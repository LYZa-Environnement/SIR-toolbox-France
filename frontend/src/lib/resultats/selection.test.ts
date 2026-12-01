import { describe, expect, it } from 'vitest'
import { decrireEchantillons, FILTRES_VIDES, filtrer, ouvrageDuNom, parOuvrage, typeOuvrage } from './selection.ts'

describe('ouvrage d’un échantillon', () => {
  it.each([
    ['PZ3-HE 980CW', 'PZ3'],
    ['AP20bis 980CW', 'AP20bis'],
    ['S3 (0,5-1)', 'S3'],
    ['MW1 0.5-1.0 m', 'MW1'],
    ['Pz12', 'Pz12'],
  ])('%s → %s', (nom, ouvrage) => expect(ouvrageDuNom(nom)).toBe(ouvrage))
  it('type d’ouvrage par le préfixe', () => {
    expect(typeOuvrage('Pz3')).toBe('PZ')
    expect(typeOuvrage('AP20bis')).toBe('AP')
  })
})

describe('filtres de sortie', () => {
  const points = [
    { nom: 'S1 (0-0,5)', libelles: {}, date: '2026-03-10' },
    { nom: 'S1 (1-2)', libelles: {}, date: '2026-03-10' },
    { nom: 'S2 (3-4)', libelles: {}, date: '2026-03-11' },
    { nom: 'PZ1', libelles: {}, date: '2026-03-12' },
    { nom: 'Blanc terrain', libelles: {}, date: '2026-03-12' },
  ]
  const liste = decrireEchantillons(points, { 'Blanc terrain': { type: 'blanc-terrain', auto: true } }, { PZ1: 'aval' }, { 'S2 (3-4)': 2 })
  const noms = (f: Partial<typeof FILTRES_VIDES>) => filtrer(liste, { ...FILTRES_VIDES, ...f }).map((e) => e.nom)

  it('profondeur : l’intervalle prélevé rencontre la plage', () => {
    expect(noms({ profMin: 0.8, profMax: 3.5 })).toEqual(['S1 (1-2)', 'S2 (3-4)', 'PZ1', 'Blanc terrain'])
    expect(noms({ profMin: 0.8, profMax: 3.5, sansProfondeur: false })).toEqual(['S1 (1-2)', 'S2 (3-4)'])
  })
  it('dates, type, contrôles, dépassements, position', () => {
    expect(noms({ dates: ['2026-03-10'] })).toEqual(['S1 (0-0,5)', 'S1 (1-2)'])
    expect(noms({ types: ['PZ'] })).toEqual(['PZ1'])
    expect(noms({ controles: false })).not.toContain('Blanc terrain')
    expect(noms({ depassement: true })).toEqual(['S2 (3-4)'])
    expect(noms({ positions: ['aval'] })).toEqual(['PZ1'])
    expect(noms({ texte: 's1' })).toEqual(['S1 (0-0,5)', 'S1 (1-2)'])
  })
  it('regroupés par ouvrage, du haut vers le bas', () => {
    expect(parOuvrage(liste).map((g) => [g.ouvrage, g.echantillons.map((e) => e.nom)])).toEqual([
      ['Blanc terrain', ['Blanc terrain']],
      ['PZ1', ['PZ1']],
      ['S1', ['S1 (0-0,5)', 'S1 (1-2)']],
      ['S2', ['S2 (3-4)']],
    ])
  })
})

describe('profondeur tirée de la fiche de prélèvement', () => {
  it('quand le nom n’en donne pas', () => {
    const [a, b] = decrireEchantillons([{ nom: 'PZ1', libelles: {} }, { nom: 'S1 (1-2)', libelles: {} }], {}, {}, {}, { PZ1: { haut: 8.5, bas: 8.5, note: 'fiche : fond -1m' }, 'S1 (1-2)': { haut: 5, bas: 5, note: 'x' } })
    expect(a.profondeur).toEqual({ haut: 8.5, bas: 8.5 })
    expect(a.origineProfondeur).toMatch(/fond -1m/)
    // The name's depth comes first.
    expect(b.profondeur).toEqual({ haut: 1, bas: 2 })
    expect(b.origineProfondeur).toBe('nom')
  })
})
