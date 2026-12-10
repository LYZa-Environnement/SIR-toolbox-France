/**
 * Cohérence des données d'un outil à l'autre (audit de décembre 2026,
 * docs/audit-donnees.md) : unités, noms d'ouvrages et de composés,
 * profondeurs. Chaque cas est un libellé réel de laboratoire ou de terrain.
 */
import { describe, expect, it } from 'vitest'
import type { Lecture, Mesure, Parametre } from './resultats/parse.ts'
import { cleCompose } from './resultats/campagnes.ts'
import { fusionnerLectures } from './resultats/fusion.ts'
import { facteurUnite, normaliser } from './resultats/guides.ts'
import { lireUnite } from './unites.ts'
import { facteurUnite as facteurPfas } from './pfas/lecture.ts'
import { conversionEau } from './rejets/unites.ts'
import { convertir as convertirNappe } from './nappe/parametres.ts'
import { cleOuvrage } from './dossier/points.ts'
import { cleOuvrage as cleControles } from './dossier/controles.ts'
import { cleOuvrage as cleCampagnes } from './resultats/campagnes.ts'
import { associationAuto } from './nappe/donnees.ts'
import { profondeurDe } from './dossier/association.ts'
import { lireProfondeur } from './resultats/expert/profondeur.ts'
import { construireBase, CORRECTIONS_VIDES, placerLots, type Lot } from './suivi/modele.ts'

const p = (nom: string, cas: string, famille: string, unite: string): Parametre => ({ cle: `${famille}|${nom}`, nom, cas, famille, unite, versMicrogrammes: 1, somme: false })
const m = (valeur: number, inferieur = false): Mesure => ({ brut: `${inferieur ? '<' : ''}${valeur}`, valeur, inferieur })

/** A lab report: samples × parameters, values in the row's unit. */
function lecture(echantillons: string[], lignes: [Parametre, number[]][]): Lecture {
  const valeurs: Lecture['valeurs'] = { CM: {}, CC: {} }
  for (const e of echantillons) valeurs.CM[e] = {}
  for (const [pa, vs] of lignes) vs.forEach((v, i) => (valeurs.CM[echantillons[i]][pa.cle] = m(v)))
  return { points: echantillons.map((nom) => ({ nom, libelles: { CM: nom } })), parametres: { CM: lignes.map(([pa]) => pa), CC: [] }, valeurs, coucheControle: false, lignesIgnorees: [], unites: [], mode: 'concentration' }
}

function base(lots: { fichier: string; date: string; lecture: Lecture }[]) {
  const ls: Lot[] = lots.map((l, i) => ({ id: `l${i}`, fichier: l.fichier, lecture: l.lecture, date: l.date, origineDate: 'rapport', libelle: '', regime: null }))
  return construireBase({ lots: ls, campagnes: placerLots([], ls), releves: [], ouvragesDecrits: [], corrections: CORRECTIONS_VIDES })
}

describe('fractions totale et dissoute', () => {
  const fer = p('Fer', '7439-89-6', 'Métaux', 'mg/l')
  const ferDissous = p('Fer dissous', '7439-89-6', 'Métaux dissous', 'mg/l')

  it('donnent deux clés de composé', () => {
    expect(cleCompose(fer)).not.toBe(cleCompose(ferDissous))
    expect(cleCompose(p('Fer (Fe) sur filtrat', '7439-89-6', 'Métaux', 'mg/l'))).toBe(cleCompose(ferDissous))
    // Dissolved gases are not a fraction.
    expect(cleCompose(p('Méthane', '74-82-8', 'Gaz dissous', 'mg/l'))).toBe('74-82-8')
  })

  it('restent deux séries dans le suivi temporel', () => {
    const b = base([{ fichier: 'r.xlsx', date: '2025-03-10', lecture: lecture(['PZ1'], [[fer, [5]], [ferDissous, [0.2]]]) }])
    const valeur = (nom: string) => b.resultats.find((r) => b.composes.find((c) => c.cle === r.compose)!.nom === nom)!.valeur
    expect(b.composes).toHaveLength(2)
    expect(valeur('Fer dissous')).toBe(0.2)
    expect(valeur('Fer')).toBe(5)
  })

  it('restent deux lignes à la fusion de deux fichiers', () => {
    const a = lecture(['PZ1'], [[fer, [5]]])
    const b = lecture(['PZ2'], [[ferDissous, [0.2]]])
    expect(fusionnerLectures([{ lecture: a, nom: 'a' }, { lecture: b, nom: 'b' }]).lecture.parametres.CM).toHaveLength(2)
  })
})

