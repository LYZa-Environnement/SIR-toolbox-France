import { describe, expect, test } from 'vitest'
import { assembler } from './assemblage.ts'
import { exemple } from './exemple.ts'
import { avecCoupeSaisie, construireModele, couchesDuTexte, couchesValides, motCleCouche, type CoucheSaisie } from './modele.ts'

const coupe: CoucheSaisie[] = [
  { nature: 'Sable', de: 0, a: 4 },
  { nature: 'Argile', de: 4, a: 6 },
  { nature: 'Sable', de: 6, a: 14 },
]

describe('couches géologiques saisies', () => {
  test('lecture des saisies : virgule décimale, couches incomplètes écartées, du haut vers le bas', () => {
    expect(
      couchesDuTexte([
        { nature: 'Argile', de: '4', a: '6,5' },
        { nature: 'Sable', de: '0', a: '4' },
        { nature: '', de: '6,5', a: '9' },
        { nature: 'Craie', de: '9', a: '8' },
      ]),
    ).toEqual([
      { nature: 'Sable', de: 0, a: 4 },
      { nature: 'Argile', de: 4, a: 6.5 },
    ])
    expect(couchesValides([{ nature: 'x', de: Number.NaN, a: 2 }])).toEqual([])
  })

  test('une nature qui revient est une couche à part', () => {
    expect(coupe.map((_, i) => motCleCouche(coupe, i))).toEqual(['SABLE', 'ARGILE', 'SABLE (2)'])
  })

  test('donnée aux points sans log ; un log garde le sien', () => {
    const log = { nom: 'F1', cle: 'f1', x: 0, y: 0, z: 10, profondeur: 3, lithologie: [{ de: 0, a: 3, cle: 'LIMON', description: '', classe: 'silt' }], equipement: [], pid: [], observations: [], niveauEau: null, echantillons: [], date: '' }
    expect(avecCoupeSaisie(log, 'f1', 'F1', coupe)).toBe(log)
    const sans = avecCoupeSaisie(null, 'pz1', 'PZ1', coupe)!
    expect(sans.coupeSaisie).toBe(true)
    expect(sans.profondeur).toBe(14)
    expect(sans.lithologie.map((l) => [l.cle, l.classe])).toEqual([
      ['SABLE', 'sable'],
      ['ARGILE', 'argile'],
      ['SABLE (2)', 'sable'],
    ])
    expect(avecCoupeSaisie(null, 'pz1', 'PZ1', [])).toBeNull()
  })

  test('sans log, une formation par couche saisie, argile continue entre les deux sables', () => {
    const e = exemple()
    const sansLogs = { ...e, forages: e.forages.map((f) => ({ ...f, lithologie: [] })) }
    const m = construireModele(assembler([sansLogs]), { couches: coupe })
    expect(m.configFormations?.formations.map((f) => f.nom)).toEqual(['Sable', 'Argile', 'Sable'])
    const r = m.formations!
    // At a modelled node, the clay lies 4 to 6 m below the ground.
    const q = r.masque.findIndex((x) => x === 1)
    const sol = r.toits[0][q]
    expect(sol - r.toits[1][q]).toBeCloseTo(4, 1)
    expect(sol - r.murs[1][q]).toBeCloseTo(6, 1)
    expect(r.volumes[1]).toBeGreaterThan(0)
  })
})
