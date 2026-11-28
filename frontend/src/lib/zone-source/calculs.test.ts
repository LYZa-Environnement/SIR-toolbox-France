import { describe, expect, it } from 'vitest'
import { CRITERES_ISDI, type VerdictISDI } from '../resultats/expert/isdi'
import { bilan, blocs, cadre, lireTranches, mailles, masseKg, seuilsProposes, volumesParTranche, zoneAuDessus, type EchantillonIndicateur } from './bilan'
import { arrondiLisible, bornesParDefaut, distribution, percentile, quantileNormal, ruptures } from './distribution'
import { classerVerdict, CRITERES_DEFAUT, filiereCommune } from './filieres'
import { aire, aireEmprise, cercle, decouperDemiPlan, empriseDe, enveloppe, thiessen, type Anneau } from './geometrie'

const carre = (x0: number, y0: number, c: number): Anneau => [
  [x0, y0],
  [x0 + c, y0],
  [x0 + c, y0 + c],
  [x0, y0 + c],
]

describe('géométrie', () => {
  it('découpe un carré par un demi-plan', () => {
    // x ≤ 4 within the 10 × 10 square: 4 × 10 = 40 m².
    expect(aire(decouperDemiPlan(carre(0, 0, 10), 1, 0, 4))).toBeCloseTo(40, 9)
    expect(decouperDemiPlan(carre(0, 0, 10), 1, 0, -1)).toEqual([])
  })

  it('compte un trou dans l’emprise', () => {
    // 10 × 10 with a 2 × 2 hole: 100 − 4 = 96 m².
    expect(aireEmprise(empriseDe([carre(0, 0, 10), carre(4, 4, 2)]))).toBeCloseTo(96, 9)
  })

  it('partage un carré entre deux sondages', () => {
    // Sites at x = 2,5 and 7,5: the bisector x = 5 halves the square, 50 m² each.
    const c = thiessen(
      [
        [2.5, 5],
        [7.5, 5],
      ],
      empriseDe([carre(0, 0, 10)]),
    )
    expect(c.map((x) => x.aire)).toEqual([expect.closeTo(50, 9), expect.closeTo(50, 9)])
  })

  it('limite une cellule à la portée du sondage', () => {
    // Reach 1 m: the 48-gon circumscribed to the circle, area n·r²·tan(π/n) = 48·tan(π/48) ≈ 3,1461 m².
    const c = thiessen([[5, 5]], empriseDe([carre(0, 0, 10)]), 1)
    expect(c[0].aire).toBeCloseTo(48 * Math.tan(Math.PI / 48), 6)
    expect(aire(cercle(0, 0, 1))).toBeCloseTo(Math.PI, 1)
  })

  it('trace l’enveloppe convexe', () => {
    expect(aire(enveloppe([[0, 0], [10, 0], [10, 10], [0, 10], [5, 5]]))).toBeCloseTo(100, 9)
  })
})

const ech = (cle: string, x: number, y: number, de: number, a: number, valeur: number): EchantillonIndicateur => ({
  cle,
  forage: cle,
  id: `${cle} (${de}-${a})`,
  x,
  y,
  de,
  a,
  valeur,
  mesure: valeur,
  inferieur: false,
  brut: String(valeur),
})