describe('unités', () => {
  it('lit les écritures des laboratoires', () => {
    expect(facteurUnite('mg/kgMS', 'mg/kg')).toBe(1)
    expect(facteurUnite('mg/kg MS sec', 'mg/kg')).toBe(1)
    expect(facteurUnite('mg/kg m.s.', 'µg/kg')).toBe(1000)
    expect(facteurUnite('µg/litre', 'µg/l')).toBe(1)
    expect(facteurUnite('µg /l (1)', 'mg/l')).toBe(0.001)
    expect(facteurUnite('mg/Nm3', 'µg/m³')).toBe(1000)
    expect(facteurUnite('ng/ml', 'µg/l')).toBe(1)
  })

  it('ne confond pas un résultat exprimé en azote avec l’ion', () => {
    expect(facteurUnite('mg/l N', 'mg/l')).toBeNull()
    expect(facteurUnite('mg N/l', 'mg/l')).toBeNull()
    expect(facteurUnite('mg/l N', 'mg/l', 'Nitrates')).toBeCloseTo(4.4267, 3)
    expect(facteurUnite('mg N-NO3/l', 'mg/l', 'Nitrates')).toBeCloseTo(4.4267, 3)
    expect(facteurUnite('mg/l NO3', 'mg/l', 'Nitrates')).toBe(1)
    expect(facteurUnite('mg/l N', 'mg/l', 'Ammonium')).toBeCloseTo(18.038 / 14.007, 4)
    expect(facteurUnite('mg/l N', 'mg/l', 'Arsenic')).toBeNull()
  })

  it('n’est pas une concentration', () => {
    for (const u of ['%', 'ppmv', 'mV', 'µS/cm', 'unités pH', '-']) expect(lireUnite(u)).toBeNull()
  })

  it('donne les mêmes facteurs à tous les outils', () => {
    expect(facteurPfas('µg/l', 'eau')).toBe(1000)
    expect(facteurPfas('ng/g MS', 'sol')).toBe(1)
    expect(conversionEau('µg/l', null).facteur).toBe(0.001)
    expect(convertirNappe(10, 'mg N/l', 'nitrate', 'Nitrates')).toBeCloseTo(44.27, 1)
  })

  it('convertit les nitrates d’une campagne en N vers la série en NO3 du suivi', () => {
    const no3 = p('Nitrates', '14797-55-8', 'Anions', 'mg/l')
    const enN = p('Nitrates', '14797-55-8', 'Anions', 'mg/l N')
    const b = base([
      { fichier: 'a.xlsx', date: '2024-03-10', lecture: lecture(['PZ1'], [[no3, [44.3]]]) },
      { fichier: 'b.xlsx', date: '2025-03-10', lecture: lecture(['PZ1'], [[enN, [10]]]) },
    ])
    expect(b.composes).toHaveLength(1)
    expect(b.resultats.map((r) => Math.round(r.valeur))).toEqual([44, 44])
  })
})

