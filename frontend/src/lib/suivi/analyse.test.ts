import { describe, expect, it } from 'vitest'
import { analyser, faitsParFamille, faitsPrincipaux, REGLAGES_DEFAUT } from './analyse.ts'
import { exemple } from './exemple.ts'
import { lireHistorique, lotsHistorique } from './historique.ts'
import { construireBase, CORRECTIONS_VIDES, placerLots } from './modele.ts'

// Le jeu d'exemple est construit avec des évolutions connues : déchloration à la
// source (PZ2), arrivée d'un panache sur PZ4 en 2022, atténuation des BTEX sur PZ5.
function analyseExemple(reglages = REGLAGES_DEFAUT) {
  const f = exemple()
  const base = construireBase({ lots: f.lots, campagnes: placerLots([], f.lots), releves: f.releves, ouvragesDecrits: f.ouvrages, corrections: CORRECTIONS_VIDES })
  return analyser(base, CORRECTIONS_VIDES, reglages)
}

const serie = (a: ReturnType<typeof analyseExemple>, ouvrage: string, compose: string) =>
  a.series.find((s) => s.ouvrage.nom === ouvrage && s.compose.nom === compose)!

describe('analyse du jeu d’exemple', () => {
  const a = analyseExemple()

  it('regroupe les campagnes et les ouvrages', () => {
    expect(a.campagnes).toHaveLength(14)
    expect(a.ouvrages.map((o) => o.nom).sort()).toEqual(['PZ1', 'PZ2', 'PZ3', 'PZ4', 'PZ5'])
  })

  it('retrouve les tendances construites', () => {
    expect(serie(a, 'PZ2', 'Tétrachloroéthylène').classe).toBe('baisse')
    expect(serie(a, 'PZ2', 'Chlorure de vinyle').classe).toBe('hausse')
    expect(serie(a, 'PZ5', 'Benzène').classe).toBe('baisse')
    expect(serie(a, 'PZ1', 'Tétrachloroéthylène').classe).toBe('non-quantifie')
  })

  it('situe le saut de niveau du TCE sur PZ4 entre septembre 2021 et mars 2022', () => {
    expect(serie(a, 'PZ4', 'Trichloroéthylène').rupture?.entre).toEqual(['2021-09-17', '2022-03-12'])
  })

  it('signale le résultat douteux de PZ3', () => {
    expect(serie(a, 'PZ3', 'Tétrachloroéthylène').points.filter((p) => p.atypique).map((p) => p.date)).toEqual(['2021-09-17'])
  })

  it('calcule le sens d’écoulement d’après les cotes', () => {
    expect(a.ecoulement!.azimutMoyen).toBeGreaterThan(135)
    expect(a.ecoulement!.azimutMoyen).toBeLessThan(200)
    expect(a.ecoulement!.ordre[0].ouvrage.nom).toBe('PZ1')
  })

  it('retrouve l’influence des hautes eaux là où l’exemple la met, et seulement là', () => {
    const nettes = a.influences.series.filter((x) => x.verdict === 'nette' && !x.serie.compose.calcule)
    expect(nettes.map((x) => `${x.serie.ouvrage.nom} ${x.serie.compose.nom}`).sort()).toEqual(['PZ2 Trichloroéthylène', 'PZ2 Tétrachloroéthylène', 'PZ3 Tétrachloroéthylène', 'PZ5 Benzène'])
    expect(nettes.every((x) => x.sens === 'haut' && x.regime!.facteur > 1.2)).toBe(true)
    expect(a.influences.regimesDouteux).toEqual([])
    expect(a.faits.some((f) => f.titre.startsWith('Concentrations plus fortes en hautes eaux'))).toBe(true)
  })

  it('signale un résultat conforme mesuré dans le régime le plus favorable', () => {
    const f = exemple()
    const base = construireBase({ lots: f.lots, campagnes: placerLots([], f.lots), releves: f.releves, ouvragesDecrits: f.ouvrages, corrections: CORRECTIONS_VIDES })
    // Dernière campagne en basses eaux ; référence placée juste au-dessus du dernier résultat.
    const s = serie(a, 'PZ2', 'Tétrachloroéthylène')
    const b = analyser(base, { ...CORRECTIONS_VIDES, references: { [s.compose.cle]: s.derniere!.valeur * 1.1 } }, REGLAGES_DEFAUT)
    const x = b.influences.series.find((y) => y.serie.ouvrage.nom === 'PZ2' && y.serie.compose.nom === 'Tétrachloroéthylène')!
    expect(x.attendu).toBeGreaterThan(s.derniere!.valeur * 1.2)
    expect(b.faits.some((y) => y.titre.startsWith('Conforme, mais mesuré en basses eaux'))).toBe(true)
  })

  it('repère des campagnes au régime inversé', () => {
    const f = exemple()
    const base = construireBase({ lots: f.lots.map((l) => ({ ...l, regime: l.regime === 'HE' ? ('BE' as const) : ('HE' as const) })), campagnes: placerLots([], f.lots).map((c) => ({ ...c, regime: c.regime === 'HE' ? ('BE' as const) : ('HE' as const) })), releves: f.releves, ouvragesDecrits: f.ouvrages, corrections: CORRECTIONS_VIDES })
    expect(analyser(base, CORRECTIONS_VIDES, REGLAGES_DEFAUT).influences.regimesDouteux).toHaveLength(5)
  })

  it('ne propose de supprimer que des familles entières ou des ouvrages, jamais l’amont ni ce qui dépasse', () => {
    const verdict = (cible: string) => a.pistes.find((p) => p.cible === cible)?.verdict
    expect(verdict('PZ1')).toBe('conserver')
    expect(verdict('COHV')).toBe('conserver')
    const familles = new Set(a.base.composes.map((c) => c.famille))
    for (const p of a.pistes) expect(p.portee === 'famille' ? familles.has(p.cle) : a.ouvrages.some((o) => o.cle === p.cle)).toBe(true)
    for (const p of a.pistes.filter((x) => x.verdict === 'retirer')) {
      const ss = a.series.filter((s) => !s.compose.terrain && !s.compose.calcule && (p.portee === 'famille' ? s.compose.famille : s.ouvrage.cle) === p.cle)
        .filter((s) => !p.sauf.includes(s.ouvrage.nom))
      expect(ss.every((s) => s.depassements === 0 && s.classe !== 'hausse' && s.classe !== 'hausse-probable')).toBe(true)
    }
  })

  it('limite une famille aux ouvrages qui la justifient', () => {
    // BTEX on PZ5 alone: removable elsewhere, kept there and upgradient.
    const btex = a.pistes.find((p) => p.cible === 'BTEX')!
    expect(btex.verdict).toBe('retirer')
    expect([...btex.sauf].sort()).toEqual(['PZ1', 'PZ5'])
    // COHV on three wells of four: kept everywhere.
    expect(a.pistes.find((p) => p.cible === 'COHV')).toMatchObject({ verdict: 'conserver', sauf: [] })
  })

  it('juge un ouvrage stable et / ou sous les valeurs de référence', () => {
    const v = (nom: string) => a.pistes.find((p) => p.portee === 'ouvrage' && p.cible === nom)!
    // Stable or falling throughout, but above for benzene.
    expect(v('PZ5').verdict).toBe('a-confirmer')
    expect(v('PZ5').texte).toMatch(/stables ou en baisse, mais au-dessus.*Benzène/)
    // Vinyl chloride rising above its reference value.
    expect(v('PZ2').verdict).toBe('conserver')
    // Same well, every reference value far above: stable and below.
    const f = exemple()
    const base = construireBase({ lots: f.lots, campagnes: placerLots([], f.lots), releves: f.releves, ouvragesDecrits: f.ouvrages, corrections: CORRECTIONS_VIDES })
    const haut = analyser(base, { ...CORRECTIONS_VIDES, references: Object.fromEntries(base.composes.map((c) => [c.cle, 1e6])) }, REGLAGES_DEFAUT)
    expect(haut.pistes.find((p) => p.cible === 'PZ5')!.verdict).toBe('retirer')
    // PZ2: vinyl chloride still rises, but far below.
    expect(haut.pistes.find((p) => p.cible === 'PZ2')!.verdict).toBe('a-confirmer')
  })

  it('envisage la suppression d’une famille stable et sous la valeur de référence', () => {
    // Every compound of the family given a reference value far above its results.
    const f = exemple()
    const base = construireBase({ lots: f.lots, campagnes: placerLots([], f.lots), releves: f.releves, ouvragesDecrits: f.ouvrages, corrections: CORRECTIONS_VIDES })
    const metaux = base.composes.filter((c) => c.famille === 'Métaux')
    const lire = (valeur: number) => analyser(base, { ...CORRECTIONS_VIDES, references: Object.fromEntries(metaux.map((c) => [c.cle, valeur])) }, REGLAGES_DEFAUT)
    const bas = lire(1e6).pistes.find((p) => p.cible === 'Métaux')!
    expect(bas.verdict).toBe('retirer')
    // Arsenic rises on PZ4: the family stays there, and upgradient for comparison.
    expect([...bas.sauf].sort()).toEqual(['PZ1', 'PZ4'])
    expect(lire(1e-6).pistes.find((p) => p.cible === 'Métaux')!.verdict).toBe('conserver')
  })

  it('limite les faits marquants à la famille choisie et à dix par niveau', () => {
    const btex = faitsParFamille(a, ['BTEX'])
    expect(btex.length).toBeGreaterThan(0)
    const sommes = a.base.composes.filter((c) => c.calcule === 'BTEX').map((c) => c.cle)
    for (const x of btex) if (x.compose) expect(sommes.includes(x.compose) || a.base.composes.find((c) => c.cle === x.compose)!.famille === 'BTEX').toBe(true)
    const beaucoup = Array.from({ length: 25 }, (_, i) => ({ niveau: i % 2 ? ('alerte' as const) : ('info' as const), titre: `${i}`, detail: '', poids: -i }))
    expect(faitsPrincipaux(beaucoup).map((x) => x.titre)).toEqual(Array.from({ length: 20 }, (_, i) => `${i}`))
  })

  it('résume la déchloration de chaque ouvrage', () => {
    const d = a.degradation.find((x) => x.ouvrage.nom === 'PZ2')!
    expect(d.debut.chlores).toBeGreaterThan(d.fin.chlores)
    expect(d.fin.parts.reduce((x, y) => x + y, 0)).toBeCloseTo(1)
    expect(d.bilan.texte).toMatch(/[Dd]échloration/)
  })

  it('remplit la grille du guide 2022', () => {
    const point = (code: string) => a.grille.find((g) => g.code === code)!
    expect(point('2.a').statut).toBe('ok')
    expect(point('4.6').statut).toBe('non')
    expect(point('A').statut).toBe('ok')
  })

  it('détecte un effet rebond après l’arrêt d’un traitement', () => {
    const r = analyseExemple({ ...REGLAGES_DEFAUT, finTraitement: '2022-01-01' })
    expect(r.rebonds!.campagnesApres).toBe(8)
    expect(r.rebonds!.series.map((s) => s.compose.nom)).toContain('Chlorure de vinyle')
  })
})

