import { describe, expect, it } from 'vitest'
import type { JeuDonnees, Matrice, TypeJeu } from '../dossier/donnees'
import { accepterPropositions, confronter, ouvragesConnus, ouvragesSansPoint, proposer } from './correspondance'
import { cleNom, synthese } from './synthese'
import type { Couche, Famille, PointLu } from './types'

const t = { le: '', par: '' }
const jeu = (id: string, type: TypeJeu, date: string, matrice: Matrice | null, ouvrages: string[], extra: Partial<JeuDonnees> = {}): JeuDonnees => ({
  id, fichier: `${id}.xlsx`, source: `sources/${id}.xlsx`, taille: 1, type, matrice, date, dateFin: date, origineDate: 'rapport',
  campagne: null, regime: null, resume: '', ouvrages, familles: [], unites: [], aVerifier: [], ajoute: t, modifie: t, ...extra,
})

// The dossier: logs of the boreholes, then two campaigns of lab results.
const JEUX = [
  jeu('logs', 'logs', '2022-05-10', null, ['PZ1', 'PZ2', 'S3', 'S4'], { typesOuvrages: { PZ1: 'piezometre', PZ2: 'piezometre', S3: 'sondage', S4: 'sondage' } }),
  jeu('eau1', 'labo', '2023-10-19', 'eau', ['Pz1', 'PZ2-HE', 'TB']),
  jeu('eau2', 'labo', '2024-12-18', 'eau', ['PZ1', 'Pz2', 'PZ7']),
  jeu('gaz', 'labo', '2024-12-18', 'gaz', ['PZA5-1', 'PZA5-2']),
]

const point = (nom: string, famille: Famille, x: number, y: number): PointLu => ({ nom, typeOrigine: '', famille, description: '', x, y, attributs: {} })
const couche = (points: PointLu[]): Couche => ({
  id: 'c1', nom: 'geometre.xlsx', fichier: 'geometre.xlsx', format: 'tableau', systeme: 'EPSG:2154', raisonSysteme: '', systemeSur: true, autresSystemes: [],
  points, formes: [], remarques: [], importe: '',
})

describe('correspondance des points avec les ouvrages du dossier', () => {
  it('liste les ouvrages nommés par les logs et les résultats', () => {
    const connus = ouvragesConnus(JEUX)
    expect(connus.map((o) => [o.nom, o.famille])).toEqual([
      ['PZ1', 'piezometre'],
      ['PZ2', 'piezometre'],
      ['PZ7', 'piezometre'],
      ['PZA5', 'gaz-sol'],
      ['S3', 'sondage'],
      ['S4', 'sondage'],
    ])
    expect(connus.find((o) => o.nom === 'PZ1')!.sources).toEqual(['logs', 'résultats eaux 2023, 2024'])
    // The blank is no well.
    expect(connus.some((o) => o.nom === 'TB')).toBe(false)
  })

  it('propose l’ouvrage de même racine, ou le seul de même numéro et de même type', () => {
    const connus = ouvragesConnus(JEUX)
    expect(proposer('PZ 01', 'piezometre', connus)?.ouvrage.nom).toBe('PZ1')
    expect(proposer('Piezo 1', 'piezometre', connus)?.ouvrage.nom).toBe('PZ1')
    expect(proposer('SC-03', 'sondage', connus)?.ouvrage.nom).toBe('S3')
    // Number 5: only the soil gas probe.
    expect(proposer('PA5', 'gaz-sol', connus)?.ouvrage.nom).toBe('PZA5')
    // A borehole numbered 1: no borehole S1 known, and PZ1 is a well.
    expect(proposer('T1', 'sondage', connus)).toBeNull()
    expect(proposer('PZ12', 'piezometre', connus)).toBeNull()
  })

  it('départage deux ouvrages de même numéro par les lettres du nom', () => {
    // A well and a soil gas probe numbered 1, both screened: the logs call the probe a well, its name says otherwise.
    const connus = ouvragesConnus([jeu('logs', 'logs', '2022-05-10', null, ['PZ1', 'PA1', 'S1'], { typesOuvrages: { PZ1: 'piezometre', PA1: 'piezometre', S1: 'sondage' } })])
    expect(connus.find((o) => o.nom === 'PA1')!.famille).toBe('gaz-sol')
    expect(proposer('Piezo 01', 'piezometre', connus)?.ouvrage.nom).toBe('PZ1')
    expect(proposer('Pair 1', 'gaz-sol', connus)?.ouvrage.nom).toBe('PA1')
    expect(proposer('SC-01', 'sondage', connus)?.ouvrage.nom).toBe('S1')
    expect(proposer('Pt 1', 'autre', connus)).toBeNull()
  })

  it('confronte les points aux ouvrages et applique les choix', () => {
    const connus = ouvragesConnus(JEUX)
    const lus = [
      { nom: 'PZ1', famille: 'piezometre' as Famille, source: 'geometre.xlsx' },
      { nom: 'Piezo 2', famille: 'piezometre' as Famille, source: 'geometre.xlsx' },
      { nom: 'P7', famille: 'autre' as Famille, source: 'geometre.xlsx' },
      { nom: 'X1', famille: 'autre' as Famille, source: 'geometre.xlsx' },
    ]
    const lignes = confronter(lus, connus, {}, cleNom)
    const de = (n: string) => lignes.find((l) => l.nomLu === n)!
    expect(de('PZ1').statut).toBe('retrouve')
    expect(de('Piezo 2')).toMatchObject({ statut: 'propose', ouvrage: { nom: 'PZ2' } })
    expect(de('P7')).toMatchObject({ statut: 'propose', ouvrage: { nom: 'PZ7' } })
    // No kind, another initial: the number alone is not enough.
    expect(de('X1').statut).toBe('absent')
    // Proposals first.
    expect(lignes.map((l) => l.statut)).toEqual(['propose', 'propose', 'absent', 'retrouve'])
    expect(ouvragesSansPoint(lignes, connus).map((o) => o.nom)).toEqual(['PZ2', 'PZ7', 'PZA5', 'S3', 'S4'])

    const corrections = { ...accepterPropositions(lignes, {}, cleNom), [cleNom('X1')]: { nom: 'S3' } }
    const apres = confronter(lus, connus, corrections, cleNom)
    expect(apres.find((l) => l.nomLu === 'P7')).toMatchObject({ statut: 'choisi', nom: 'PZ7', famille: 'piezometre' })
    expect(apres.find((l) => l.nomLu === 'X1')).toMatchObject({ statut: 'choisi', nom: 'S3', famille: 'sondage' })
    expect(ouvragesSansPoint(apres, connus).map((o) => o.nom)).toEqual(['PZA5', 'S4'])
  })

  it('renomme les points avant de réunir les fichiers', () => {
    const connus = ouvragesConnus(JEUX)
    const c = couche([point('Piezo 2', 'piezometre', 652000, 6862000), point('X1', 'autre', 652010, 6862010)])
    const s = synthese([c], {}, { [cleNom('Piezo 2')]: { nom: 'PZ2' }, [cleNom('X1')]: { nom: 'S3' } }, connus)
    expect(s.points.map((p) => [p.nom, p.famille, p.nomFichier])).toEqual([
      ['PZ2', 'piezometre', 'Piezo 2'],
      ['S3', 'sondage', 'X1'],
    ])
    // A kind chosen by hand wins.
    const s2 = synthese([c], {}, { [cleNom('X1')]: { famille: 'air' } }, connus)
    expect(s2.points.find((p) => p.nom === 'X1')!.famille).toBe('air')
  })
})
