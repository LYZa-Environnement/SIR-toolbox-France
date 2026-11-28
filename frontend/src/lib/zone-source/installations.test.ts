import { describe, expect, it } from 'vitest'
import { haversineMeters } from '../geo'
import { coutsParSeuil, estimer, PRIX_DEFAUT } from './couts'
import { aConfirmer, centresRecherche, filieresDeRubrique, lireInstallation, plusProches, RAYON_REQUETE_M, rubriquesDe } from './installations'
import type { Bloc } from './bilan'

const icpe = (o: Record<string, unknown>) => ({ raisonSociale: 'Site', commune: 'Ville', latitude: 45.7, longitude: 4.9, regime: 'Enregistrement', etatActivite: 'En fonctionnement', codeAIOT: '0001', ...o })

describe('installations de traitement', () => {
  it('lit les rubriques quelle que soit leur écriture', () => {
    expect(rubriquesDe({ rubriques: [{ numeroRubrique: '2760', alinea: '3' }] })).toEqual([{ numero: '2760', alinea: '3' }])
    expect(rubriquesDe({ rubriques: ['2760-2', '2790'] })).toEqual([
      { numero: '2760', alinea: '2' },
      { numero: '2790', alinea: '' },
    ])
    expect(rubriquesDe({})).toEqual([])
  })

  it('associe les rubriques aux filières', () => {
    expect(filieresDeRubrique('2760', '1')?.filieres).toContain('isdd')
    expect(filieresDeRubrique('2760', '2')?.filieres).toEqual(['isdnd'])
    expect(filieresDeRubrique('2760', '3')?.sures).toEqual(['isdi'])
    expect(filieresDeRubrique('2770', '')?.filieres).toEqual(['thermique'])
    expect(filieresDeRubrique('2791', '')?.sures).toEqual([])
    expect(filieresDeRubrique('1510', '')).toBeNull()
  })

  it('retient une ISDI, l’ISDI+ restant à confirmer', () => {
    const i = lireInstallation(icpe({ rubriques: [{ numeroRubrique: '2760', alinea: '3' }] }))!
    expect(i.filieres).toEqual(['isdi', 'isdi-plus'])
    expect(aConfirmer(i, 'isdi')).toBe(false)
    expect(aConfirmer(i, 'isdi-plus')).toBe(true)
    expect(i.ficheUrl).toContain('0001')
  })

  it('écarte les sites non classés, arrêtés ou sans rubrique de déchets', () => {
    expect(lireInstallation(icpe({ regime: 'Non ICPE', rubriques: ['2760-3'] }))).toBeNull()
    expect(lireInstallation(icpe({ etatActivite: 'En cessation d’activité', rubriques: ['2760-3'] }))).toBeNull()
    expect(lireInstallation(icpe({ rubriques: ['1510'] }))).toBeNull()
  })

  it('reconnaît un biocentre à son nom', () => {
    const i = lireInstallation(icpe({ raisonSociale: 'Biocentre des Alpes', rubriques: ['2791'] }))!
    expect(i.filieres).toContain('biocentre')
    expect(aConfirmer(i, 'biocentre')).toBe(true)
  })

  it('précise une installation de stockage IED par sa rubrique 2760', () => {
    const i = lireInstallation(icpe({ rubriques: ['3540', '2760-2'] }))!
    expect(i.filieres).toEqual(['isdnd'])
  })

  it('couvre le disque de recherche sans trou', () => {
    expect(centresRecherche(45.7, 4.9, 15)).toHaveLength(1)
    const centres = centresRecherche(45.7, 4.9, 50)
    // Every point of the 50 km disc lies within 20 km of a centre.
    for (let k = 0; k < 72; k++)
      for (const d of [10, 30, 49.9]) {
        const t = (2 * Math.PI * k) / 72
        const lat = 45.7 + (d * Math.sin(t)) / 111.32
        const lon = 4.9 + (d * Math.cos(t)) / (111.32 * Math.cos((45.7 * Math.PI) / 180))
        const plus = Math.min(...centres.map((c) => haversineMeters(lat, lon, c.lat, c.lon)))
        expect(plus).toBeLessThanOrEqual(RAYON_REQUETE_M + 50)
      }
  })

  it('trie les plus proches par filière', () => {
    const a = lireInstallation(icpe({ codeAIOT: 'A', latitude: 45.8, rubriques: ['2760-3'] }))!
    const b = lireInstallation(icpe({ codeAIOT: 'B', latitude: 45.71, rubriques: ['2760-3'] }))!
    expect(plusProches([a, b], 'isdi', 45.7, 4.9).map((x) => x.id)).toEqual(['georisques:B', 'georisques:A'])
  })
})

describe('coûts', () => {
  const prix = { ...PRIX_DEFAUT, acceptation: { isdi: 10, biocentre: 50 }, transport: 0.1, terrassement: 5 }

  it('chiffre une filière', () => {
    // 100 m³ × 1,8 t/m³ = 180 t ; acceptation 180 × 10 = 1 800 € ; transport 180 × 0,1 × (20 × 1,3) = 468 € ; terrassement 100 × 5 = 500 €.
    const e = estimer({ isdi: 100 }, 1.8, prix, { isdi: { nom: 'ISDI', km: 20 } })
    const l = e.lignes[0]
    expect(l.tonnage).toBeCloseTo(180, 9)
    expect(l.acceptation).toBeCloseTo(1800, 9)
    expect(l.transport).toBeCloseTo(468, 9)
    expect(l.total).toBeCloseTo(2768, 9)
    expect(l.rotations).toBe(8)
    expect(e.complet).toBe(true)
  })

  it('préfère la distance par la route', () => {
    const e = estimer({ isdi: 100 }, 1.8, prix, { isdi: { nom: 'ISDI', km: 20, routeKm: 30 } })
    expect(e.lignes[0].transport).toBeCloseTo(180 * 0.1 * 30, 9)
    expect(e.lignes[0].distanceRoutiere).toBe(true)
  })

  it('signale ce qui manque', () => {
    const e = estimer({ isdd: 10, indetermine: 5 }, 1.8, prix, {})
    expect(e.complet).toBe(false)
    expect(e.lignes.find((l) => l.filiere === 'isdd')?.manque).toContain('prix d’acceptation')
    expect(e.lignes.find((l) => l.filiere === 'indetermine')?.total).toBeNull()
  })

  it('met en regard coût et masse retirée selon le seuil', () => {
    const bs: Bloc[] = [
      { tranche: 0, maille: 0, aire: 10, volume: 10, valeur: 1000, filiere: 'biocentre', forme: { x: 0, y: 0, cote: 1 } },
      { tranche: 0, maille: 1, aire: 10, volume: 90, valeur: 10, filiere: 'isdi', forme: { x: 0, y: 0, cote: 1 } },
    ]
    // Masses (ρ = 1,5): 10 × 1,5 × 1 000 × 10⁻³ = 15 kg ; 90 × 1,5 × 10 × 10⁻³ = 1,35 kg.
    const p = coutsParSeuil(bs, [500, 0], { volume: 100, masse: 16.35 }, { seche: 1.5, humide: 1.8 }, { ...prix, transport: null, terrassement: null }, {})
    expect(p[1].seuil).toBe(500)
    expect(p[1].partMasse).toBeCloseTo(15 / 16.35, 9)
    // 10 m³ × 1,8 × 50 € = 900 €.
    expect(p[1].cout).toBeCloseTo(900, 9)
    expect(p[0].cout).toBeCloseTo(900 + 90 * 1.8 * 10, 9)
  })
})
