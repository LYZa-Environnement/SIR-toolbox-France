import { describe, expect, it } from 'vitest'
import { assembler } from '../modele3d/assemblage'
import { construireModele } from '../modele3d/modele'
import { bilan, blocs, cadre, echantillonsIndicateur, mailles, routesDe, seuilsProposes, volumesParTranche, zoneAuDessus } from './bilan'
import { bornesParDefaut, distribution } from './distribution'
import { exemple } from './exemple'
import { classerEchantillons } from './filieres'
import { sourceDesEchantillons } from './donnees'
import type { Lecture } from '../resultats/parse'
import type { Source } from '../modele3d/types'

describe('exemple de bout en bout', () => {
  const donnees = assembler([exemple()])
  const m = construireModele(donnees, { sansGeologie: true })
  const hct = donnees.parametresSol.find((p) => /hydrocarbures/i.test(p.nom))!
  const classements = classerEchantillons(m, donnees.parametresSol)!
  const lu = echantillonsIndicateur(m, hct, 'demi')
  const tranches = [0, 1, 2, 3]
  const ms = mailles(lu.echantillons, tranches, 'moyenne', routesDe(classements, m))
  const c = cadre(m, lu.echantillons, { portee: null, marge: null })
  const bs = blocs(ms, tranches, c, 'thiessen')
  const d = distribution(lu.echantillons.map((e) => ({ valeur: e.valeur, inferieur: e.inferieur })))!
  const b = bilan(bs, bornesParDefaut(d.min, d.max, [500]), 1.6)

  it('place les vingt sondages dans la parcelle', () => {
    expect(m.georef).toBe(true)
    expect(m.parcelles).not.toBeNull()
    expect(lu.echantillons).toHaveLength(60)
    expect(c.origine).toBe('parcelles')
  })

  it('couvre la parcelle dans chaque tranche', () => {
    // Parcel (4 × 8 + 8) × (3 × 8 + 8) = 40 × 32 = 1 280 m², three 1-m slices: 3 840 m³.
    expect(b.volume).toBeCloseTo(3840, 0)
  })

  it('classe les échantillons dans plusieurs filières', () => {
    const f = new Set(classements.map((x) => x.filiere))
    for (const attendue of ['isdi', 'isdi-plus', 'biocentre', 'thermique', 'isdnd', 'isdd'] as const) expect(f).toContain(attendue)
    expect(classements.every((x) => x.complet)).toBe(true)
  })

  it('concentre la masse dans une petite part du volume', () => {
    const s = seuilsProposes(b, 2, d.ruptures)
    const coude = s.find((x) => x.id === 'coude')!
    const z = zoneAuDessus(bs, coude.valeur, 1.6, 3, b)
    expect(z.partMasse).toBeGreaterThan(0.6)
    expect(z.partVolume).toBeLessThan(0.35)
    const v = volumesParTranche(bs, tranches, coude.valeur)
    expect(v.reduce((x, l) => x + l.volume, 0)).toBeCloseTo(z.volume, 6)
  })
})

describe('rapport du laboratoire seul', () => {
  it('fait les sondages des noms d’échantillons et les place par les points du dossier', () => {
    const p = { cle: 'p1', famille: 'Hydrocarbures', nom: 'Hydrocarbures C10-C40', cas: '', unite: 'mg/kg MS', versMicrogrammes: 1, somme: false }
    const noms = ['S1 (0-1)', 'S1 (1-2)', 'S2 (0-1)']
    const lecture: Lecture = {
      points: noms.map((nom) => ({ nom, libelles: {} })),
      parametres: { CM: [p], CC: [] },
      valeurs: { CM: Object.fromEntries(noms.map((nom, i) => [nom, { p1: { brut: String(100 * (i + 1)), valeur: 100 * (i + 1), inferieur: false } }])), CC: {} },
      coucheControle: false,
      lignesIgnorees: [],
      unites: ['mg/kg MS'],
      mode: 'tout',
    }
    const labo: Source = { id: 'labo', origine: 'fichier', nom: 'labo.xlsx', resume: '', forages: [], parametresSol: [], sols: [{ fichier: 'labo.xlsx', lecture, date: '' }], eaux: null, avertissements: [] }
    const deduite = sourceDesEchantillons([labo])!
    expect(deduite.forages.map((f) => f.nom)).toEqual(['S1', 'S2'])
    const d = assembler([deduite, labo], [
      { nom: 'S1', x93: 851200, y93: 6517400 },
      { nom: 'S02', x93: 851210, y93: 6517400 },
    ])
    const m = construireModele(d, { sansGeologie: true })
    const lu = echantillonsIndicateur(m, d.parametresSol[0], 'demi')
    expect(lu.echantillons).toHaveLength(3)
    expect(lu.sansCoordonnees).toEqual([])
    // S1 and S2 ten metres apart in Lambert 93.
    const [a, b] = ['S1', 'S2'].map((n) => lu.echantillons.find((e) => e.forage === n)!)
    expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeCloseTo(10, 6)
  })
})
