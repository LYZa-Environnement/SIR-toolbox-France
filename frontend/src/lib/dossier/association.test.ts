import { describe, expect, test } from 'vitest'
import { associer, libelleProfondeur, nomAvecProfondeur, pointDe, profondeurDe, referentiel, type PointRef } from './association'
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

describe('lettre après le nom de l’ouvrage : un autre ouvrage (deep, shallow…) ou un doublon, à confirmer', () => {
  const refMW: PointRef[] = [{ nom: 'MW2', famille: 'piezometre' }]
  test('association gardée, mais pas sûre, et la lettre relevée sans l’interpréter', () => {
    expect(associer('MW2D', 'eau', refMW)).toMatchObject({ point: 'MW2', sur: false, suffixe: 'D' })
    expect(associer('MW2-D', 'eau', refMW)).toMatchObject({ point: 'MW2', sur: false, suffixe: 'D' })
    expect(associer('ERM-MW2-0,5-1-D', 'sol', [{ nom: 'MW2', famille: 'sondage' }])).toMatchObject({ point: 'MW2', sur: false, suffixe: 'D' })
    expect(associer('MW2 0,5-1 m', 'sol', [{ nom: 'MW2', famille: 'sondage' }])).toMatchObject({ point: 'MW2', sur: true })
    expect(associer('MW2', 'eau', refMW)?.suffixe).toBeUndefined()
    expect(associer('PZ3HE', 'eau', ref)?.suffixe).toBeUndefined()
  })
  test('un ouvrage MW2D connu du dossier est pris tel quel', () => {
    expect(associer('MW2D', 'eau', [...refMW, { nom: 'MW2D', famille: 'piezometre' }])).toMatchObject({ point: 'MW2D', sur: true })
    expect(associer('MW2 D', 'eau', [...refMW, { nom: 'MW2D', famille: 'piezometre' }])).toMatchObject({ point: 'MW2D' })
  })
})

describe('profondeur des échantillons sur leur ouvrage', () => {
  const p = (e: string, o: string) => {
    const r = profondeurDe(e, o)
    return r ? [r.haut, r.bas, r.reste] : null
  }
  test('les écritures usuelles', () => {
    expect(p('MW1 (4-4,5)', 'MW1')).toEqual([4, 4.5, ''])
    expect(p('MW1 0.5-1.0 m', 'MW1')).toEqual([0.5, 1, ''])
    expect(p('MW01_2-2,5', 'MW1')).toEqual([2, 2.5, ''])
    expect(p('Mw-1 (1 à 1,5 m)', 'MW1')).toEqual([1, 1.5, ''])
    expect(p('MW3 3 m', 'MW3')).toEqual([3, 3, ''])
    expect(p('MW3 (3)', 'MW3')).toEqual([3, 3, ''])
    expect(p('MW3-2,5', 'MW3')).toEqual([2.5, 2.5, ''])
    expect(p('ERM-MW2-0,5-1-D', 'MW2')).toEqual([0.5, 1, 'D'])
  })
  test('ni date, ni code du laboratoire, ni numéro d’ordre', () => {
    expect(p('MW1 10/03/2026', 'MW1')).toBeNull()
    expect(p('MW1 01/03/2026', 'MW1')).toBeNull()
    expect(p('AP20bis 980CW', 'AP20bis')).toBeNull()
    expect(p('MW1-2', 'MW1')).toBeNull()
    expect(p('MW12 (1-2)', 'MW12')).toEqual([1, 2, ''])
  })
  test('nom canonique, lu par les logs et le modèle 3D', () => {
    expect(nomAvecProfondeur('MW1', { haut: 0.5, bas: 1 })).toBe('MW1 (0,5-1)')
    expect(libelleProfondeur({ haut: 3, bas: 3 })).toBe('3 m')
  })
})
