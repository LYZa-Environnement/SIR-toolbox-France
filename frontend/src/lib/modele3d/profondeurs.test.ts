import { describe, expect, test } from 'vitest'
import type { Lecture } from '../resultats/parse.ts'
import { assembler } from './assemblage.ts'
import type { Source } from './types.ts'

// Soil results of three samples of well MW1 at three depths, and one of MW2 named only by the log.
function lecture(noms: string[]): Lecture {
  const p = { cle: 'pb', famille: 'Métaux', nom: 'Plomb', cas: '7439-92-1', unite: 'mg/kg MS', versMicrogrammes: 1000, somme: false }
  return {
    points: noms.map((nom) => ({ nom, libelles: {} })),
    parametres: { CM: [p], CC: [] },
    valeurs: { CM: Object.fromEntries(noms.map((n, i) => [n, { pb: { brut: String(10 * (i + 1)), valeur: 10 * (i + 1), inferieur: false } }])), CC: {} },
    coucheControle: false,
    lignesIgnorees: [],
    unites: ['mg/kg MS'],
    mode: 'tout',
  }
}

const source = (sols: Source['sols'], forages: Source['forages'] = []): Source => ({ id: 's', origine: 'fichier', nom: 's', resume: '', forages, parametresSol: [], sols, eaux: null, avertissements: [] })

describe('échantillons de sol à plusieurs profondeurs d’un même ouvrage', () => {
  test('chacun placé à sa profondeur, sur le piézomètre des points du dossier quand il n’a pas de log', () => {
    const d = assembler([source([{ fichier: 'r.xlsx', date: '2026-03-02', lecture: lecture(['MW1 (0,5-1)', 'MW1 (3-3,5)', 'MW1 (6)']) }])], [{ nom: 'MW1', x93: 652300, y93: 6862400, altitude: 40 }])
    const mw1 = d.forages.find((f) => f.nom === 'MW1')!
    expect(mw1.x).toBe(652300)
    expect(mw1.echantillons.map((e) => [e.de, e.a])).toEqual([
      [0.5, 1],
      [3, 3.5],
      [6, 6],
    ])
    expect(mw1.profondeur).toBe(6)
    expect(Object.values(mw1.echantillons[1].resultats)[0]?.valeur).toBe(20)
  })

  test('un échantillon sans profondeur dans son nom prend celle de l’onglet Samples du log', () => {
    const forage = { nom: 'MW2', cle: 'MW2', x: 1, y: 2, z: 3, profondeur: 8, lithologie: [], equipement: [], pid: [], observations: [], niveauEau: null, date: '', echantillons: [{ id: 'API-MW2-SO-A', de: 1.5, a: 2, date: '', resultats: {} }] }
    const d = assembler([source([{ fichier: 'r.xlsx', date: '', lecture: lecture(['API-MW2-SO-A']) }], [forage])])
    const mw2 = d.forages.find((f) => f.nom === 'MW2')!
    expect(mw2.echantillons).toHaveLength(1)
    expect(mw2.echantillons[0]).toMatchObject({ de: 1.5, a: 2 })
    expect(Object.keys(mw2.echantillons[0].resultats)).toHaveLength(1)
  })
})
