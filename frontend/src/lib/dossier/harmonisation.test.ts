import { describe, expect, it } from 'vitest'
import { referentiel } from './association'
import type { JeuDonnees, Matrice } from './donnees'
import { associationsAEcrire, cleOuvrageHarmonisee, proposerHarmonisation, racineOuvrage } from './harmonisation'

const t = { le: '', par: '' }
const jeu = (id: string, date: string, matrice: Matrice, ouvrages: string[], associations?: Record<string, string>): JeuDonnees => ({
  id, fichier: 'export.xlsx', source: 'sources/export.xlsx', taille: 1, type: 'labo', matrice, date, dateFin: date, origineDate: 'rapport',
  campagne: null, regime: null, resume: '', ouvrages, familles: [], unites: [], aVerifier: [], ajoute: t, modifie: t, ...(associations ? { associations } : {}),
})

// A monitoring imported in one go: the wells written differently from one campaign to the next.
const JEUX = [
  jeu('a', '2018-12-07', 'eau', ['PZ1', 'PZ2']),
  jeu('b', '2023-10-19', 'eau', ['Pz1', 'Pz2', 'BlancTerrain Pz5']),
  jeu('c', '2024-12-18', 'eau', ['Pz1', 'Pz9-20241217-J1-1200', 'Pz9-20241219-J3-0930', 'PZ2-D']),
  jeu('d', '2023-10-19', 'gaz', ['SS1', 'TB']),
]

describe('harmonisation des noms d’ouvrages', () => {
  it('lit la racine du nom d’un ouvrage', () => {
    expect(racineOuvrage('Pz9-20241217-J1-1200')).toBe('Pz9')
    expect(racineOuvrage('ERM_PZ03_260310')).toBe('PZ3')
    expect(racineOuvrage('PZ 01')).toBe('PZ1')
    expect(racineOuvrage('AP20bis 980CW')).toBe('AP20bis')
    expect(racineOuvrage('MW2D')).toBe('MW2D')
    expect(racineOuvrage('S3-0,5-1')).toBe('S3')
    expect(racineOuvrage('Prélevé le 12 mars 2026 PZ4')).toBe('PZ4')
    expect(racineOuvrage('AE')).toBe('AE')
    expect(racineOuvrage('Puits Martin (amont)')).toBe('Puits Martin')
  })

  it('réunit les écritures d’un même ouvrage sous le nom le plus fréquent', () => {
    const h = proposerHarmonisation(JEUX, [])
    const de = (e: string) => h.echantillons.find((x) => x.echantillon === e)!
    // "Pz1" written in two campaigns, "PZ1" in one: Pz1.
    expect(de('PZ1').ouvrage).toBe('Pz1')
    expect(de('Pz9-20241217-J1-1200').ouvrage).toBe('Pz9')
    expect(de('Pz9-20241219-J3-0930').ouvrage).toBe('Pz9')
    expect(de('SS1').ouvrage).toBe('SS1')
    // Blanks: no well.
    expect(de('BlancTerrain Pz5')).toMatchObject({ ouvrage: '', motif: 'blanc' })
    expect(de('TB')).toMatchObject({ ouvrage: '', motif: 'blanc' })
    // A letter after the well's name: proposed on the well, to be checked ("PZ2" written twice, "Pz2" once).
    expect(de('PZ2-D')).toMatchObject({ ouvrage: 'PZ2', suffixe: 'D' })
    expect(de('Pz2').ouvrage).toBe('PZ2')
    expect(h.ouvrages).toEqual([
      { nom: 'Pz1', famille: 'piezometre' },
      { nom: 'PZ2', famille: 'piezometre' },
      { nom: 'Pz9', famille: 'piezometre' },
      { nom: 'SS1', famille: 'gaz-sol' },
    ])
    // PZ1 and Pz1 were already one well (same key): not a change; the pumping test samples, the blanks and PZ2-D are.
    expect(h.changements.map((e) => e.echantillon).sort()).toEqual(['BlancTerrain Pz5', 'PZ2-D', 'Pz9-20241217-J1-1200', 'Pz9-20241219-J3-0930', 'TB'])
  })

  it('garde le nom des points du dossier et les choix déjà faits', () => {
    const jeux = [...JEUX.slice(0, 3), jeu('d', '2023-10-19', 'gaz', ['SS1', 'TB'], { SS1: 'PGS1' })]
    const h = proposerHarmonisation(jeux, [{ nom: 'PZ-01', famille: 'piezometre' }])
    const de = (e: string) => h.echantillons.find((x) => x.echantillon === e)!
    expect(de('Pz1')).toMatchObject({ ouvrage: 'PZ-01', motif: 'point' })
    expect(de('SS1')).toMatchObject({ ouvrage: 'PGS1', motif: 'choisi' })
    expect(h.aAppliquer.some((e) => e.echantillon === 'Pz1' || e.echantillon === 'SS1')).toBe(false)
  })

  it('écrit les associations, et les ouvrages rejoignent la liste du dossier', () => {
    const h = proposerHarmonisation(JEUX, [])
    const ecrire = associationsAEcrire(JEUX, h.aAppliquer)
    expect(ecrire.get('c')).toMatchObject({ 'Pz9-20241217-J1-1200': 'Pz9', 'PZ2-D': 'PZ2', Pz1: 'Pz1' })
    expect(ecrire.get('b')?.['BlancTerrain Pz5']).toBe('')
    const apres = JEUX.map((j) => ({ ...j, associations: ecrire.get(j.id) ?? j.associations }))
    expect(referentiel([], apres).map((p) => p.nom).sort()).toEqual(['PZ2', 'Pz1', 'Pz9', 'SS1'])
    // Once applied, nothing left to propose.
    expect(proposerHarmonisation(apres, referentiel([], apres)).aAppliquer).toEqual([])
  })

  it('donne la clé d’ouvrage hors dossier, sans deviner lettre ni profondeur', () => {
    expect(cleOuvrageHarmonisee('Pz9-20241217-J1-1200')).toBe('PZ9')
    expect(cleOuvrageHarmonisee('Pz1')).toBe(cleOuvrageHarmonisee('PZ 01'))
    expect(cleOuvrageHarmonisee('PZ1-D')).not.toBe('PZ1')
    expect(cleOuvrageHarmonisee('MW1 (5-9 m)')).not.toBe('MW1')
  })
})