describe('bilan massique', () => {
  // Two boreholes splitting a 10 × 10 site, two 1-m slices: four 50 m³ blocks.
  // A: 1 000 mg/kg (0–1 m), 100 (1–2 m); B: 100 and 100.
  const echantillons = [ech('A', 2.5, 5, 0, 1, 1000), ech('A', 2.5, 5, 1, 2, 100), ech('B', 7.5, 5, 0, 1, 100), ech('B', 7.5, 5, 1, 2, 100)]
  const tranches = [0, 1, 2]
  const ms = mailles(echantillons, tranches, 'moyenne')
  const c = cadre({ parcelles: [carre(0, 0, 10)] }, echantillons, { portee: 100, marge: null })
  const bs = blocs(ms, tranches, c, 'thiessen')
  const b = bilan(bs, [0, 500], 1.5)

  it('découpe le site en blocs de 50 m³', () => {
    expect(bs).toHaveLength(4)
    for (const x of bs) expect(x.volume).toBeCloseTo(50, 9)
  })

  it('calcule la masse de polluant', () => {
    // 50 m³ × 1,5 t/m³ × 1 000 mg/kg × 10⁻³ = 75 kg ; the others 7,5 kg each: 97,5 kg.
    expect(masseKg(50, 1000, 1.5)).toBeCloseTo(75, 9)
    expect(b.masse).toBeCloseTo(97.5, 9)
    expect(b.volume).toBeCloseTo(200, 9)
    // (50 × 1 000 + 150 × 100) / 200 = 325 mg/kg.
    expect(b.moyenne).toBeCloseTo(325, 9)
  })

  it('dresse la courbe de Pareto et le tableau par gamme', () => {
    // The first block: 25 % of the volume, 75 / 97,5 = 76,9 % of the mass.
    expect(b.courbe[1].volume).toBeCloseTo(0.25, 9)
    expect(b.courbe[1].masse).toBeCloseTo(75 / 97.5, 9)
    const haut = b.classes[1]
    expect(haut.de).toBe(500)
    expect(haut.partMasse).toBeCloseTo(75 / 97.5, 9)
    // Ratio of the shares: 0,769 / 0,25 = 3,08.
    expect(haut.rapport).toBeCloseTo(75 / 97.5 / 0.25, 9)
    expect(b.classes[0].partVolumeCumulee).toBeCloseTo(1, 9)
  })

  it('délimite la zone au-dessus du seuil', () => {
    const z = zoneAuDessus(bs, 500, 1.5, 2, b)
    expect(z.volume).toBeCloseTo(50, 9)
    expect(z.masse).toBeCloseTo(75, 9)
    expect(z.parTranche[0].volume).toBeCloseTo(50, 9)
    expect(z.parTranche[1].volume).toBe(0)
  })

  it('propose des seuils de coupure', () => {
    const s = seuilsProposes(b, 2, [])
    // Mean 325 → 300 ; 2 × 325 = 650 → 700 ; 80 % of the mass is reached with the 100 mg/kg blocks.
    expect(s.find((x) => x.id === 'coude')?.valeur).toBe(300)
    expect(s.find((x) => x.id === 'ratio')?.valeur).toBe(700)
    expect(s.find((x) => x.id === 'pareto80')?.exact).toBe(100)
  })

  it('pondère les échantillons par l’épaisseur commune avec la tranche', () => {
    // 0–0,5 m at 0 and 0,5–1,5 m at 200: in 0–1 m, (0,5 × 0 + 0,5 × 200) / 1 = 100.
    const m = mailles([ech('C', 0, 0, 0, 0.5, 0), ech('C', 0, 0, 0.5, 1.5, 200)], [0, 1, 2], 'moyenne')
    expect(m[0].valeur).toBeCloseTo(100, 9)
    expect(m[1].valeur).toBeCloseTo(200, 9)
    expect(mailles([ech('C', 0, 0, 0, 0.5, 0), ech('C', 0, 0, 0.5, 1.5, 200)], [0, 1], 'max')[0].valeur).toBe(200)
  })

  it('donne les volumes par tranche et par filière', () => {
    const v = volumesParTranche(bs, tranches, null)
    expect(v[0].volume).toBeCloseTo(100, 9)
    expect(v[0].parFiliere.indetermine).toBeCloseTo(100, 9)
    expect(volumesParTranche(bs, tranches, 500)[0].volume).toBeCloseTo(50, 9)
  })

  it('converge avec l’inverse des distances sur une grille', () => {
    const g = blocs(ms, tranches, c, 'idw')
    const total = g.reduce((s, x) => s + x.volume, 0)
    // About 200 m³: the cells whose centre falls inside the square.
    expect(total).toBeGreaterThan(190)
    expect(total).toBeLessThan(210)
  })

  it('lit les tranches saisies', () => {
    expect(lireTranches('0 ; 0,5 ; 1 ; 2')).toEqual([0, 0.5, 1, 2])
    expect(lireTranches('2 1 0')).toEqual([0, 1, 2])
    expect(lireTranches('1')).toBeNull()
  })
})

