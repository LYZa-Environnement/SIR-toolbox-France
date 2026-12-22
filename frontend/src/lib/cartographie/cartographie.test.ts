import { beforeAll, describe, expect, test } from 'vitest'
import { preparerDonnees } from '../modele3d/calcul'
import { exemple } from '../modele3d/exemple'
import { cadrer, contour, croisements, defautsPlacement, DIMENSIONS_COURBE, grandeurAuto, camembertSvg, carteSvg, courbeSvg, denominateur, domaine, FORMATS, hautRond, longueurEchelle, mppPour, placerVignettes, versFeuille, versTerrain, type OptionsCarte } from './carte'
import { boitesParAnnee, camemberts, memeUnite, seriesReunies, donneesCarto, facteursParts, famillesParts, groupesAxe, ordreDegradation, parametreParDefaut, principaux, series, type DonneesCarto, type JeuCarto, type ParametreCarto } from './donnees'
import { lireBss, SUPERPOSITIONS, urlCouche } from './fonds'
import { isopiezesCarte } from './isopiezes'

const param = (cle: string, unite = 'µg/l', ref: number | null = null, somme = false): ParametreCarto => ({ cle, nom: cle.toUpperCase(), famille: 'COHV', unite, somme, concentration: true, reference: ref === null ? null : { valeur: ref, source: 'test' }, quantifies: 1 })
const jeu: JeuCarto = {
  matrice: 'eau',
  points: [{ cle: 'PZ1', nom: 'PZ1', x: 0, y: 0 }],
  sansCoordonnees: [],
  campagnes: ['c1', 'c2'].map((id, i) => ({ id, date: `202${4 + i}-03-01`, libelle: id })),
  parametres: [param('a', 'µg/l', 50), param('b', 'mg/l'), param('ph', '-')],
  mesures: [
    { point: 'PZ1', parametre: 'a', campagne: 'c1', date: '2024-03-01', valeur: 100, inferieur: false },
    { point: 'PZ1', parametre: 'b', campagne: 'c1', date: '2024-03-01', valeur: 0.3, inferieur: false },
    { point: 'PZ1', parametre: 'a', campagne: 'c2', date: '2025-03-01', valeur: 20, inferieur: false },
    { point: 'PZ1', parametre: 'b', campagne: 'c2', date: '2025-03-01', valeur: 0.01, inferieur: true },
  ],
}
const toutes = new Set(['c1', 'c2'])

describe('valeurs de la carte', () => {
  test('camembert : unités réunies, non quantifié compté zéro, dépassement', () => {
    const [a, b] = jeu.parametres
    const max = camemberts(jeu, [a, b], toutes, 'max').get('PZ1')!
    expect(max.parts.map((p) => p.valeur)).toEqual([100, 300])
    expect(max.total).toBe(400)
    expect(max.parts[0].depasse).toBe(true)
    const d = camemberts(jeu, [a, b], toutes, 'derniere').get('PZ1')!
    expect(d).toMatchObject({ date: '2025-03-01', total: 20 })
    expect(d.parts[1]).toMatchObject({ quantifie: false, valeur: 0 })
    expect(d.parts[0].depasse).toBe(false)
    expect(camemberts(jeu, [a, b], toutes, 'moyenne').get('PZ1')!.total).toBe(60 + 150)
  })
  test('une unité qui ne s’additionne pas est écartée ; les campagnes choisies seules', () => {
    expect(facteursParts(jeu.parametres).get('ph')).toBeNull()
    expect(camemberts(jeu, jeu.parametres, new Set(['c1']), 'derniere').get('PZ1')!.total).toBe(400)
    expect(series(jeu, 'a', new Set(['c2'])).get('PZ1')).toHaveLength(1)
  })
})

