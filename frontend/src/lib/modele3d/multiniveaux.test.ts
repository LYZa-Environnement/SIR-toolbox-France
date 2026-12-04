import { describe, expect, test } from 'vitest'
import type { Lecture } from '../resultats/parse.ts'
import { preparerDonnees } from './calcul.ts'
import { exemple } from './exemple.ts'
import { construireModele, indexBloc } from './modele.ts'
import { calculerPanache3D, classeConcentration3D, EXTRAPOLE, MARGE_VERTICALE, panache3d } from './panache3d.ts'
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

  test('sur toute l’épaisseur de la nappe : au-delà des profondeurs prélevées, extrapolé et à part', () => {
    const g = m.blocs
    // Every well sampled only near the water table (2 to 3 m): the aquifer below is extrapolated.
    const pts = p.points.map((x) => {
      const sol = x.zHaut + x.profHaut
      return { ...x, zHaut: sol - 2, zBas: sol - 3, profHaut: 2, profBas: 3 }
    })
    const q = panache3d(m, pts, 10, null)
    const hautMax = Math.max(...pts.map((x) => x.zHaut)) + MARGE_VERTICALE
    const basMin = Math.min(...pts.map((x) => x.zBas)) - MARGE_VERTICALE
    const hautMin = Math.min(...pts.map((x) => x.zHaut)) + MARGE_VERTICALE
    const basMax = Math.max(...pts.map((x) => x.zBas)) - MARGE_VERTICALE
    let extrapoles = 0
    for (let k = 0; k < g.nz; k++)
      for (let j = 0; j < g.ny; j++)
        for (let i = 0; i < g.nx; i++) {
          const c = q.valeurs[indexBloc(g, i, j, k)]
          const z = g.z0 + (k + 0.5) * g.dz
          // The classes stay within the sampled depths (with the margin).
          if (c >= 1 && c <= 5) expect(z <= hautMax + 1e-9 && z >= basMin - 1e-9).toBe(true)
          if (c === EXTRAPOLE) {
            // Beyond the depths sampled by the wells around: outside what every well sampled.
            expect(z < basMax || z > hautMin).toBe(true)
            extrapoles++
          }
        }
    expect(extrapoles).toBeGreaterThan(0)
    expect(q.volumes![EXTRAPOLE]).toBeCloseTo(extrapoles * g.dx * g.dy * g.dz)
    // Not in the volume above the value, which is the interpolated one.
    expect(q.volume).toBeCloseTo(q.volumes![2] + q.volumes![3] + q.volumes![4] + q.volumes![5])
    expect(q.profondeurs).toMatchObject({ de: 2, a: 3 })
    expect(q.profondeurs!.fond).toBeGreaterThan(9)
    expect(classeConcentration3D(q, 1e6)).toBe(5)
  })
})

describe('diagnostic des prélèvements dans les blocs du panache en volume', () => {
  const date = '2027-02-10'
  const calcul = (echantillons: Record<string, number>) => {
    const d = preparerDonnees([exemple(), rapport(echantillons, date)], [])!
    const m = construireModele(d, { sansGeologie: true })
    const c = d.base!.campagnes.find((x) => x.date === date)!
    const compose = d.base!.composes.find((x) => /t[ée]trachloro/i.test(x.nom))!.cle
    return { m, p: calculerPanache3D(m, d.base!, d.profondeursEaux, compose, c.id, 10, null, 10, d.placements, d.fichesEaux) }
  }

  test('un diagnostic par prélèvement : représenté, sous le dixième, hors des parcelles', () => {
    // In the example, PZ2 and PZ5 are within the site's parcels, PZ3 and PZ4 outside (downgradient).
    const { p } = calcul({ 'PZ2 (3-4 m)': 40, 'PZ2 (6-7 m)': 900, PZ3: 120, PZ4: 60, PZ5: 0.5 })
    expect(p.diagnostic).toHaveLength(p.points.length)
    const source = p.diagnostic!.find((x) => x.valeur === 900)!
    expect(source.cause).toBe('represente')
    expect(source.classeBlocs).toBe(5)
    expect(p.diagnostic!.find((x) => x.valeur === 0.5)!.cause).toBe('sous-seuil')
    expect(p.diagnostic!.find((x) => x.valeur === 120)!.cause).toBe('hors-emprise')
  })

  test('un prélèvement plus profond que les logs : la grille et la zone saturée descendent jusqu’à lui', () => {
    const { m, p } = calcul({ 'PZ2 (3-4 m)': 40, 'PZ2 (35 m)': 900, PZ3: 15, PZ4: 60, PZ5: 2 })
    const profond = p.diagnostic!.find((x) => x.valeur === 900)!
    // The deepest log of the example is about 12 m: the blocks now reach 36 m.
    expect(profond.fondGrille).toBeGreaterThanOrEqual(35)
    expect(profond.fond!).toBeLessThan(35)
    expect(profond.cause).toBe('represente')
    expect(profond.classeBlocs).toBe(5)
    expect(m.blocs.nz).toBeLessThanOrEqual(80)
  })

  test('un intervalle à cheval sur la nappe : la donnée au milieu de sa partie saturée', () => {
    const { m } = calcul({ PZ2: 40, PZ3: 15, PZ4: 60, PZ5: 2 })
    const pz2 = m.points.find((x) => x.cle === 'PZ2')!
    const pt = { cle: 'PZ2', nom: 'PZ2', x: pz2.x, y: pz2.y, zHaut: pz2.zSol - 5, zBas: pz2.zSol - 9, profHaut: 5, profBas: 9, valeur: 5000, inferieur: false, v: Math.log10(5000), origine: 'nom' as const }
    const autres = [10, 15].map((v, i) => ({ ...pt, cle: `X${i}`, x: pz2.x + 40 * (i + 1), y: pz2.y, valeur: v, v: Math.log10(v) }))
    // Water table at 7 m below ground everywhere: the datum at 8 m, its blocks below the water table keep the measure.
    const nappe = { ...m.sol, valeurs: m.sol.valeurs.map((z) => z - 7) }
    const q = panache3d(m, [pt, ...autres], 10, nappe)
    const d = q.diagnostic![0]
    expect(d.classeBlocs).toBe(5)
    expect(d.estimation!).toBeGreaterThan(1000)
    // Near the bottom of the interval, still close to the measure (a datum at 7 m would give a few hundred).
    const bas = d.blocs.find((b) => b.prof > 8.4 && b.prof < 8.7)!
    expect(bas.estimation!).toBeGreaterThan(1000)
  })
})