describe('distribution', () => {
  it('donne les quantiles de la loi normale', () => {
    expect(quantileNormal(0.975)).toBeCloseTo(1.959964, 5)
    expect(quantileNormal(0.5)).toBeCloseTo(0, 9)
  })

  it('calcule les centiles comme un tableur', () => {
    // PERCENTILE({1;2;3;4}; 0,75) = 3,25.
    expect(percentile([1, 2, 3, 4], 0.75)).toBeCloseTo(3.25, 9)
  })

  it('arrondit à une valeur lisible', () => {
    expect(arrondiLisible(325)).toBe(300)
    expect(arrondiLisible(5300)).toBe(5000)
    expect(arrondiLisible(0.24)).toBe(0.25)
  })

  it('trouve la rupture entre deux populations', () => {
    // 20 results around 10 mg/kg, 20 around 10 000: one break between 20 and 5 000.
    const bas = Array.from({ length: 20 }, (_, i) => 5 + i * 0.75)
    const hauts = Array.from({ length: 20 }, (_, i) => 5000 + i * 500)
    const r = ruptures([...bas, ...hauts])
    expect(r.length).toBeGreaterThanOrEqual(1)
    expect(r.some((x) => x > 20 && x < 5000)).toBe(true)
    // A single log-normal population: no break.
    const une = Array.from({ length: 40 }, (_, i) => 10 ** quantileNormal((i + 0.5) / 40))
    expect(ruptures(une)).toEqual([])
  })

  it('résume la distribution', () => {
    const d = distribution([1, 2, 3, 4].map((valeur) => ({ valeur, inferieur: valeur === 1 })))!
    expect(d.n).toBe(4)
    expect(d.quantifies).toBe(3)
    expect(d.points[3].frequence).toBe(100)
    expect(d.moyenne).toBe(2.5)
  })

  it('propose des bornes de gammes', () => {
    expect(bornesParDefaut(3, 900, [500])).toEqual([0, 5, 10, 20, 50, 100, 200, 500])
  })
})

/** An ISDI verdict from mg/kg values; missing criteria when not given. */
function verdict(valeurs: Partial<Record<string, number>>, complet = true): VerdictISDI {
  const resultats: VerdictISDI['resultats'] = {}
  for (const c of CRITERES_ISDI) {
    const v = valeurs[c.code] ?? (complet ? c.valeur / 10 : undefined)
    resultats[c.code] =
      v === undefined
        ? { mesure: null, affichage: 'n.a.', statut: 'manquant' }
        : { mesure: { brut: String(v), valeur: v, inferieur: false }, affichage: String(v).replace('.', ','), statut: v > c.valeur ? 'depassement' : 'conforme' }
  }
  const declassants = CRITERES_ISDI.filter((c) => resultats[c.code].statut === 'depassement').map((c) => c.libelle)
  const manquants = CRITERES_ISDI.filter((c) => resultats[c.code].statut === 'manquant').map((c) => c.libelle)
  return { echantillon: 'E', resultats, admissible: declassants.length ? false : manquants.length ? null : true, declassants, manquants, remarques: [] }
}

describe('filières', () => {
  const classer = (v: Partial<Record<string, number>>, lix: Record<string, number> = {}, complet = true) => classerVerdict(verdict(v, complet), lix, CRITERES_DEFAUT).filiere

  it('oriente vers l’ISDI quand tous les critères sont respectés', () => {
    expect(classer({})).toBe('isdi')
  })

  it('oriente vers l’ISDI+ dans la limite du facteur 3 sur la lixiviation', () => {
    // Antimony on eluate 0,1 mg/kg: above 0,06 (ISDI), under 3 × 0,06 = 0,18.
    expect(classer({ Sb: 0.1 }, { Sb: 0.1 })).toBe('isdi-plus')
    // 0,3 mg/kg: beyond 0,18, under 0,7 (ISDND).
    expect(classer({ Sb: 0.3 }, { Sb: 0.3 })).toBe('isdnd')
  })

  it('n’adapte pas les hydrocarbures : biocentre, puis traitement thermique au-delà de ses limites', () => {
    expect(classer({ HCT: 800 })).toBe('biocentre')
    expect(classer({ HCT: 20000 })).toBe('thermique')
  })

  it('suit les seuils de lixiviation ISDND et ISDD', () => {
    // Antimony 1 mg/kg: above 0,7 (ISDND), under 5 (ISDD).
    expect(classer({ Sb: 1 }, { Sb: 1 })).toBe('isdd')
    // Lead 60 mg/kg: above 50 (ISDD).
    expect(classer({ Pb: 60 }, { Pb: 60 })).toBe('stabilisation')
  })

  it('détruit les PCB au-delà de 50 mg/kg', () => {
    expect(classer({ PCB: 60 })).toBe('thermique')
  })

  it('laisse indéterminé un pack incomplet sans dépassement', () => {
    expect(classer({ HCT: 100 }, {}, false)).toBe('indetermine')
    // A known exceedance gives a minimum route.
    expect(classer({ HCT: 800 }, {}, false)).toBe('biocentre')
  })

  it('retient la filière la plus contraignante d’un sondage dans une tranche', () => {
    expect(filiereCommune(['isdi', 'isdnd'])).toBe('isdnd')
    expect(filiereCommune(['isdi', 'indetermine'])).toBe('indetermine')
    expect(filiereCommune(['isdd', 'indetermine'])).toBe('isdd')
    expect(filiereCommune([])).toBe('indetermine')
  })
})
