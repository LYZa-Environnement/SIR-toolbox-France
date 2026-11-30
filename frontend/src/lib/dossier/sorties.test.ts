import { describe, expect, test } from 'vitest'
import { campagneDe, type JeuDonnees } from './donnees'
import { preparer, type OptionsResultats } from './sorties'

const trace = { le: '', par: '' }
let n = 0
function jeu(p: Partial<JeuDonnees>): JeuDonnees {
  n++
  return { id: `j${n}`, fichier: `f${n}.xlsx`, source: `sources/f${n}.xlsx`, taille: 1, type: 'labo', matrice: 'eau', date: '', dateFin: '', origineDate: '', campagne: null, regime: null, resume: '', ouvrages: [], familles: [], unites: [], aVerifier: [], ajoute: trace, modifie: trace, ...p }
}

describe('sorties du dossier', () => {
  const mars26 = jeu({ date: '2026-03-10' })
  const fiches26 = jeu({ type: 'fiches', date: '2026-03-09' })
  const sept25 = jeu({ date: '2025-09-15', regime: 'BE' })
  const sol = jeu({ matrice: 'sol', date: '2026-03-02', familles: ['PFAS', 'Métaux'] })
  const rejet = jeu({ matrice: 'rejet', date: '2025-09-16', resume: 'Rejet air · 1 échantillon' })
  const tous = [mars26, fiches26, sept25, sol, rejet]
  const place = campagneDe(tous)

  test('Résultats labo : la campagne la plus récente, comparée aux précédentes, avec ses fiches', () => {
    const p = preparer('resultats-labo', [mars26, fiches26, sept25], place)
    expect(p.possible).toBe(true)
    if (!p.possible) return
    const o = p.options as OptionsResultats
    expect(o.matrice).toBe('eau')
    expect(o.principale.indices.map((i) => p.jeux[i].id)).toEqual([mars26.id])
    expect(o.autres.map((a) => a.indices.map((i) => p.jeux[i].id))).toEqual([[sept25.id]])
    expect(o.autres[0].regime).toBe('BE')
    expect(o.fiches.map((i) => p.jeux[i].id)).toEqual([fiches26.id])
  })

  test('une matrice à la fois', () => {
    const p = preparer('resultats-labo', [mars26, sol], place)
    expect(p).toMatchObject({ possible: false })
    if (!p.possible) expect(p.raison).toMatch(/Une matrice à la fois/)
  })

  test('suivi temporel : au moins deux campagnes', () => {
    expect(preparer('suivi-temporel', [mars26, fiches26], place).possible).toBe(false)
    expect(preparer('suivi-temporel', [mars26, fiches26, sept25], place).possible).toBe(true)
  })

  test('PFAS, conditions de la nappe, rejets', () => {
    expect(preparer('interpretation-pfas', tous, place)).toMatchObject({ possible: true, jeux: [sol] })
    expect(preparer('conditions-nappe', [mars26], place).possible).toBe(false)
    expect(preparer('conformite-rejets', tous, place)).toMatchObject({ possible: true, options: { milieu: 'air' } })
  })
})
