import { describe, expect, test } from 'vitest'
import { assembler } from './assemblage.ts'
import { exemple } from './exemple.ts'
import { construireModele } from './modele.ts'
import { calculerPanache3D, pointsEau3D } from './panache3d.ts'

describe('panache en profondeur', () => {
  const d = assembler([exemple()])
  const m = construireModele(d, { sansGeologie: true })
  const base = d.base!
  const campagne = base.campagnes[base.campagnes.length - 1].id
  const pce = base.composes.find((c) => /t[ée]trachloro/i.test(c.nom))!.cle

  test('sans autre indication, chaque résultat à la crépine de son ouvrage, sous la nappe', () => {
    const { points } = pointsEau3D(m, base, [], pce, campagne)
    expect(points.length).toBeGreaterThan(2)
    expect(points.every((p) => p.origine === 'crepine' && p.zHaut > p.zBas)).toBe(true)
  })

  test('la profondeur du nom de l’échantillon l’emporte, puis la pompe de la fiche', () => {
    const fichier = base.campagnes[base.campagnes.length - 1].fichiers[0]
    const [a, b] = m.points.filter((p) => base.resultats.some((r) => r.ouvrage === p.cle && r.compose === pce && r.campagne === campagne))
    const date = base.campagnes[base.campagnes.length - 1].date
    const { points } = pointsEau3D(
      m,
      base,
      [
        { ouvrage: a.cle, fichier, date, origine: 'nom', haut: 6, bas: 7 },
        { ouvrage: a.cle, fichier, date, origine: 'nom', haut: 9, bas: 10, valeurs: { [pce]: { valeur: 3, inferieur: false } }, nom: `${a.nom} (9-10)` },
      ],
      pce,
      campagne,
      [],
      [{ ouvrage: b.cle, fichier: 'fiche.xlsx', date, repere: null, pompe: { haut: 5, bas: 5 }, crepine: null }],
    )
    const pa = points.filter((p) => p.cle === a.cle)
    expect(pa.map((p) => [p.origine, p.profHaut, p.profBas])).toEqual([
      ['nom', 6, 7],
      ['nom', 9, 10],
    ])
    const pb = points.find((p) => p.cle === b.cle)!
    expect(pb.origine).toBe('pompe')
    expect(pb.zHaut - pb.zBas).toBeCloseTo(1)
  })

  test('le panache occupe des blocs de la zone saturée, à la profondeur des prélèvements', () => {
    const p = calculerPanache3D(m, base, [], pce, campagne, 10, null)
    expect(p.blocs).toBeGreaterThan(0)
    expect(p.volume).toBeGreaterThan(0)
    const g = m.blocs
    const hauts = p.points.map((x) => x.zHaut)
    let zMax = -Infinity
    for (let k = 0; k < g.nz; k++) for (let j = 0; j < g.ny; j++) for (let i = 0; i < g.nx; i++) if (p.valeurs[(k * g.ny + j) * g.nx + i]) zMax = Math.max(zMax, g.z0 + (k + 0.5) * g.dz)
    // Never above the highest sampled depth plus the vertical reach.
    expect(zMax).toBeLessThanOrEqual(Math.max(...hauts) + 3 + g.dz)
  })
})

describe('bilan des échantillons du panache en volume', () => {
  const d = assembler([exemple()])
  const m = construireModele(d, { sansGeologie: true })
  const base = d.base!
  const c = base.campagnes[base.campagnes.length - 1]
  const pce = base.composes.find((x) => /t[ée]trachloro/i.test(x.nom))!.cle

  test('chaque résultat : utilisé, ou pourquoi pas', () => {
    const [a, b] = m.points.filter((p) => base.resultats.some((r) => r.ouvrage === p.cle && r.compose === pce && r.campagne === c.id))
    const m2 = { ...m, points: m.points.filter((p) => p.cle !== a.cle).map((p) => (p.cle === b.cle ? { ...p, place: false } : p)) }
    const placements = [{ fichier: c.fichiers[0], matrice: 'eau' as const, echantillon: 'PZ3 bis', ouvrage: 'PZ3', statut: 'doublon' as const, motif: 'même ouvrage' }]
    const { bilan, points } = pointsEau3D(m2, base, [], pce, c.id, placements)
    const statut = (o: string) => bilan.find((l) => l.ouvrage === o)?.statut
    expect(statut(a.nom)).toBe('hors-modele')
    expect(statut(b.nom)).toBe('sans-coordonnees')
    expect(bilan.filter((l) => l.statut === 'utilise').length).toBe(points.length)
    expect(bilan.find((l) => l.echantillon === 'PZ3 bis')?.statut).toBe('doublon')
  })

  test('les campagnes où le composé est analysé sont données', () => {
    const p = calculerPanache3D(m, base, [], pce, c.id, 10, null)
    expect(p.campagnesAnalysees).toContain(c.id)
    expect(p.bilan?.length).toBeGreaterThan(2)
  })
})

