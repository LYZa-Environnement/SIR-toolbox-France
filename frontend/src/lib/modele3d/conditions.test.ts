import { describe, expect, it } from 'vitest'
import { assembler } from './assemblage.ts'
import { bordPanache, classeProcessus, conditionsOuvrages, familleDe, lectureZones, recoupement, zonesNappe } from './conditions.ts'
import { exemple } from './exemple.ts'
import { construireModele, panache } from './modele.ts'

describe('conditions de la nappe sur le modèle', () => {
  const d = assembler([exemple()])
  const m = construireModele(d)
  const base = d.base!
  const derniere = base.campagnes.at(-1)!.id
  const premiere = base.campagnes[0].id

  it('lit chaque ouvrage : terrain des fiches et indicateurs redox du laboratoire', () => {
    const c = conditionsOuvrages(m, base, derniere)
    expect(c.map((o) => o.nom)).toEqual(['PZ1', 'PZ2', 'PZ3', 'PZ4', 'PZ5'])
    const pz1 = c.find((o) => o.nom === 'PZ1')!
    const pz2 = c.find((o) => o.nom === 'PZ2')!
    // PZ1: about 6.5 mg/l of oxygen, +160 mV: oxidising; nitrate 28 mg/l, no iron: oxic.
    expect(pz1.etat).toBe('oxydant')
    expect(pz1.processus).toBe('oxique')
    expect(pz1.table.nitrate!.valeur).toBeGreaterThan(15)
    // PZ2 in 2025: about 0.6 mg/l, −180 mV: reducing (or weakly, with the noise of the oxygen); iron and sulfate present.
    expect(['reducteur', 'faiblement-reducteur']).toContain(pz2.etat)
    expect(pz2.geochimie).toBe(true)
    expect(pz2.table.fe2!.source).not.toBe('Fiche de prélèvement')
    // Sulfate present and iron mobilised, no sulfide analysed: iron or sulfate reduction.
    expect(['fe-so4', 'mixte']).toContain(pz2.processus)
  })

  it('sans géochimie (2019) : le processus en zone anoxique reste non identifié', () => {
    const c = conditionsOuvrages(m, base, premiere)
    expect(c.every((o) => !o.geochimie)).toBe(true)
    expect(c.find((o) => o.nom === 'PZ1')!.processus).toBe('oxique')
  })

  it('zones de l’état physico-chimique : réductrices autour de PZ2, oxydantes autour de PZ1', () => {
    const z = zonesNappe(m, base, derniere, 'etat')!
    const g = m.sol
    const zoneEn = (nom: string) => {
      const p = m.points.find((x) => x.nom === nom)!
      const i = Math.round((p.x - g.x0) / g.dx)
      const j = Math.round((p.y - g.y0) / g.dy)
      return z.zones[z.noeuds[j * g.nx + i]].id
    }
    expect(zoneEn('PZ1')).toBe('oxydant')
    expect(['reducteur', 'faiblement-reducteur']).toContain(zoneEn('PZ2'))
    // Classes in order, from the most reducing; areas add up to the zoned nodes.
    const ordre = ['reducteur', 'faiblement-reducteur', 'transition', 'moderement-oxydant', 'oxydant', 'discordant', 'indetermine']
    const ids = z.zones.map((x) => ordre.indexOf(x.id))
    expect([...ids].sort((a, b) => a - b)).toEqual(ids)
    const zones = [...z.noeuds].filter((k) => k >= 0).length
    expect(z.zones.reduce((s, x) => s + x.aire, 0)).toBeCloseTo(zones * g.dx * g.dy, 6)
    expect(z.zones.find((x) => x.id === 'oxydant')!.ouvrages).toContain('PZ1')
  })

  it('zones du processus redox : chaque nœud prend l’ouvrage le plus proche', () => {
    const z = zonesNappe(m, base, derniere, 'processus')!
    const g = m.sol
    const p = m.points.find((x) => x.nom === 'PZ1')!
    const q = Math.round((p.y - g.y0) / g.dy) * g.nx + Math.round((p.x - g.x0) / g.dx)
    expect(z.zones[z.noeuds[q]].id).toBe('oxique')
    expect(z.notes).toEqual([])
  })

  it('panache posé sur les zones : PCE surtout en eau réductrice', () => {
    const z = zonesNappe(m, base, derniere, 'etat')!
    const pce = base.composes.find((c) => c.nom === 'Tétrachloroéthylène')!
    const p = panache(m, base, pce.cle, derniere)
    const r = recoupement(z, p.champ!, 10, m.sol.dx * m.sol.dy)!
    expect(r.aire).toBeGreaterThan(0)
    expect(r.parZone.reduce((a, b) => a + b, 0)).toBeCloseTo(r.aire, 6)
    expect(r.reducteur! + r.oxydant!).toBeLessThanOrEqual(1 + 1e-9)
    const phrases = lectureZones(z, { nom: pce.nom, famille: familleDe(pce), r })
    expect(phrases.some((s) => s.includes('Le panache de Tétrachloroéthylène'))).toBe(true)
    expect(familleDe(pce)).toBe('cohv')
    expect(familleDe({ famille: 'BTEX', nom: 'Benzène' })).toBe('hydrocarbures')
  })
})

describe('bord du panache', () => {
  it('les nœuds au-dessus de la valeur qui touchent un nœud en dessous', () => {
    // 4 × 3 grid, log10 values; reference 10 (log 1).
    const champ = Float64Array.from([0, 0, 0, 0, 0, 2, 2, 0, 0, 2, Number.NaN, 0])
    expect([...bordPanache(champ, 4, 3, 10)]).toEqual([0, 0, 0, 0, 0, 1, 1, 0, 0, 1, 0, 0])
  })
})

describe('classes des processus redox', () => {
  it('regroupe les processus du classeur USGS', () => {
    const r = (categorie: string, processus: string) => ({ categorie, processus, detail: '', manquants: [] })
    expect(classeProcessus(r('Oxique (terrain)', 'O₂'))).toBe('oxique')
    expect(classeProcessus(r('Mixte (oxique-anoxique)', 'O₂-Fe(III)/SO₄'))).toBe('mixte')
    expect(classeProcessus(r('Anoxique', 'NO₃'))).toBe('no3')
    expect(classeProcessus(r('Anoxique', 'Fe(III)/SO₄ ou CH₄gen'))).toBe('fe-so4')
    expect(classeProcessus(r('Anoxique', 'CH₄gen'))).toBe('ch4')
    expect(classeProcessus(r('Anoxique (terrain)', 'Non identifiable'))).toBe('anoxique')
    expect(classeProcessus(r('Non déterminé', '—'))).toBe('indetermine')
  })
})
