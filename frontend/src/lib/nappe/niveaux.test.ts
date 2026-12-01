import { describe, expect, it } from 'vitest'
import type { Ouvrage } from './donnees.ts'
import { lireSite, scorer, STATUTS_DEFAUT, type Evaluation } from './evaluation.ts'
import { lireFiche, type FicheTerrain } from './fiches.ts'
import { attribuerNiveaux, captageDuNom, captageOuvrage } from './niveaux.ts'
import type { ParamId, Valeur } from './parametres.ts'
import { synthetiser } from './synthese.ts'

const v = (valeur: number): Valeur => ({ valeur, inferieur: false, source: 'test' })
const fiche = (f: Partial<FicheTerrain>) => f as FicheTerrain
const ouvrage = (nom: string, f?: Partial<FicheTerrain>): Ouvrage => ({ cle: nom.toLowerCase().replace(/[^a-z0-9]/g, ''), nom, echantillons: [], date: '', fiche: f ? fiche(f) : undefined })

describe('profondeur captée', () => {
  it('lit la profondeur dans le nom de l’ouvrage', () => {
    expect(captageDuNom('TPz2 (15)')).toEqual({ base: 'TPz2', haut: 15, bas: 15 })
    expect(captageDuNom('MW1 (5-9m)')).toEqual({ base: 'MW1', haut: 5, bas: 9 })
    expect(captageDuNom('Pz3 12 à 18 m')).toEqual({ base: 'Pz3', haut: 12, bas: 18 })
    expect(captageDuNom('Pz12')).toBeNull()
  })

  it('prend ensuite la crépine, la profondeur de pompage puis celle de l’ouvrage', () => {
    expect(captageOuvrage(ouvrage('Pz1', { crepine: { haut: 4, bas: 8 }, profondeurPompage: 6 }))).toMatchObject({ haut: 4, bas: 8, source: 'crepine' })
    expect(captageOuvrage(ouvrage('Pz1', { profondeurPompage: 6, profondeurOuvrage: 10 }))).toMatchObject({ haut: 6, source: 'pompage' })
    expect(captageOuvrage(ouvrage('Pz1', { profondeurPompage: null, profondeurOuvrage: 10 }))).toMatchObject({ haut: 10, source: 'ouvrage' })
    // Sheet read by an older version: no screen field.
    expect(captageOuvrage(ouvrage('Pz1', { profondeurPompage: null }))).toBeNull()
  })
})

describe('fiche de prélèvement', () => {
  it('lit la crépine et la profondeur de l’ouvrage', () => {
    const grille = [
      ['Piézomètre :', 'Pz7'],
      ['Profondeur de l’ouvrage :', 14.5],
      ['Crépine :', '8 - 14 m'],
      ['pH', 'Redox (mV)', 'O2 (mg/l)'],
      [7, 120, 3],
    ]
    const f = lireFiche(grille, 'Pz7')!
    expect(f.crepine).toEqual({ haut: 8, bas: 14 })
    expect(f.profondeurOuvrage).toBe(14.5)
  })
})

describe('niveaux aquifères', () => {
  const ouvrages = [
    ouvrage('Pz1', { profondeurPompage: 5 }),
    ouvrage('Pz2', { profondeurPompage: 6 }),
    ouvrage('Pz3', { profondeurPompage: 7 }),
    ouvrage('Pz4', { crepine: { haut: 20, bas: 25 } }),
    ouvrage('Pz5', { crepine: { haut: 22, bas: 28 } }),
    ouvrage('Pz6'),
  ]

  it('sépare les ouvrages d’après la profondeur captée', () => {
    const n = attribuerNiveaux(ouvrages)
    expect(n.multiples).toBe(true)
    expect(n.origine).toBe('profondeur')
    expect(n.groupes.map((g) => g.cles)).toEqual([
      ['pz1', 'pz2', 'pz3'],
      ['pz4', 'pz5'],
    ])
    expect(n.groupes[0].libelle).toMatch(/superficiel/)
    expect(n.sansNiveau).toEqual(['Pz6'])
  })

  it('ne sépare pas des profondeurs voisines', () => {
    expect(attribuerNiveaux(ouvrages.slice(0, 3)).multiples).toBe(false)
  })

  it('suit les aquifères indiqués, qui l’emportent sur la profondeur', () => {
    const n = attribuerNiveaux(ouvrages, { pz1: 'Alluvions', pz2: 'alluvions', pz3: 'Craie', pz4: 'Craie' })
    expect(n.origine).toBe('saisie')
    expect(n.groupes.map((g) => [g.libelle, g.cles])).toEqual([
      ['Alluvions', ['pz1', 'pz2']],
      ['Craie', ['pz3', 'pz4']],
    ])
    expect(n.sansNiveau).toEqual(['Pz5', 'Pz6'])
  })
})

