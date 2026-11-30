import { describe, expect, test } from 'vitest'
import { controler, ouvrageDeEchantillon } from './controles'
import { campagneDe, type JeuDonnees } from './donnees'

const trace = { le: '', par: '' }
let n = 0
const jeu = (p: Partial<JeuDonnees>): JeuDonnees => {
  n++
  return { id: `j${n}`, fichier: `f${n}.xlsx`, source: `sources/f${n}.xlsx`, taille: n, type: 'labo', matrice: 'eau', date: '', dateFin: '', origineDate: '', campagne: null, regime: null, resume: '', ouvrages: [], familles: [], unites: [], aVerifier: [], ajoute: trace, modifie: trace, ...p }
}

describe('contrôles au dépôt', () => {
  const points = [{ nom: 'PZ1' }, { nom: 'PZ2' }, { nom: 'S3' }]

  test('ouvrage inconnu des points, noms rapprochés', () => {
    const jeux = [jeu({ ouvrages: ['Pz 01', 'PZ2', 'PZ9'] }), jeu({ matrice: 'sol', ouvrages: ['S3 (0-1 m)', 'S3 (1-2 m)'] })]
    const c = controler(jeux, points, campagneDe(jeux))
    expect(c.filter((x) => x.type === 'inconnu').map((x) => x.ouvrage)).toEqual(['PZ9'])
    expect(c.filter((x) => x.type === 'rapproche').map((x) => [x.ouvrage, x.point])).toEqual([['Pz 01', 'PZ1']])
  })

  test('sans points chargés, pas de contrôle des noms', () => {
    const jeux = [jeu({ ouvrages: ['PZ9'] })]
    expect(controler(jeux, [], campagneDe(jeux))).toEqual([])
  })

  test('unités sans rien de commun d’une campagne à l’autre ; même fichier en double', () => {
    const a = jeu({ date: '2025-09-15', unites: ['µg/l'] })
    const b = jeu({ date: '2026-03-10', unites: ['mg/l'] })
    const c = jeu({ date: '2026-03-10', unites: ['mg/l', 'µg/l'], taille: 99 })
    const d = jeu({ date: '2026-03-10', unites: ['mg/l', 'µg/l'], taille: 99 })
    const sansC = [a, b]
    expect(controler(sansC, [], campagneDe(sansC)).map((x) => x.type)).toEqual(['unites'])
    const tous = [a, b, c, d]
    expect(controler(tous, [], campagneDe(tous)).map((x) => x.type)).toEqual(['doublon'])
  })

  test('ouvrage d’un nom d’échantillon', () => {
    expect(ouvrageDeEchantillon('S3 (0,5-1 m)')).toBe('S3')
    expect(ouvrageDeEchantillon('PZ1')).toBe('PZ1')
  })
})