describe('profondeur tirée des fiches de prélèvement', () => {
  const d = assembler([exemple()])
  const m = construireModele(d, { sansGeologie: true })
  const base = d.base!
  const c = base.campagnes[base.campagnes.length - 1]
  const pce = base.composes.find((x) => /t[ée]trachloro/i.test(x.nom))!.cle
  const [a] = m.points.filter((p) => p.crepine && base.resultats.some((r) => r.ouvrage === p.cle && r.compose === pce && r.campagne === c.id))
  const ligneDe = (b: ReturnType<typeof pointsEau3D>['bilan']) => b.find((l) => l.ouvrage === a.nom)!

  test('la crépine de la fiche passe avant celle du log', () => {
    const { points } = pointsEau3D(m, base, [], pce, c.id, [], [{ ouvrage: a.cle, fichier: 'f.xlsx', date: c.date, repere: a.zSol, pompe: null, crepine: { haut: 4, bas: 6 } }])
    const p = points.find((x) => x.cle === a.cle)!
    expect(p.origine).toBe('crepine-fiche')
    expect(p.profBas).toBeCloseTo(6)
  })

  test('la fiche lue est décrite ; une pompe hors de la crépine est signalée', () => {
    const { bilan } = pointsEau3D(m, base, [], pce, c.id, [], [{ ouvrage: a.cle, fichier: 'f.xlsx', date: c.date, repere: a.zSol, pompe: { haut: 30, bas: 30 }, crepine: null }])
    const l = ligneDe(bilan)
    expect(l.detail).toMatch(/profondeur de prélèvement de la fiche/)
    expect(l.fiche).toMatch(/prélèvement à 30 m/)
    expect(l.alerte).toMatch(/hors de la crépine/)
  })

  test('sans fiche, le bilan le dit', () => {
    expect(ligneDe(pointsEau3D(m, base, [], pce, c.id).bilan).fiche).toMatch(/aucune fiche/)
  })

  test('« fond - 1 m » sans profondeur d’ouvrage sur la fiche : la profondeur du log moins 1 m', () => {
    const b = m.points.find((p) => p.forage?.profondeur && base.resultats.some((r) => r.ouvrage === p.cle && r.compose === pce && r.campagne === c.id))!
    const { points } = pointsEau3D(m, base, [], pce, c.id, [], [{ ouvrage: b.cle, fichier: 'f.xlsx', date: c.date, repere: null, pompe: null, crepine: null, sousFond: 1, note: 'fond -1m' }])
    const p = points.find((x) => x.cle === b.cle)!
    expect(p.origine).toBe('pompe')
    expect((p.profHaut + p.profBas) / 2).toBeCloseTo(b.forage!.profondeur - 1)
  })

  test('le nom et la fiche en désaccord sont signalés', () => {
    const { bilan } = pointsEau3D(m, base, [{ ouvrage: a.cle, fichier: c.fichiers[0], date: c.date, origine: 'nom', haut: 3, bas: 4 }], pce, c.id, [], [
      { ouvrage: a.cle, fichier: 'f.xlsx', date: c.date, repere: a.zSol, pompe: { haut: 8, bas: 8 }, crepine: null },
    ])
    expect(ligneDe(bilan).alerte).toMatch(/le nom donne de 3 à 4 m, la fiche/)
  })
})

describe('krigeage dual', () => {
  test('même estimation que le krigeage classique', async () => {
    const { ajusterVariogramme, krigeurAvec } = await import('./krigeage.ts')
    const pts = [
      { x: 0, y: 0, z: 0, v: 1 },
      { x: 30, y: 5, z: -2, v: 2.5 },
      { x: 12, y: 40, z: -4, v: 0.3 },
      { x: 50, y: 50, z: -1, v: 1.7 },
      { x: 25, y: 20, z: -6, v: 2.1 },
    ]
    const dist = (a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }) => Math.hypot(a.x - b.x, a.y - b.y, 10 * (a.z - b.z))
    const vg = ajusterVariogramme(pts, dist)
    const k = krigeurAvec(pts, vg, dist)!
    // Estimate at a point through the classic system, compared with the dual form used by the plume.
    const classique = k({ x: 20, y: 25, z: -3, v: 0 }).v
    const { inverser, gamma } = await import('./krigeage.ts')
    const n = pts.length
    const K = Array.from({ length: n + 1 }, (_, i) => Array.from({ length: n + 1 }, (_, j) => (i === n || j === n ? (i === n && j === n ? 0 : 1) : gamma(vg, dist(pts[i], pts[j])))))
    const Ki = inverser(K)!
    const b = [...pts.map((p) => p.v), 0]
    const w = Ki.map((l) => l.reduce((a, x, j) => a + x * b[j], 0))
    const duale = w[n] + pts.reduce((a, p, i) => a + w[i] * gamma(vg, dist(p, { x: 20, y: 25, z: -3 })), 0)
    expect(duale).toBeCloseTo(classique, 9)
  })
})
