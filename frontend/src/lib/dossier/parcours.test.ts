import { describe, expect, it } from 'vitest'
import type { JeuDonnees } from './donnees'
import { parcours } from './parcours'

const jeu = (id: string, type: JeuDonnees['type'], date = '', matrice: JeuDonnees['matrice'] = null, aVerifier: string[] = []) =>
  ({ id, type, date, dateFin: '', matrice, campagne: null, regime: null, aVerifier }) as unknown as JeuDonnees

const etat = (p: ReturnType<typeof parcours>, id: string) => p.etapes.find((e) => e.id === id)!

describe('parcours d’une étude', () => {
  it('un dossier vide : tout est à faire, la vérification au besoin', () => {
    const p = parcours([], null, 0)
    expect(p.etapes.map((e) => e.etat)).toEqual(['a-faire', 'a-faire', 'a-faire', 'a-faire', 'facultatif'])
  })

  it('suit ce que le dossier contient', () => {
    const jeux = [
      jeu('l', 'logs'),
      jeu('e1', 'labo', '2025-03-10', 'eau'),
      jeu('e2', 'labo', '2025-09-12', 'eau'),
      jeu('s1', 'labo', '2025-03-11', 'sol'),
    ]
    const p = parcours(jeux, { label: '1 rue du Site' }, 12)
    expect(etat(p, 'contexte').etat).toBe('fait')
    expect(etat(p, 'terrain').etat).toBe('fait')
    expect(etat(p, 'labo').detail).toBe('2 campagnes d’analyses : eaux souterraines (2), sols (1)')
    // Deux campagnes d'eaux : le Suivi temporel est proposé, déjà choisi dans « Analyser et exporter ».
    expect(etat(p, 'labo').actions.map((a) => a.route)).toContain('/dossier?vue=analyser&sortie=suivi-temporel')
    expect(etat(p, 'synthese').etat).toBe('en-cours')
  })

  it('des logs sans points : en cours, avec le lien vers les points', () => {
    const p = parcours([jeu('l', 'logs')], null, 0)
    expect(etat(p, 'terrain').etat).toBe('en-cours')
    expect(etat(p, 'terrain').actions.map((a) => a.route)).toEqual(['/points'])
    expect(etat(p, 'synthese').detail).toBe('Le modèle 3D attend des résultats.')
  })

  it('compte les fichiers à vérifier et à dater', () => {
    const p = parcours([jeu('a', 'labo', '', 'eau'), jeu('b', 'labo', '2025-03-10', 'eau', ['matrice incertaine'])], null, 0)
    expect(p.aDater).toBe(1)
    expect(p.aVerifier).toBe(1)
  })
})
