import { describe, expect, test } from 'vitest'
import type { Lecture } from '../resultats/parse.ts'
import { preparerDonnees } from './calcul.ts'
import { exemple } from './exemple.ts'
import { construireModele } from './modele.ts'
import { calculerPanache3D, classeConcentration3D } from './panache3d.ts'
import type { Source } from './types.ts'

/** A lab report of one campaign: a well sampled at three depths, and two other wells. */
function rapport(echantillons: Record<string, number>, date: string): Source {
  const p = { cle: 'pce', famille: 'COHV', nom: 'Tétrachloroéthylène', cas: '127-18-4', unite: 'µg/l', versMicrogrammes: 1, somme: false }
  const lecture: Lecture = {
    points: Object.keys(echantillons).map((nom) => ({ nom, libelles: {} })),
    parametres: { CM: [p], CC: [] },
    valeurs: { CM: Object.fromEntries(Object.entries(echantillons).map(([n, v]) => [n, { pce: { brut: String(v), valeur: v, inferieur: false } }])), CC: {} },
    coucheControle: false,
    lignesIgnorees: [],
    unites: ['µg/l'],
    mode: 'tout',
  }
  return {
    id: 'fichier:multi',
    origine: 'fichier',
    nom: 'multi',
    resume: '',
    forages: [],
    parametresSol: [],
    sols: [],
    eaux: { lots: [{ id: 'l', fichier: 'multi.xlsx', lecture, date, origineDate: 'rapport', libelle: '', regime: null }], campagnes: [], releves: [], ouvrages: [], corrections: null },
    avertissements: [],
  }
}

describe('ouvrage prélevé à plusieurs profondeurs, jusqu’au panache en volume', () => {
  const date = '2027-02-10'
  const d = preparerDonnees([exemple(), rapport({ 'PZ3 (3-4 m)': 40, 'PZ3 (6-7 m)': 900, 'PZ3 (9-10 m)': 120, PZ2: 15, PZ4: 60, PZ5: 2 }, date)], [])!
  const m = construireModele(d, { sansGeologie: true })
  const base = d.base!
  const campagne = base.campagnes.find((c) => c.date === date)!
  const compose = base.composes.find((c) => /t[ée]trachloro/i.test(c.nom))!.cle

  test('le suivi garde un échantillon par ouvrage, les autres profondeurs vont au panache en volume', () => {
    expect(campagne).toBeTruthy()
    expect(base.resultats.filter((r) => r.campagne === campagne.id && r.compose === compose && r.ouvrage === 'PZ3')).toHaveLength(1)
    expect(d.profondeursEaux.filter((x) => x.ouvrage === 'PZ3' && x.valeurs)).toHaveLength(2)
  })

  test('chaque profondeur à sa place dans le panache en volume, avec sa concentration', () => {
    const p = calculerPanache3D(m, base, d.profondeursEaux, compose, campagne.id, 10, null, 10, d.placements, d.fichesEaux)
    const pz3 = p.points.filter((x) => x.cle === 'PZ3').map((x) => [x.profHaut, x.profBas, x.valeur]).sort((a, b) => a[0] - b[0])
    expect(pz3).toEqual([
      [3, 4, 40],
      [6, 7, 900],
      [9, 10, 120],
    ])
    expect(p.bilan!.filter((l) => l.ouvrage === 'PZ3' && l.statut === 'utilise')).toHaveLength(3)
  })
})

