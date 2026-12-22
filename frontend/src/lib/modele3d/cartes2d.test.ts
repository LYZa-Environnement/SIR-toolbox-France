import { describe, expect, it } from 'vitest'
import { assembler } from './assemblage.ts'
import { cadreCartes, carteSvg, cartesPanache, plancheSvg } from './cartes2d.ts'
import { exemple } from './exemple.ts'
import { RAPPORT_ANISOTROPIE } from './hydrogeologie.ts'
import { construireModele, nappeCampagne, panache } from './modele.ts'

describe('cartes 2D du panache', () => {
  const d = assembler([exemple()])
  const m = construireModele(d, { sansGeologie: true })
  const base = d.base!
  const pce = base.composes.find((c) => c.nom === 'Tétrachloroéthylène')!
  const cartes = cartesPanache(m, base, pce.cle, [], { lineaire: false, anisotropie: true, azimutDefaut: null, garder: null })
  const echelle = { reference: 10, lineaire: false, min: 1, max: 1000 }

  it('donne une carte par campagne analysée, dans l’ordre', () => {
    const analysees = base.campagnes.filter((c) => base.resultats.some((r) => r.campagne === c.id && r.compose === pce.cle))
    expect(cartes.map((c) => c.campagne)).toEqual(analysees.map((c) => c.id))
    expect(cartes.length).toBeGreaterThan(2)
  })

  it('reprend le champ de la vue 3D', () => {
    const c = cartes[cartes.length - 1]
    const azimut = nappeCampagne(m, base, c.campagne).ecoulement!.azimut
    const p = panache(m, base, pce.cle, c.campagne, false, false, { anisotropie: { azimut, rapport: RAPPORT_ANISOTROPIE } })
    expect(c.champ).toEqual(p.champ)
  })

  it('dessine toutes les cartes sur la même emprise', () => {
    const cadre = cadreCartes(m, cartes)
    for (const c of cartes) for (const v of c.valeurs) expect(v.x > cadre.xmin && v.x < cadre.xmax && v.y > cadre.ymin && v.y < cadre.ymax).toBe(true)
    const svgs = cartes.map((carte) => carteSvg({ modele: m, carte, cadre, echelle, unite: 'µg/l', largeur: 600, detail: true, isopiezes: true }))
    expect(new Set(svgs.map((s) => s.match(/viewBox="[^"]+"/)![0])).size).toBe(1)
    expect(svgs.join('')).not.toMatch(/NaN|undefined|Infinity/)
    const p = plancheSvg({ modele: m, cartes, cadre, echelle, unite: 'µg/l', titre: 'Essai', legende: [] })
    expect(p.svg.match(/<clipPath/g)).toHaveLength(cartes.length)
  })
})