describe('échelle de couleurs réglée à la main', () => {
  const date = '2027-02-10'
  const d = preparerDonnees([exemple(), rapport({ 'PZ2 (3-4 m)': 40, 'PZ2 (6-7 m)': 900, PZ3: 120, PZ4: 60, PZ5: 0.5 }, date)], [])!
  const m = construireModele(d, { sansGeologie: true })
  const c = d.base!.campagnes.find((x) => x.date === date)!
  const compose = d.base!.composes.find((x) => /t[ée]trachloro/i.test(x.nom))!.cle
  const calcul = (bornes: number[] | null) => calculerPanache3D(m, d.base!, d.profondeursEaux, compose, c.id, 10, null, 10, d.placements, d.fichesEaux, bornes)

  test('les paliers saisis font les classes, le volume au-dessus de la valeur ne change pas', () => {
    const auto = calcul(null)
    // Given out of order, with a non-positive one: kept positive and increasing.
    const p = calcul([500, 50, -1, 5])
    expect(p.bornes).toEqual([5, 50, 500])
    expect(p.source).toBeNull()
    expect(classeConcentration3D(p, 4)).toBe(0)
    expect(classeConcentration3D(p, 5)).toBe(1)
    expect(classeConcentration3D(p, 499)).toBe(2)
    expect(classeConcentration3D(p, 900)).toBe(3)
    expect(p.volumes![4]).toBe(0)
    expect(p.volumes![5]).toBe(0)
    expect(p.volumes![3]).toBeGreaterThan(0)
    expect(p.volume).toBeCloseTo(auto.volume)
    // Every block of class 3 is estimated at 500 or more: the diagnostic of the 900 says so.
    expect(p.diagnostic!.find((x) => x.valeur === 900)!.classeBlocs).toBe(3)
  })

  test('partir de la valeur de comparaison : les classes par défaut', async () => {
    const { paliersDepuisValeur, paliersDepuisDonnees } = await import('./panache3d.ts')
    expect(paliersDepuisValeur(10, 300).map((x) => x.min)).toEqual([1, 10, 100, 1000, 10000])
    expect(paliersDepuisValeur(10, 5000).map((x) => x.min)).toEqual([1, 10, 100, 1000, 5000])
    const sans = paliersDepuisDonnees(1, 1e5).map((x) => x.min)
    expect(sans).toEqual([1, 10, 100, 1000, 10000])
  })

  test('nappe et ouvrages colorés par les paliers', async () => {
    const { couleurValeur, COULEUR_SOUS_PALIERS, COULEUR_NQ } = await import('./couleurs.ts')
    const e = { reference: 10, lineaire: false, min: 1, max: 100, paliers: [{ min: 5, couleur: '#111111' }, { min: 50, couleur: '#222222' }] }
    expect(couleurValeur(2, false, e)).toBe(COULEUR_SOUS_PALIERS)
    expect(couleurValeur(5, false, e)).toBe('#111111')
    expect(couleurValeur(80, false, e)).toBe('#222222')
    expect(couleurValeur(80, true, e)).toBe(COULEUR_NQ)
  })
})