describe('lecture des graphiques', () => {
  const serie = (max: number, inferieur = false) => [{ point: '', parametre: 'a', campagne: 'c1', date: '2024-01-01', valeur: max, inferieur }]
  test('deux axes quand les teneurs s’écartent, un seul sinon', () => {
    const g = groupesAxe(new Map([['A', serie(404)], ['B', serie(30)], ['C', serie(19)], ['D', serie(0.5, true)]]), false)!
    expect([...g]).toEqual([['A', 'fort'], ['B', 'faible'], ['C', 'faible'], ['D', 'faible']])
    const proches = new Map([['A', serie(40)], ['B', serie(15)]])
    expect(groupesAxe(proches, false)).toBeNull()
    expect(groupesAxe(proches, true)!.get('B')).toBe('faible')
  })
  test('boxplot : quartiles par année, non quantifiés à la LQ', () => {
    const l = [['2024-01-01', 1], ['2023-02-01', 10], ['2023-05-01', 20], ['2023-08-01', 30], ['2023-11-01', 50]].map(([date, valeur]) => ({ point: '', parametre: 'a', campagne: '', date: date as string, valeur: valeur as number, inferieur: valeur === 1 }))
    const [a, b] = boitesParAnnee(l)
    expect(a).toMatchObject({ annee: 2023, min: 10, q1: 17.5, mediane: 25, q3: 35, max: 50 })
    expect(b).toMatchObject({ annee: 2024, min: 1, q1: 1, mediane: 1, q3: 1, max: 1 })
    const svg = courbeSvg('A', l, { forme: 'boites', series: [{ parametre: param('a', 'µg/l', 40), couleur: 0 }], log: false, axe: l, groupe: null, debut: '2023-02-01', fin: '2024-01-01' })
    expect(svg.match(/mesures\) : médiane/g)).toHaveLength(1)
    expect(svg.match(/<circle/g)).toHaveLength(5)
    expect(svg).not.toMatch(/NaN|undefined/)
  })
  test('plusieurs composés sur un graphique : une unité, une couleur et une valeur de comparaison chacun', () => {
    const [a, , ph] = jeu.parametres
    const b = param('b', 'mg/l', 0.05)
    const reunis = memeUnite([a, b, ph])
    expect(reunis.map((x) => [x.parametre.cle, x.parametre.unite, x.parametre.reference?.valeur])).toEqual([['a', 'µg/l', 50], ['b', 'µg/l', 50]])
    const m = seriesReunies(jeu, [a, b, ph], toutes).get('PZ1')!
    expect(m.map((x) => x.valeur)).toEqual([100, 20, 300, 10])
    const o = { series: reunis.map((x, couleur) => ({ parametre: x.parametre, couleur })), log: false, axe: m, groupe: null, debut: '2024-03-01', fin: '2025-03-01' }
    const svg = courbeSvg('PZ1', m, { ...o, forme: 'courbe' })
    expect(svg.match(/<polyline/g)).toHaveLength(2)
    expect(svg.match(/stroke-dasharray="5 5"/g)).toHaveLength(2)
    expect(svg + courbeSvg('PZ1', m, { ...o, forme: 'boites' })).not.toMatch(/NaN|undefined/)
  })
  test('composés des parents aux produits de dégradation, dans l’ordre', () => {
    const l = ['Benzène', 'Chlorure de vinyle', 'Éthène', 'cis-1,2-Dichloroéthylène', 'Trichloroéthylène', 'Tétrachloroéthylène'].map((nom) => ({ nom }))
    expect(ordreDegradation(l).map((x) => x.nom)).toEqual(['Tétrachloroéthylène', 'Trichloroéthylène', 'cis-1,2-Dichloroéthylène', 'Chlorure de vinyle', 'Éthène', 'Benzène'])
  })
})