describe('fond et synthèse par niveau', () => {
  const ouvrages = ['A1', 'A2', 'A3', 'C1', 'C2'].map((nom) => ouvrage(nom))
  const saisies = { a1: 'Alluvions', a2: 'Alluvions', a3: 'Alluvions', c1: 'Craie', c2: 'Craie' }
  const niveaux = attribuerNiveaux(ouvrages, saisies)
  type Table = Partial<Record<ParamId, Valeur>>
  const valeurs: Record<string, Table> = {
    a1: { chlorure: v(20), ce: v(400), orp: v(150), od: v(4), ph: v(7) },
    a2: { chlorure: v(50), ce: v(420), orp: v(120), od: v(3), ph: v(7.1) },
    a3: { chlorure: v(25), ce: v(900), orp: v(140), od: v(3.5), ph: v(7) },
    c1: { chlorure: v(100), ce: v(1000), orp: v(-150), od: v(0.2), ph: v(7.4) },
    c2: { chlorure: v(300), ce: v(1100), orp: v(-180), od: v(0.1), ph: v(7.5) },
  }

  it('compare chaque ouvrage au fond de son niveau', () => {
    const site = lireSite(valeurs, ['a1', 'c1'], niveaux)
    const opts = { decalage: 200, fond: ['a1', 'c1'], statuts: STATUTS_DEFAUT }
    const chlorure = (cle: string) => scorer(valeurs[cle], site, opts, cle).criteres.find((c) => c.id === 'chlorure')!
    // A2: 50 > 2 × 20 (alluvial background), though < 2 × the site median (60).
    expect(chlorure('a2').points).toBe(2)
    expect(chlorure('a2').note).toMatch(/même niveau/)
    // C2: 300 > 2 × 100 (chalk background).
    expect(chlorure('c2').points).toBe(2)
  })

  it('décrit les niveaux et ne signale un ouvrage que dans son niveau', () => {
    const evaluations = ouvrages.map((o) => ({ ouvrage: o, eh: null, saturationO2: null, alertes: [] }) as unknown as Evaluation)
    const s = synthetiser({ ouvrages, valeurs, reconnus: {}, unitesIgnorees: [] }, evaluations, niveaux)
    expect(s.site.some((p) => p.startsWith('Alluvions — A1, A2, A3'))).toBe(true)
    expect(s.site.some((p) => /Les niveaux se distinguent/.test(p))).toBe(true)
    // A3 stands out among the alluvial wells; the chalk wells, too few, are not compared.
    expect(s.singularites.some((x) => x.startsWith('A3 : conductivité') && /de son niveau, Alluvions/.test(x))).toBe(true)
    expect(s.singularites.some((x) => x.startsWith('C'))).toBe(false)
    expect(s.classement.find((c) => c.cle === 'c1')!.niveau).toBe('Craie')
  })
})

describe('profondeur de prélèvement sur la fiche', () => {
  const fiche = (libelle: string, valeur: string | number) =>
    lireFiche(
      [
        ['Piézomètre :', 'Pz7'],
        ['Profondeur de l’ouvrage :', 14.5],
        ['Type de pompe :', 'MP1'],
        [libelle, valeur],
        ['pH', 'Redox (mV)', 'O2 (mg/l)'],
        [7, 120, 3],
      ],
      'Pz7',
    )!
  it.each([
    ['Prof. de pompage', 8.5],
    ['Profondeur de prélèvement :', '8,5 m'],
    ['Prof. pompe (m/repère)', '8.5'],
    ['Profondeur d’aspiration', '8,5'],
    ['Position de la pompe', 'à 8,5 m'],
    ['Pompe placée à', '8,5 m'],
    ['Niveau de prélèvement', '8,5 m'],
  ])('« %s » : %s', (libelle, valeur) => {
    const f = fiche(libelle, valeur)
    expect(f.profondeurPompage).toBe(8.5)
    expect(f.prelevement).toEqual({ haut: 8.5, bas: 8.5 })
  })
  it('un intervalle', () => {
    const f = fiche('Profondeur de prélèvement', '8 - 9 m')
    expect(f.prelevement).toEqual({ haut: 8, bas: 9 })
    expect(f.profondeurPompage).toBe(8.5)
  })
  it('ni la profondeur de l’ouvrage ni le type de pompe', () => {
    const f = lireFiche([['Piézomètre :', 'Pz7'], ['Profondeur de l’ouvrage :', 14.5], ['Type de pompe :', 'MP1'], ['pH', 'Redox (mV)'], [7, 120]], 'Pz7')!
    expect(f.profondeurPompage).toBeNull()
  })
})

describe('pompe placée depuis le fond de l’ouvrage', () => {
  const fiche = (pompe: string, ouvrage: number | string | null = 9.5) =>
    lireFiche(
      [
        ['Piézomètre :', 'Pz7'],
        ...(ouvrage !== null ? [['Profondeur de l’ouvrage :', ouvrage]] : []),
        ['Profondeur de pompage :', pompe],
        ['pH', 'Redox (mV)'],
        [7, 120],
      ],
      'Pz7',
    )!
  it.each([
    ['fond -1m', 8.5],
    ['Fond - 1 m', 8.5],
    ['fond-0,5', 9],
    ['fond - 50 cm', 9],
    ['1 m au-dessus du fond', 8.5],
    ['fond', 9.5],
  ])('« %s » avec un ouvrage de 9,5 m → %s m', (pompe, attendu) => {
    const f = fiche(pompe)
    expect(f.profondeurPompage).toBeCloseTo(attendu)
    expect(f.notePrelevement).toMatch(/ouvrage de 9,5 m/)
  })
  it('la profondeur de l’ouvrage écrite avec son unité', () => {
    expect(fiche('fond -1m', '9,5 m').profondeurPompage).toBeCloseTo(8.5)
  })
  it('sans profondeur d’ouvrage sur la fiche : l’écart au fond est gardé', () => {
    const f = fiche('fond -1m', null)
    expect(f.profondeurPompage).toBeNull()
    expect(f.pompeSousFond).toBe(1)
  })
})
