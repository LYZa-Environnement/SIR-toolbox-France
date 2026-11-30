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
        { ouvrage: b.cle, fichier: 'fiche.xlsx', date, origine: 'pompe', haut: 5, bas: 5, repere: null },
        { ouvrage: a.cle, fichier, date, origine: 'nom', haut: 9, bas: 10, valeurs: { [pce]: { valeur: 3, inferieur: false } }, nom: `${a.nom} (9-10)` },
      ],
      pce,
      campagne,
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