describe('géométrie', () => {
  test('échelle imprimée et aller-retour', () => {
    const v = { cx: 650000, cy: 6860000, mpp: mppPour(500) }
    expect(denominateur(v)).toBe(500)
    // 297 mm at 1/500: 148.5 m.
    expect(FORMATS.paysage.l * v.mpp).toBeCloseTo(148.5)
    const [X, Y] = versFeuille(v, 'paysage', 650010, 6860020)
    const [x, y] = versTerrain(v, 'paysage', X, Y)
    expect([x, y].map(Math.round)).toEqual([650010, 6860020])
    expect(Y).toBeLessThan(FORMATS.paysage.h / 2)
    expect([0.05, 0.125, 0.3].map(longueurEchelle)).toEqual([10, 20, 50])
  })
  test('graphiques placés sans se recouvrir', () => {
    const v = [0, 1, 2, 3, 4, 5].map((i) => ({ cle: `P${i}`, X: 560 + i * 14, Y: 400 + (i % 2) * 20, l: 176, h: 112 }))
    const d = placerVignettes(v, v.map((p) => [p.X, p.Y]), [], FORMATS.paysage, { surPoint: false })
    const b = v.map((p) => ({ x: p.X + d[p.cle].dx, y: p.Y + d[p.cle].dy }))
    for (let i = 0; i < 6; i++) for (let j = 0; j < i; j++) expect(Math.abs(b[i].x - b[j].x) >= 175 || Math.abs(b[i].y - b[j].y) >= 111).toBe(true)
  })
  test('graphiques hors de la parcelle quand il y a la place', () => {
    const [x0, y0, x1, y1] = [400, 250, 800, 560]
    const v = [0, 1, 2, 3].map((i) => ({ cle: `P${i}`, X: 450 + i * 90, Y: 300 + (i % 2) * 180, l: 176, h: 112 }))
    const d = placerVignettes(v, v.map((p) => [p.X, p.Y]), [], FORMATS.paysage, { surPoint: false, eviter: [[[x0, y0], [x1, y0], [x1, y1], [x0, y1]]] })
    for (const p of v) {
      const [X, Y] = [p.X + d[p.cle].dx, p.Y + d[p.cle].dy]
      expect(X + 88 <= x0 + 1 || X - 88 >= x1 - 1 || Y + 56 <= y0 + 1 || Y - 56 >= y1 - 1).toBe(true)
    }
  })
  test('parcelle dégagée, sans recouvrement, même avec vingt ouvrages', () => {
    const f = FORMATS.paysage
    const parcelle: [number, number][] = [[380, 270], [800, 270], [800, 590], [380, 590]]
    const boites = [{ x: 14, y: 14, l: 420, h: 70 }, { x: 14, y: 560, l: 350, h: 254 }, { x: 1100, y: 14, l: 74, h: 90 }, { x: 934, y: 766, l: 240, h: 48 }]
    const pts = Array.from({ length: 20 }, (_, i) => [410 + (i % 5) * 90 + (i % 3) * 7, 300 + Math.floor(i / 5) * 80] as [number, number])
    const v = (k: number) => pts.map(([X, Y], i) => ({ cle: `P${i}`, X, Y, l: DIMENSIONS_COURBE.l * k, h: DIMENSIONS_COURBE.h * k }))
    const essai = (k: number) => defautsPlacement(v(k), placerVignettes(v(k), pts, boites, f, { surPoint: false, eviter: [parcelle] }), boites, f, [parcelle])
    const k = grandeurAuto(essai)
    expect(essai(k)).toBe(0)
    expect(k).toBeGreaterThan(0.5)
  })
  test('les traits de rappel ne se croisent pas', () => {
    // Repeatable pseudo-random sites.
    let g = 7
    const alea = () => (g = (g * 16807) % 2147483647) / 2147483647
    const parcelle: [number, number][] = [[380, 270], [800, 270], [800, 590], [380, 590]]
    const reste: string[] = []
    for (let essai = 0; essai < 24; essai++) {
      const pts = Array.from({ length: 5 + (essai % 4) * 5 }, () => [390 + alea() * 400, 280 + alea() * 300] as [number, number])
      const v = pts.map(([X, Y], i) => ({ cle: `P${i}`, X, Y, l: 110, h: 70 }))
      const d = placerVignettes(v, pts, [], FORMATS.paysage, { surPoint: false, eviter: [parcelle] })
      if (defautsPlacement(v, d, [], FORMATS.paysage, [parcelle])) reste.push(`${essai} : ${croisements(v, d)}`)
    }
    expect(reste).toEqual([])
  })
  test('contour des points, faute de parcelle', () => {
    expect(contour([[0, 0], [10, 0], [5, 5], [10, 10], [0, 10]])).toHaveLength(4)
    expect(contour([[0, 0], [1, 1]])).toEqual([])
  })
  test('disque centré sur son point, texte dessous compris', () => {
    const d = placerVignettes([{ cle: 'A', X: 500, Y: 400, l: 60, h: 120, centre: 40 }], [[500, 400]], [], FORMATS.paysage, { surPoint: true })
    expect(400 + d.A.dy - 60 + 40).toBe(400)
  })
  test('hauts d’axe ronds', () => expect([404, 19.4, 0.5, 100, 0].map(hautRond)).toEqual([500, 20, 0.5, 100, 1]))
  test('valeur de comparaison sur l’axe, sauf très au-dessus des valeurs', () => {
    expect(domaine([1, 8], [10], { log: false, zero: true })).toMatchObject({ min: 0, refs: [10] })
    expect(domaine([1, 8], [10, 1000], { log: false, zero: true }).refs).toEqual([10])
    expect(domaine([1, 8], [1000], { log: true, zero: true }).refs).toEqual([1000])
    expect(domaine([5, 5], [], { log: false, zero: false }).max).toBeGreaterThan(5)
  })
})

