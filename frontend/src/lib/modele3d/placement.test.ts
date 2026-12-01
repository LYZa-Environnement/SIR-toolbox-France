import { describe, expect, test } from 'vitest'
import type { Lecture } from '../resultats/parse.ts'
import { ouvragesConnus, placerParNom, placerSurLesPoints, type Placer } from './placement.ts'
import type { Source } from './types.ts'

function lecture(noms: string[]): Lecture {
  const p = { cle: 'pce', famille: 'COHV', nom: 'PCE', cas: '127-18-4', unite: 'µg/l', versMicrogrammes: 1, somme: false }
  return {
    points: noms.map((nom) => ({ nom, libelles: {} })),
    parametres: { CM: [p], CC: [] },
    valeurs: { CM: Object.fromEntries(noms.map((n, i) => [n, { pce: { brut: String(i + 1), valeur: i + 1, inferieur: false } }])), CC: {} },
    coucheControle: false,
    lignesIgnorees: [],
    unites: ['µg/l'],
    mode: 'tout',
  }
}

const eaux = (noms: string[]): Source => ({
  id: 'f',
  origine: 'fichier',
  nom: 'f',
  resume: '',
  forages: [],
  parametresSol: [],
  sols: [],
  eaux: { lots: [{ id: 'l', fichier: 'f', lecture: lecture(noms), date: '2026-03-10', origineDate: 'rapport', libelle: '', regime: null }], campagnes: [], releves: [], ouvrages: [], corrections: null },
  avertissements: [],
})

describe('échantillons placés sur leurs ouvrages avant le modèle 3D', () => {
  const ref = [
    { nom: 'PZ1', famille: 'piezometre' },
    { nom: 'PZ3', famille: 'piezometre' },
  ]
  test('le nom de l’ouvrage, un seul échantillon par ouvrage, les autres écartés et signalés', () => {
    const s = placerSurLesPoints(eaux(['PZ3-HE 980CW', 'PZ3', 'ERM_PZ01', 'PZ9', 'Blanc terrain']), placerParNom(ref))
    const l = s.eaux!.lots[0].lecture
    expect(l.points.map((p) => p.nom)).toEqual(['PZ3', 'PZ1'])
    // "PZ3" itself is kept, the other sample of PZ3 set aside.
    expect(l.valeurs.CM.PZ3.pce.valeur).toBe(2)
    expect(s.avertissements[0]).toMatch(/3 échantillons non placés/)
    expect(s.avertissements[0]).toMatch(/PZ3-HE 980CW \(même ouvrage/)
  })

  test('la correction de l’utilisateur l’emporte ; un échantillon laissé sans ouvrage est écarté', () => {
    const placer: Placer = (n) => (n === 'PZ9' ? { ouvrage: 'PZ1' } : n === 'Blanc' ? { ecarte: 'laissé sans ouvrage' } : null)
    const l = placerSurLesPoints(eaux(['PZ9', 'Blanc']), placer).eaux!.lots[0].lecture
    expect(l.points.map((p) => p.nom)).toEqual(['PZ1'])
  })

  test('les forages des logs sont des ouvrages connus', () => {
    const s = { ...eaux([]), forages: [{ nom: 'MW1', cle: 'MW1', x: 0, y: 0, z: 0, profondeur: 5, lithologie: [], equipement: [{ de: 1, a: 4, element: 'CREPINE' }], pid: [], observations: [], niveauEau: null, echantillons: [], date: '' }] }
    expect(ouvragesConnus([s], [])).toEqual([{ nom: 'MW1', famille: 'piezometre' }])
  })
})

describe('relevé de la mise en place des échantillons', () => {
  test('chaque échantillon : ouvrage retenu ou motif de l’écart', () => {
    const ref = [{ nom: 'PZ3', famille: 'piezometre' }]
    const s = placerSurLesPoints(eaux(['PZ3-HE 980CW', 'PZ3', 'Blanc terrain']), placerParNom(ref))
    const parNom = Object.fromEntries((s.placements ?? []).map((p) => [p.echantillon, p]))
    expect(parNom.PZ3).toMatchObject({ statut: 'place', ouvrage: 'PZ3', fichier: 'f', matrice: 'eau' })
    expect(parNom['PZ3-HE 980CW']).toMatchObject({ statut: 'doublon', ouvrage: 'PZ3' })
    expect(parNom['Blanc terrain']).toMatchObject({ statut: 'ecarte', ouvrage: null })
  })
})
