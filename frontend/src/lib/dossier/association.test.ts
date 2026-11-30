import { describe, expect, test } from 'vitest'
import { associer, pointDe, referentiel, type PointRef } from './association'
import type { JeuDonnees } from './donnees'

const ref: PointRef[] = [
  { nom: 'PZ1', famille: 'piezometre' },
  { nom: 'PZ3', famille: 'piezometre' },
  { nom: 'PZ31', famille: 'piezometre' },
  { nom: 'S3', famille: 'sondage' },
  { nom: 'S30', famille: 'sondage' },
  { nom: 'PA2', famille: 'gaz-sol' },
  { nom: 'AI1', famille: 'air' },
  { nom: 'AP20', famille: 'autre' },
  { nom: 'AP20bis', famille: 'autre' },
]
const point = (e: string, m: Parameters<typeof associer>[1]) => associer(e, m, ref)?.point ?? null

describe('association des échantillons aux points', () => {
  test('le nom du point dans le nom de l’échantillon, quelle que soit l’écriture', () => {
    expect(point('PZ3-HE', 'eau')).toBe('PZ3')
    expect(point('ERM_PZ03_260310', 'eau')).toBe('PZ3')
    expect(point('Pz 01', 'eau')).toBe('PZ1')
    expect(point('PZ3HE', 'eau')).toBe('PZ3')
    expect(point('PZ31', 'eau')).toBe('PZ31')
    expect(point('PA2 CM', 'gaz')).toBe('PA2')
    expect(point('AI1-RDC', 'air')).toBe('AI1')
  })

  test('« AP20bis 980CW » va à AP20bis, pas à AP20', () => {
    expect(point('AP20bis 980CW', null)).toBe('AP20bis')
    expect(point('AP20 bis', null)).toBe('AP20bis')
    expect(point('AP20-980CW', null)).toBe('AP20')
  })

  test('échantillons de sol : le sondage, sans prendre la profondeur pour un autre point', () => {
    expect(point('S3-0,5-1', 'sol')).toBe('S3')
    expect(point('S3 (0-1 m)', 'sol')).toBe('S3')
    expect(point('S30 (1-2)', 'sol')).toBe('S30')
  })

  test('la famille attendue par la matrice l’emporte ; sinon association à vérifier', () => {
    const r = [...ref, { nom: 'X1', famille: 'piezometre' }, { nom: 'X1A', famille: 'air' }]
    expect(associer('X1A', 'air', r)?.point).toBe('X1A')
    expect(associer('PZ3', 'air', ref)).toMatchObject({ point: 'PZ3', sur: false })
    expect(associer('PZ3', 'eau', ref)).toMatchObject({ point: 'PZ3', sur: true })
    expect(associer('Blanc terrain', 'eau', ref)).toBeNull()
  })

  test('le choix de l’utilisateur prime ; les forages des logs complètent les points', () => {
    const j = { matrice: 'eau' as const, associations: { 'PZ3-D': 'PZ1', Blanc: '' } }
    expect(pointDe(j, 'PZ3-D', ref)).toBe('PZ1')
    expect(pointDe(j, 'Blanc', ref)).toBeNull()
    const logs = { type: 'logs', ouvrages: ['S12', 'PZ7'], typesOuvrages: { PZ7: 'piezometre' } } as unknown as JeuDonnees
    expect(referentiel([{ nom: 'S12', famille: 'sondage' }], [logs]).map((p) => `${p.nom}:${p.famille}`)).toEqual(['S12:sondage', 'PZ7:piezometre'])
  })
})