describe('écritures courantes de la profondeur dans le nom', () => {
  const date = '2027-02-10'
  test.each([
    [['PZ3-3-4', 'PZ3-6-7', 'PZ3-9-10']],
    [['ERM-PZ3-3,0-4,0', 'ERM-PZ3-6,0-7,0', 'ERM-PZ3-9,0-10,0']],
    [['PZ3_3-4m', 'PZ3_6-7m', 'PZ3_9-10m']],
    [['PZ3 3m', 'PZ3 6m', 'PZ3 9m']],
    [['PZ3 (3 m)', 'PZ3 (6 m)', 'PZ3 (9 m)']],
    [['PZ3 - 3,5 m', 'PZ3 - 6,5 m', 'PZ3 - 9,5 m']],
    [['PZ3', 'PZ3 (6-7)', 'PZ3 (9-10)']],
  ])('%j', (noms) => {
    const valeurs = Object.fromEntries(noms.map((n, i) => [n, [40, 900, 120][i]]))
    const d = preparerDonnees([exemple(), rapport({ ...valeurs, PZ2: 15, PZ4: 60, PZ5: 2 }, date)], [])!
    const m = construireModele(d, { sansGeologie: true })
    const base = d.base!
    const c = base.campagnes.find((x) => x.date === date)!
    const compose = base.composes.find((x) => /t[ée]trachloro/i.test(x.nom))!.cle
    const p = calculerPanache3D(m, base, d.profondeursEaux, compose, c.id, 10, null, 10, d.placements, d.fichesEaux)
    const pz3 = p.points.filter((x) => x.cle === 'PZ3')
    expect(pz3.map((x) => x.valeur).sort((a, b) => a - b)).toEqual([40, 120, 900])
    expect(new Set(pz3.map((x) => Math.round(x.profHaut))).size).toBe(3)
  })
})

describe('classes de couleur du panache en volume', () => {
  const date = '2027-02-10'
  const d = preparerDonnees([exemple(), rapport({ 'PZ3 (3-4 m)': 40, 'PZ3 (6-7 m)': 900, 'PZ3 (9-10 m)': 120, PZ2: 15, PZ4: 60, PZ5: 2 }, date)], [])!
  const m = construireModele(d, { sansGeologie: true })
  const base = d.base!
  const c = base.campagnes.find((x) => x.date === date)!
  const compose = base.composes.find((x) => /t[ée]trachloro/i.test(x.nom))!.cle
  const p = calculerPanache3D(m, base, d.profondeursEaux, compose, c.id, 10, null, 10, d.placements, d.fichesEaux)

  test('de l’étendue élargie à la source potentielle', () => {
    expect(p.source).toMatchObject({ max: 900, ouvrage: 'PZ3', profondeur: '6–7 m' })
    // Within a third of the highest estimate, never below the threshold.
    expect(p.source!.seuil).toBeGreaterThanOrEqual(10)
    expect(p.source!.seuil).toBeLessThanOrEqual(900)
    expect(classeConcentration3D(p, 2)).toBe(1)
    expect(classeConcentration3D(p, 15)).toBe(p.source!.seuil <= 15 ? 5 : 2)
    expect(classeConcentration3D(p, 900)).toBe(5)
    expect(classeConcentration3D(p, 0.5)).toBe(0)
  })

  test('l’étendue élargie dépasse le panache au-dessus de la valeur ; la source est plus petite', () => {
    // Low results around: the widest extent shows where the contamination fades out.
    const d2 = preparerDonnees([exemple(), rapport({ 'PZ3 (3-4 m)': 40, 'PZ3 (6-7 m)': 900, 'PZ3 (9-10 m)': 120, PZ2: 3, PZ4: 2, PZ5: 1.5, PZ1: 0.8 }, date)], [])!
    const m2 = construireModele(d2, { sansGeologie: true })
    const c2 = d2.base!.campagnes.find((x) => x.date === date)!
    const p2 = calculerPanache3D(m2, d2.base!, d2.profondeursEaux, compose, c2.id, 10, null, 10, d2.placements, d2.fichesEaux)
    expect(p2.volumes![1]).toBeGreaterThan(0)
    const v = p.volumes!
    expect(v[5]).toBeGreaterThan(0)
    const auDessus = v[2] + v[3] + v[4] + v[5]
    expect(auDessus).toBeCloseTo(p.volume)
    expect(v[5]).toBeLessThan(auDessus)
  })
})
