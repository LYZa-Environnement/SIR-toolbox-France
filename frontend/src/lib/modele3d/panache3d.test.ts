import { describe, expect, test } from 'vitest'
import { cleOuvrage } from '../resultats/campagnes.ts'
import type { Base } from '../suivi/modele.ts'
import { assembler } from './assemblage.ts'
import { exemple } from './exemple.ts'
import { construireModele, indexBloc } from './modele.ts'
import { calculerPanache3D, DIX_FOIS, EXTRAPOLE, HORS, MARGE, panache3d, pointsEau3D, profondeurDuNom, SEUIL, type PointEau3D } from './panache3d.ts'

describe('profondeur dans le nom de l’échantillon', () => {
  test('intervalle, profondeur seule, sans parenthèses', () => {
    expect(profondeurDuNom('MW1 (15-18 m)')).toEqual({ base: 'MW1', haut: 15, bas: 18 })
    expect(profondeurDuNom('TPz2 (15)')).toEqual({ base: 'TPz2', haut: 15, bas: 15 })
    expect(profondeurDuNom('Pz3 12 à 18 m')).toEqual({ base: 'Pz3', haut: 12, bas: 18 })
    expect(profondeurDuNom('Pz3')).toBeNull()
  })
})

describe('panache en volume', () => {
  const d = assembler([exemple()])
  const m = construireModele(d, { sansGeologie: true })
  const base = d.base!
  const derniere = base.campagnes[base.campagnes.length - 1]
  const campagne = derniere.id
  const pce = base.composes.find((c) => /t[ée]trachloro/i.test(c.nom))!.cle
  const analyses = m.points.filter((p) => p.place && base.resultats.some((r) => r.ouvrage === p.cle && r.compose === pce && r.campagne === campagne))

  test('sans autre indication, chaque résultat à la crépine de son ouvrage, sous la nappe', () => {
    const { points } = pointsEau3D(m, base, [], pce, campagne)
    expect(points.length).toBeGreaterThan(2)
    expect(points.every((p) => p.origine === 'crepine' && p.zHaut > p.zBas)).toBe(true)
  })

  test('la profondeur gardée du nom l’emporte, puis la pompe de la fiche', () => {
    const [a, b] = analyses
    const { points } = pointsEau3D(
      m,
      base,
      [
        { ouvrage: a.cle, fichier: derniere.fichiers[0], date: derniere.date, origine: 'nom', haut: 6, bas: 7 },
        { ouvrage: b.cle, fichier: 'fiche.xlsx', date: derniere.date, origine: 'pompe', haut: 5, bas: 5, repere: null },
      ],
      pce,
      campagne,
    )
    expect(points.filter((p) => p.cle === a.cle).map((p) => [p.origine, p.profHaut, p.profBas])).toEqual([['nom', 6, 7]])
    const pb = points.find((p) => p.cle === b.cle)!
    expect(pb.origine).toBe('pompe')
    expect(pb.zHaut - pb.zBas).toBeCloseTo(1)
  })

  test('un autre niveau d’un ouvrage, nommé avec sa profondeur, est placé sur l’ouvrage', () => {
    const a = analyses[0]
    const nom = `${a.nom} (12-14 m)`
    const cle = cleOuvrage(nom)
    const r0 = base.resultats.find((r) => r.ouvrage === a.cle && r.compose === pce && r.campagne === campagne)!
    const b2: Base = {
      ...base,
      ouvrages: [...base.ouvrages, { ...base.ouvrages.find((o) => o.cle === a.cle)!, cle, nom }],
      resultats: [...base.resultats, { ...r0, id: `${cle}|${pce}|${campagne}`, ouvrage: cle, valeur: 3 }],
    }
    const { points } = pointsEau3D(m, b2, [], pce, campagne)
    const niveau = points.find((p) => p.nom === nom)!
    expect(niveau.cle).toBe(a.cle)
    expect([niveau.origine, niveau.profHaut, niveau.profBas]).toEqual(['nom', 12, 14])
  })

  test('estimé sur toute l’épaisseur saturée, l’au-delà des prélèvements à part', () => {
    const g = m.blocs
    // Every well sampled shallow (clean) and deep (contaminated): the plume lies at depth.
    const pts: PointEau3D[] = analyses.flatMap((p) => {
      const haut = p.zSol - 2
      const bas = Math.max(g.z0 + 2 * g.dz, p.zSol - 8)
      const mk = (z: number, valeur: number): PointEau3D => ({ cle: p.cle, nom: p.nom, x: p.x, y: p.y, zHaut: z + 0.25, zBas: z - 0.25, profHaut: p.zSol - z - 0.25, profBas: p.zSol - z + 0.25, valeur, inferieur: false, v: Math.log10(valeur), origine: 'nom' })
      return [mk(haut, 1), mk(bas, 500)]
    })
    const x = panache3d(m, pts, 10, null)
    expect(x.blocs).toBeGreaterThan(0)
    const hautMax = Math.max(...pts.map((p) => p.zHaut))
    const basMin = Math.min(...pts.map((p) => p.zBas))
    const hautMin = Math.min(...pts.map((p) => p.zHaut))
    const basMax = Math.max(...pts.map((p) => p.zBas))
    let profond = 0
    for (let k = 0; k < g.nz; k++)
      for (let j = 0; j < g.ny; j++)
        for (let i = 0; i < g.nx; i++) {
          const c = x.valeurs[indexBloc(g, i, j, k)]
          if (c === HORS) continue
          const z = g.z0 + (k + 0.5) * g.dz
          // Interpolated blocks stay between the sampled depths (with the margin).
          if (c === SEUIL || c === DIX_FOIS) expect(z).toBeLessThanOrEqual(hautMax + MARGE + 1e-9)
          if (c === SEUIL || c === DIX_FOIS) expect(z).toBeGreaterThanOrEqual(basMin - MARGE - 1e-9)
          // Extrapolated: beyond the sampled depths of the wells around, hence outside what every well sampled.
          if (c === EXTRAPOLE) expect(z > hautMin + MARGE || z < basMax - MARGE).toBe(true)
          if (z < basMin) profond++
        }
    // The deep plume is drawn, and the estimate goes below the deepest sample when the model does.
    expect(profond + x.profil.reduce((s, t) => s + t.volume10, 0)).toBeGreaterThan(0)
    expect(x.fond).not.toBeNull()
    // The profile adds up to the volumes.
    expect(x.profil.reduce((s, t) => s + t.volume, 0)).toBeCloseTo(x.volume, 6)
    expect(x.profil.reduce((s, t) => s + t.extrapole, 0)).toBeCloseTo(x.volumeExtrapole, 6)
    expect(x.profil.reduce((s, t) => s + t.prelevements, 0)).toBe(pts.length)
  })

  test('le calcul complet de l’exemple aboutit', () => {
    const x = calculerPanache3D(m, base, d.profondeursEaux, pce, campagne, 10, null)
    expect(x.points.length).toBeGreaterThan(2)
    expect(x.profil.length).toBeGreaterThan(0)
  })
})
