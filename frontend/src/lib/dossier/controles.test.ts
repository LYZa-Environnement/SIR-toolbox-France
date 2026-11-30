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
  const points = [
    { nom: 'PZ1', famille: 'piezometre' },
    { nom: 'PZ2', famille: 'piezometre' },
    { nom: 'S3', famille: 'sondage' },
    { nom: 'AP20bis', famille: 'gaz-sol' },
  ]

  test('ouvrage inconnu des points, noms rapprochés', () => {
    const jeux = [jeu({ ouvrages: ['Pz 01', 'PZ2', 'PZ9'] }), jeu({ matrice: 'sol', ouvrages: ['S3 (0-1 m)', 'S3 (1-2 m)'] })]
    const c = controler(jeux, points, campagneDe(jeux))
    expect(c.filter((x) => x.type === 'inconnu').map((x) => x.echantillon)).toEqual(['PZ9'])
    expect(c.filter((x) => x.type === 'associe').map((x) => [x.echantillon, x.ouvrage, x.origine])).toEqual([['Pz 01', 'PZ1', 'auto']])
    expect(c.find((x) => x.type === 'inconnu')?.suggestions?.[0]).toBe('PZ1')
  })

  test('un échantillon associé à la main ne revient plus ; un point d’une autre famille est signalé', () => {
    const jeux = [jeu({ ouvrages: ['PZ9', 'Blanc'], associations: { PZ9: 'PZ2', Blanc: '' } }), jeu({ matrice: 'air', ouvrages: ['AP20bis 980CW', 'PZ1-air'] })]
    const c = controler(jeux, points, campagneDe(jeux))
    expect(c.filter((x) => x.type === 'inconnu')).toEqual([])
    // Chosen matches and samples left without a well stay listed, to come back to them.
    expect(c.filter((x) => x.type === 'associe').map((x) => [x.echantillon, x.ouvrage, x.origine])).toEqual([['PZ9', 'PZ2', 'choisi']])
    expect(c.filter((x) => x.type === 'sans-ouvrage').map((x) => x.echantillon)).toEqual(['Blanc'])
    expect(c.filter((x) => x.type === 'famille').map((x) => [x.echantillon, x.ouvrage])).toEqual([
      ['AP20bis 980CW', 'AP20bis'],
      ['PZ1-air', 'PZ1'],
    ])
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

  test('une lettre après le nom de l’ouvrage (D, S…) : association à confirmer, sans l’interpréter', () => {
    const jeux = [jeu({ ouvrages: ['PZ2D', 'PZ2'] })]
    const c = controler(jeux, points, campagneDe(jeux))
    expect(c.filter((x) => x.type === 'suffixe').map((x) => [x.echantillon, x.ouvrage, x.suffixe])).toEqual([['PZ2D', 'PZ2', 'D']])
    const confirme = [jeu({ ouvrages: ['PZ2D'], associations: { PZ2D: 'PZ2' } })]
    expect(controler(confirme, points, campagneDe(confirme)).map((x) => x.type)).toEqual(['associe'])
  })

  test('ouvrage d’un nom d’échantillon', () => {
    expect(ouvrageDeEchantillon('S3 (0,5-1 m)')).toBe('S3')
    expect(ouvrageDeEchantillon('PZ1')).toBe('PZ1')
  })
})
