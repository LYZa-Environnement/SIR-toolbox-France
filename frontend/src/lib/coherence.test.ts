/**
 * Cohérence des données d'un outil à l'autre (audit de décembre 2026,
 * docs/audit-donnees.md) : unités, noms d'ouvrages et de composés,
 * profondeurs. Chaque cas est un libellé réel de laboratoire ou de terrain.
 */
import { describe, expect, it } from 'vitest'
import type { Lecture, Mesure, Parametre } from './resultats/parse.ts'
import { cleCompose } from './resultats/campagnes.ts'
import { fusionnerLectures } from './resultats/fusion.ts'
import { facteurUnite } from './resultats/guides.ts'
import { lireUnite } from './unites.ts'
import { facteurUnite as facteurPfas } from './pfas/lecture.ts'
import { conversionEau } from './rejets/unites.ts'
import { convertir as convertirNappe } from './nappe/parametres.ts'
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