describe('sur l’exemple', () => {
  let d: DonneesCarto
  const donnees = () => preparerDonnees([exemple()], [])!
  beforeAll(() => {
    d = donneesCarto(donnees(), { metaux: 'sur site', repere: 'r1' })
  })
  test('trois matrices placées, paramètres et familles proposés', () => {
    expect(d.georef).toBe(true)
    expect(Object.keys(d.jeux).sort()).toEqual(['eau', 'gaz', 'sol'])
    const eau = d.jeux.eau!
    expect(eau.points.length).toBeGreaterThan(3)
    expect(eau.campagnes.length).toBeGreaterThan(5)
    expect(eau.parametres.find((p) => p.cle === parametreParDefaut(eau))!.reference).not.toBeNull()
    const f = famillesParts(eau)
    expect(f.length).toBeGreaterThan(0)
    expect(principaux(eau, f[0], 7).length).toBeGreaterThan(1)
  })
  test('carte complète : XML bien formé, noms échappés, nord et échelle', () => {
    const eau = d.jeux.eau!
    const p = eau.parametres.find((x) => x.cle === parametreParDefaut(eau))!
    const m = series(eau, p.cle, new Set(eau.campagnes.map((c) => c.id)))
    const [cle, l] = [...m][0]
    const o: OptionsCarte = {
      vue: cadrer(eau.points, [], 'paysage'), format: 'paysage', points: eau.points, decalages: {}, parcelles: [], isopiezes: null, titre: 'A & <B>', sousTitre: '', legende: [{ type: 'texte', texte: 'x' }], nord: true, echelle: true, georef: true, sources: [],
      vignettes: [{ cle, l: 176, h: 112, svg: courbeSvg('PZ<1>', l, { forme: 'courbe', series: [{ parametre: p, couleur: 0 }], log: false, axe: l, groupe: 'fort', debut: l[0].date, fin: l[l.length - 1].date }) }],
    }
    const svg = carteSvg(o, [{ href: 'https://a.fr/?a=1&b=2', opacite: 1, emprise: { xmin: 0, ymin: 0, xmax: 1, ymax: 1 } }])
    expect(svg).toContain('A &amp; &lt;B&gt;')
    expect(svg).toContain('a=1&amp;b=2')
    expect(svg).toMatch(/imprimé en A4/)
    expect(svg).not.toMatch(/NaN|Infinity|undefined/)
  })
  test('camembert vide et plein sans valeur aberrante', () => {
    const o = { tranches: [{ parametre: param('a'), couleur: 0 }], unite: 'µg/l', maxTotal: 0 }
    expect(camembertSvg('PZ1', { parts: [{ parametre: 'a', valeur: 0, quantifie: false, depasse: false }], total: 0, date: '' }, o)).toContain('non quantifié')
    expect(camembertSvg('PZ1', { parts: [{ parametre: 'a', valeur: 4, quantifie: true, depasse: true }], total: 4, date: '' }, { ...o, maxTotal: 4 })).not.toMatch(/NaN|undefined/)
  })
  test('isopièzes en Lambert 93, au droit des ouvrages', () => {
    const src = donnees()
    const i = isopiezesCarte(src, src.base!.campagnes[src.base!.campagnes.length - 1].id)!
    expect(i.n).toBeGreaterThan(2)
    const s = i.lignes.flatMap((l) => l.segments)
    expect(s.length).toBeGreaterThan(0)
    const p = d.jeux.eau!.points[0]
    expect(Math.hypot(s[0][0] - p.x, s[0][1] - p.y)).toBeLessThan(1000)
  })
})

test('services publics : adresse d’une couche, lecture d’un ouvrage de la BSS', () => {
  const u = new URL(urlCouche(SUPERPOSITIONS.bss, { xmin: 0, ymin: 0, xmax: 200, ymax: 100 }, true))
  expect(Object.fromEntries(u.searchParams)).toMatchObject({ SRS: 'EPSG:2154', WIDTH: '1800', HEIGHT: '900', TRANSPARENT: 'TRUE' })
  expect(lireBss("bss_id = 'BSS001ABCD'\nindice = '04817X1698'\nprof_atteinte = '12'\ncoupe_geologique = 'présente'")).toMatchObject({ id: 'BSS001ABCD', profondeur: '12', log: true })
  expect(lireBss('no features were found')).toBeNull()
})