describe('noms d’ouvrages', () => {
  it('une seule clé, qui ne confond pas S1-1 et S11', () => {
    expect(cleOuvrage('PZ 01')).toBe(cleOuvrage('pz-1'))
    expect(cleOuvrage('S1-1')).not.toBe(cleOuvrage('S11'))
    expect(cleOuvrage('S1-01')).toBe(cleOuvrage('S1 1'))
    expect(cleCampagnes('S1-1')).toBe(cleOuvrage('S1-1'))
    expect(cleControles('S1-1')).toBe(cleOuvrage('S1-1'))
  })

  it('Conditions de la nappe : PZ1 au labo retrouve la fiche PZ01', () => {
    const fiches = [{ ouvrage: 'PZ01', onglet: 'PZ01' }, { ouvrage: 'PZ3', onglet: 'PZ3' }]
    expect(associationAuto('PZ1', fiches)).toBe(associationAuto('PZ01', fiches))
    expect(associationAuto('pz03', fiches)).toBe(associationAuto('PZ3', fiches))
  })

  it('le suivi rattache les échantillons aux points du dossier, comme le dossier', () => {
    const benzene = p('Benzène', '71-43-2', 'BTEX', 'µg/l')
    const points = ['PZ1', 'PZ3'].map((nom) => ({ nom, x93: 0, y93: 0, famille: 'piezometre' }))
    const ls: Lot[] = [
      { id: 'a', fichier: 'a', lecture: lecture(['ERM_PZ03_240310', 'PZ1-HE'], [[benzene, [1, 2]]]), date: '2024-03-10', origineDate: 'rapport', libelle: '', regime: null },
      { id: 'b', fichier: 'b', lecture: lecture(['PZ3', 'PZ1', 'PZ1-D'], [[benzene, [3, 4, 5]]]), date: '2025-03-10', origineDate: 'rapport', libelle: '', regime: null },
    ]
    const b = construireBase({ lots: ls, campagnes: placerLots([], ls), releves: [], ouvragesDecrits: [], corrections: CORRECTIONS_VIDES, pointsDossier: points })
    // PZ1-D (doublon) reste à part, comme dans le dossier.
    expect(b.ouvrages.map((o) => o.cle).sort()).toEqual(['PZ1', 'PZ1D', 'PZ3'])
  })
})

describe('profondeurs', () => {
  const lu = (nom: string) => {
    const p = lireProfondeur(nom)
    return p && `${p.sondage}:${p.haut}-${p.bas}`
  }

  it('Résultats labo et le modèle 3D lisent ce que lit le dossier', () => {
    for (const nom of ['S1 (0,5-1 m)', 'S1 0.5-1.0 m', 'S1_2-2,5', 'S3-0,5-1', 'S3 (3)', 'S3 3 m', 'S1 1.5', 'S3 (10-12,5)', 'SD1 (0.2-0.5)']) {
      const d = profondeurDe(nom, lireProfondeur(nom)?.sondage ?? '')
      expect(lireProfondeur(nom), nom).not.toBeNull()
      expect([lireProfondeur(nom)!.haut, lireProfondeur(nom)!.bas], nom).toEqual([d!.haut, d!.bas])
    }
    expect(lu('S3 3 m')).toBe('S3:3-3')
  })

  it('lit les centimètres', () => {
    expect(lu('S1 (150-200 cm)')).toBe('S1:1.5-2')
    expect(profondeurDe('S1 (30 cm)', 'S1')).toMatchObject({ haut: 0.3, bas: 0.3 })
  })

  it('ne prend pas pour une profondeur ce qui n’en est pas une', () => {
    expect(lu('S1 (150-200)')).toBeNull()
    expect(lu('PZ1-24/03/2025')).toBeNull()
    expect(lu('S1-10')).toBeNull()
    // Un doublon garde son nom : il n'est pas confondu avec l'échantillon.
    expect(lu('MW2 (4-4,5) D')).toBeNull()
  })
})

describe('composés écrits autrement', () => {
  it('une série, que le n° CAS soit donné ou non', () => {
    const avec = p('Tétrachloroéthylène', '127-18-4', 'COHV', 'µg/l')
    const sans = p('PCE', '', 'COHV', 'µg/l')
    const b = base([
      { fichier: 'historique.xlsx', date: '2023-03-10', lecture: lecture(['PZ1'], [[sans, [12]]]) },
      { fichier: 'labo.xlsx', date: '2024-03-10', lecture: lecture(['PZ1'], [[avec, [10]]]) },
    ])
    // (la somme des COHV calculée est une série à part)
    expect(b.composes.filter((c) => !c.calcule).map((c) => c.cle)).toEqual(['127-18-4'])
    expect(b.resultats.filter((r) => r.compose === '127-18-4')).toHaveLength(2)
  })

  it('reconnaît les variantes de nom des laboratoires', () => {
    expect(normaliser('Arsenic (As)')).toBe(normaliser('Arsenic'))
    expect(normaliser('Chrome (Cr) total')).toBe(normaliser('Chrome'))
    expect(normaliser('HCT C10-C40')).toBe(normaliser('Indice hydrocarbures C10-C40'))
    expect(normaliser('Fraction C10-C40')).toBe(normaliser('Hydrocarbures C10-C40'))
    expect(normaliser('Nitrates (NO3)')).toBe(normaliser('Nitrates'))
    // Les locants restent : benzo(b) et benzo(k) sont deux composés.
    expect(normaliser('Benzo(b)fluoranthène')).not.toBe(normaliser('Benzo(k)fluoranthène'))
  })
})

