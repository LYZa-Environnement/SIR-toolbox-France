import { describe, expect, it } from 'vitest'
import { reference } from '../suivi/analyse.ts'
import { assembler } from './assemblage.ts'
import { exemple } from './exemple.ts'
import { construireModele } from './modele.ts'
import { carteParcelle, cartesParcelle, composesADessiner, emprise, ESTIME, HORS_PARCELLE, NON_ESTIME } from './parcelle.ts'

describe('concentrations interpolées sur la parcelle', () => {
  const d = assembler([exemple()])
  const base = d.base!
  const m = construireModele(d)
  const pce = base.composes.find((c) => c.cas === '127-18-4')!
  const ref = reference(pce, d.corrections)!.valeur
  const derniere = base.campagnes[base.campagnes.length - 1]

  it('champ sur la grille de la parcelle, rien d’estimé hors de portée des ouvrages', () => {
    const c = carteParcelle(m, base, pce.cle, derniere.id, m.parcelles!, ref)!
    expect(c.grille.nx).toBeGreaterThan(60)
    const n = (k: number) => [...c.etat].filter((x) => x === k).length
    const cellule = c.grille.dx * c.grille.dy
    expect(c.aireParcelle).toBeCloseTo((n(ESTIME) + n(NON_ESTIME)) * cellule)
    expect(c.aireEstimee).toBeCloseTo(n(ESTIME) * cellule)
    expect(n(HORS_PARCELLE)).toBeGreaterThan(0)
    // Values only where estimated.
    for (let q = 0; q < c.champ.length; q++) expect(Number.isFinite(c.champ[q])).toBe(c.etat[q] === ESTIME)
    // PZ2 and PZ3 exceed the value: part of the parcel does too, the line of the value is drawn.
    expect(c.aireDepasse!).toBeGreaterThan(0)
    expect(c.aireDepasse!).toBeLessThanOrEqual(c.aireEstimee)
    expect(c.isolignes.some((l) => l.role === 'reference' && l.segments.length > 0)).toBe(true)
    expect(c.max!).toBeGreaterThan(ref)
  })

  it('le choix des composés : celui affiché, puis ceux au-dessus de leur valeur', () => {
    const refDe = (cle: string) => {
      const k = base.composes.find((x) => x.cle === cle)
      return k && !k.terrain ? (reference(k, d.corrections)?.valeur ?? null) : null
    }
    const liste = composesADessiner(base, derniere.id, refDe, null)
    expect(liste).toContain(pce.cle)
    expect(liste.length).toBeLessThanOrEqual(4)
    // The highest ratio to the value first.
    const rapport = (cle: string) => Math.max(...base.resultats.filter((r) => r.compose === cle && r.campagne === derniere.id && !r.inferieur).map((r) => r.valeur / refDe(cle)!))
    for (let i = 1; i < liste.length; i++) expect(rapport(liste[i])).toBeLessThanOrEqual(rapport(liste[i - 1]))
    // The compound shown comes first.
    expect(composesADessiner(base, derniere.id, refDe, pce.cle)[0]).toBe(pce.cle)
    expect(composesADessiner(base, derniere.id, refDe, 'autre', 2)[0]).toBe('autre')
    const cartes = cartesParcelle(m, base, [{ cle: pce.cle, reference: ref, lineaire: false }, { cle: 'inconnu', reference: null, lineaire: false }], derniere.id, m.parcelles!)
    expect(cartes.map((c) => c.compose)).toEqual([pce.cle])
  })

  it('emprise des anneaux', () => {
    expect(emprise([[[0, 0], [10, 0], [10, 5]]], 1)).toEqual({ xmin: -1, xmax: 11, ymin: -1, ymax: 6 })
  })
})