describe('tableau historique', () => {
  it('lit un résultat < LQ et regroupe par campagne', () => {
    const grille = [
      ['Ouvrage', 'Date', 'Paramètre', 'Unité', 'Résultat'],
      ['PZ1', '15/03/2021', 'Benzène', 'µg/l', '<0,5'],
      ['PZ2', '15/03/2021', 'Benzène', 'µg/l', 12],
      ['PZ1', '20/09/2021', 'Benzène', 'µg/l', 0.8],
    ]
    const h = lireHistorique([{ nom: 'Résultats', grille }])!
    expect(h.lignes).toHaveLength(3)
    expect(h.lignes[0].mesure).toMatchObject({ valeur: 0.5, inferieur: true })
    const lots = lotsHistorique(h)
    expect(lots.map((l) => l.date)).toEqual(['2021-03-15', '2021-09-20'])
  })
})

describe('points d’investigation du dossier', () => {
  const f = exemple()
  // Wells described without coordinates nor measuring point; the dossier gives them, names written otherwise.
  const sansCoordonnees = f.ouvrages.map((o) => ({ ...o, x: null, y: null, repere: null }))
  const points = [
    { nom: 'Pz01', x93: 652300, y93: 6862420, repere: 54.2 },
    { nom: 'pz-2', x93: 652355, y93: 6862305 },
  ]
  const base = (ouvragesDecrits: typeof f.ouvrages) =>
    construireBase({ lots: f.lots, campagnes: placerLots([], f.lots), releves: [], ouvragesDecrits, corrections: CORRECTIONS_VIDES, pointsDossier: points })

  it('reprend les coordonnées et la cote du repère des ouvrages qui n’en ont pas', () => {
    const b = base(sansCoordonnees)
    expect(b.ouvrages.find((o) => o.nom === 'PZ1')).toMatchObject({ x: 652300, y: 6862420, repere: 54.2 })
    expect(b.ouvrages.find((o) => o.nom === 'PZ2')).toMatchObject({ x: 652355, y: 6862305, repere: null })
    expect(b.notes.join(' ')).toMatch(/Coordonnées de 2 ouvrages reprises des points d'investigation du dossier/)
  })

  it('ne mélange pas deux systèmes : les coordonnées des fichiers l’emportent toutes', () => {
    const autreSysteme = sansCoordonnees.map((o, i) => (i === 2 ? { ...o, x: 1652430, y: 8190000 } : o))
    const b = base(autreSysteme)
    expect(b.ouvrages.find((o) => o.nom === 'PZ1')).toMatchObject({ x: null, y: null })
  })
})
