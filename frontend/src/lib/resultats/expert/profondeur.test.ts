import { describe, expect, test } from 'vitest'
import { lireProfondeur } from './profondeur.ts'

describe('profondeur dans le nom des échantillons de sol', () => {
  test('avec ou sans parenthèses', () => {
    expect(lireProfondeur('MW6 (4-4,5)')).toMatchObject({ sondage: 'MW6', haut: 4, bas: 4.5 })
    expect(lireProfondeur('T2 (2 m)')).toMatchObject({ sondage: 'T2', haut: 2, bas: 2 })
    expect(lireProfondeur('MW1 0.5-1.0 m')).toMatchObject({ sondage: 'MW1', haut: 0.5, bas: 1 })
    expect(lireProfondeur('MW1_2-2,5')).toMatchObject({ sondage: 'MW1', haut: 2, bas: 2.5 })
    expect(lireProfondeur('S3-0,5-1')).toMatchObject({ sondage: 'S3', haut: 0.5, bas: 1 })
  })
  test('ni date ni numéro', () => {
    expect(lireProfondeur('MW1 10/03/2026')).toBeNull()
    expect(lireProfondeur('MW1-2')).toBeNull()
    expect(lireProfondeur('Blanc terrain')).toBeNull()
  })
})