// ---- Campagnes : une seule règle, celle du dossier ------------------------------------------

import { campagneDe, type JeuDonnees } from './dossier/donnees.ts'


const jeu = (id: string, date: string, campagne: string | null = null) =>
  ({ id, date, dateFin: '', type: 'resultats', campagne }) as unknown as JeuDonnees
const lot = (id: string, date: string, campagne?: string) =>
  ({ id, date, campagne, fichier: id, libelle: '', regime: null, origineDate: 'fichier' }) as unknown as Lot
/** Groups of ids, each sorted, whatever the order of the groups. */
const groupes = (g: string[][]) => g.map((x) => [...x].sort().join(',')).sort()
const duDossier = (jeux: JeuDonnees[]) => {
  const m = new Map<string, string[]>()
  for (const [id, c] of campagneDe(jeux)) (m.get(c ?? '') ?? m.set(c ?? '', []).get(c ?? '')!).push(id)
  return groupes([...m.values()])
}
const duSuivi = (lots: Lot[]) => groupes(placerLots([], lots).map((c) => c.lots))

describe('campagnes', () => {
  const calendriers: [string, string[]][] = [
    ['suivi tous les 14 jours', ['2026-03-01', '2026-03-15', '2026-03-29', '2026-04-12']],
    ['deux tournées dans le mois', ['2026-03-02', '2026-03-28']],
    ['à cheval sur deux mois', ['2026-03-28', '2026-04-03']],
    ['suivi hebdomadaire sur trois mois', ['2026-01-05', '2026-01-12', '2026-01-19', '2026-01-26', '2026-02-02', '2026-02-09', '2026-02-16', '2026-02-23', '2026-03-02']],
  ]
  for (const [nom, dates] of calendriers) {
    it(`même regroupement dans le dossier et le Suivi : ${nom}`, () => {
      const ids = dates.map((_, i) => `f${i}`)
      expect(duSuivi(dates.map((d, i) => lot(ids[i], d)))).toEqual(duDossier(dates.map((d, i) => jeu(ids[i], d))))
    })
  }

  it("le Suivi ne dépend pas de l'ordre de dépôt", () => {
    const dates = ['2026-03-29', '2026-03-15', '2026-03-01', '2026-04-12']
    const a = duSuivi(dates.map((d) => lot(d, d)))
    const b = duSuivi([...dates].reverse().map((d) => lot(d, d)))
    expect(a).toEqual(b)
  })

  it('un enchaînement de plus de 31 jours est coupé', () => {
    const dates = ['2026-01-05', '2026-01-19', '2026-02-02', '2026-02-16', '2026-03-02']
    expect(new Set(campagneDe(dates.map((d) => jeu(d, d)))).size).toBeGreaterThan(1)
    expect(placerLots([], dates.map((d) => lot(d, d))).length).toBeGreaterThan(1)
  })

  // c, du 22 mai, ne rejoint pas mars par b, rangé à la main en mars.
  it('un fichier rangé à la main dans une campagne du dossier y reste', () => {
    const c = placerLots([], [lot('a', '2026-03-02', '2026-03'), lot('b', '2026-05-20', '2026-03'), lot('c', '2026-05-22')])
    const mars = c.find((x) => x.dossier === '2026-03')!
    expect(mars.lots.sort()).toEqual(['a', 'b'])
    expect(c.find((x) => x.lots.includes('c'))).not.toBe(mars)
  })
})
