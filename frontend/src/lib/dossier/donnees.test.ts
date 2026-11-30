import { describe, expect, test } from 'vitest'
import { campagneDe, famillesDe, libelleCampagne, matriceDuRapport, periode, ranger, SITE, type JeuDonnees } from './donnees'

const trace = { le: '2026-03-20T10:00:00Z', par: 'CL' }
let n = 0
function jeu(p: Partial<JeuDonnees>): JeuDonnees {
  n++
  return {
    id: `j${n}`,
    fichier: `f${n}.xlsx`,
    source: `sources/f${n}.xlsx`,
    taille: 1,
    type: 'labo',
    matrice: 'eau',
    date: '',
    dateFin: '',
    origineDate: '',
    campagne: null,
    regime: null,
    resume: '',
    ouvrages: [],
    familles: [],
    unites: [],
    aVerifier: [],
    ajoute: trace,
    modifie: trace,
    ...p,
  }
}

describe('campagnes', () => {
  test('les prélèvements d’un même mois forment une campagne, toutes matrices confondues', () => {
    const eau = jeu({ date: '2026-03-10' })
    const sol = jeu({ date: '2026-03-02', matrice: 'sol' })
    const gaz = jeu({ date: '2026-03-12', matrice: 'gaz' })
    const r = ranger([eau, sol, gaz])
    expect(r.campagnes.map((c) => c.id)).toEqual(['2026-03'])
    expect(r.campagnes[0].matrices).toEqual({ eau: 1, sol: 1, gaz: 1 })
    expect(r.campagnes[0].debut).toBe('2026-03-02')
    expect(r.campagnes[0].fin).toBe('2026-03-12')
  })

  test('une campagne à cheval sur deux mois garde le mois où elle commence', () => {
    const a = jeu({ date: '2026-03-28' })
    const b = jeu({ date: '2026-04-03', matrice: 'sol' })
    const place = campagneDe([a, b])
    expect(place.get(a.id)).toBe('2026-03')
    expect(place.get(b.id)).toBe('2026-03')
  })

  test('deux campagnes éloignées restent séparées, la plus récente en premier', () => {
    const r = ranger([jeu({ date: '2025-09-15' }), jeu({ date: '2026-03-10' }), jeu({ date: '2024-10-07' }), jeu({ date: '2024-10-25', matrice: 'sol' })])
    expect(r.campagnes.map((c) => c.id)).toEqual(['2026-03', '2025-09', '2024-10'])
    // 7 to 25 October: 18 days, one campaign.
    expect(r.campagnes[2].jeux).toHaveLength(2)
  })

  test('une campagne choisie à la main l’emporte ; les logs et les points vont aux données du site', () => {
    const chromato = jeu({ type: 'chromato', campagne: '2026-03' })
    const logs = jeu({ type: 'logs', matrice: 'sol', date: '2026-03-02' })
    const points = jeu({ type: 'points', matrice: null })
    const sansDate = jeu({})
    const r = ranger([chromato, logs, points, sansDate])
    expect(r.campagnes[0].jeux.map((j) => j.id)).toEqual([chromato.id])
    expect(r.site.map((j) => j.id).sort()).toEqual([logs.id, points.id].sort())
    expect(r.aDater.map((j) => j.id)).toEqual([sansDate.id])
    expect(campagneDe([jeu({ type: 'labo', campagne: SITE })]).values().next().value).toBe(SITE)
  })

  test('régime : celui saisi, sinon proposé d’après le mois', () => {
    expect(ranger([jeu({ date: '2026-03-10' })]).campagnes[0]).toMatchObject({ regime: 'HE', regimePropose: true })
    expect(ranger([jeu({ date: '2026-03-10', regime: 'BE' })]).campagnes[0]).toMatchObject({ regime: 'BE', regimePropose: false })
    expect(ranger([jeu({ date: '2025-09-10' })]).campagnes[0].regime).toBe('BE')
  })

  test('libellés et périodes', () => {
    expect(libelleCampagne('2026-03')).toBe('Mars 2026')
    expect(libelleCampagne('2025-08')).toBe('Août 2025')
    expect(periode('2026-03-09', '2026-03-13')).toBe('du 9 au 13 mars 2026')
    expect(periode('2026-03-10', '2026-03-10')).toBe('le 10 mars 2026')
    expect(periode('2026-03-28', '2026-04-03')).toBe('du 28 mars au 3 avril 2026')
  })
})

describe('reconnaissance de la matrice d’un rapport', () => {
  test('unités et noms des échantillons', () => {
    expect(matriceDuRapport(['mg/kg MS', '%'], ['S1 (0-1)'], 'rapport.xlsx').matrice).toBe('sol')
    expect(matriceDuRapport(['µg/l', 'mg/l'], ['PZ1'], 'rapport.xlsx').matrice).toBe('eau')
    expect(matriceDuRapport(['µg/support'], ['PZA1', 'PZA2'], 'r.xlsx')).toEqual({ matrice: 'gaz', sur: true })
    expect(matriceDuRapport(['µg/m³'], ['AI1', 'AI2', 'PZA1'], 'r.xlsx').matrice).toBe('air')
    expect(matriceDuRapport(['mg/l'], ['Sortie CAG'], 'analyses.xlsx').matrice).toBe('rejet')
    expect(matriceDuRapport(['mg/Nm3'], ['E1'], 'Rejet cheminée 09-2025.xlsx').matrice).toBe('rejet')
  })

  test('familles, les PFAS reconnus par leur nom', () => {
    expect(famillesDe([{ famille: 'COHV', nom: 'PCE' }, { famille: 'Composés perfluorés', nom: 'PFOS' }, { famille: '', nom: '6:2 FTS' }, { famille: 'BTEX', nom: 'Benzène' }])).toEqual([
      'BTEX',
      'COHV',
      'PFAS',
    ])
  })
})
