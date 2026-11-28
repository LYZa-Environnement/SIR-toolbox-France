/**
 * Order-of-magnitude costs of the soil to excavate, route by route: the
 * tonnage (volume in place × density), the acceptance price at the
 * receiving site, the transport (price per tonne and kilometre × distance
 * to the site, by road when known, else as the crow flies times a detour
 * factor), the earthworks. The prices are the user's (quotes, framework
 * contracts): none is given by default. For the cost–benefit balance of the
 * management plan (méthodologie nationale, avril 2017, § 3.1.2), the cost
 * of each cut-off is set against the share of the mass removed — as the
 * BRGM / UPDS illustration does with the ratio « % masse / % coût »
 * (journée technique SSP du 30 septembre 2015). Pure.
 */

import { masseKg, type Bloc, type Bilan } from './bilan.ts'
import { ORDRE_FILIERES, type Filiere } from './filieres.ts'

export interface Prix {
  /** Acceptance price by route (€/t, taxes such as the TGAP included as quoted). */
  acceptation: Partial<Record<Filiere, number | null>>
  /** €/t/km. */
  transport: number | null
  /** Excavation and loading (€/m³ in place). */
  terrassement: number | null
  /** Road distance / straight-line distance, when the road distance is not known. */
  detour: number
  /** Payload of a truck (t). */
  chargeUtile: number
}

export const PRIX_DEFAUT: Prix = { acceptation: {}, transport: null, terrassement: null, detour: 1.3, chargeUtile: 25 }

/** The site chosen for a route and how far it is. */
export interface Destination {
  nom: string
  /** Straight-line distance (km). */
  km: number
  /** Road distance, when asked (km). */
  routeKm?: number | null
}

export interface LigneCout {
  filiere: Filiere
  volume: number
  tonnage: number
  rotations: number
  destination: Destination | null
  /** Distance used (km), one way. */
  distance: number | null
  distanceRoutiere: boolean
  acceptation: number | null
  transport: number | null
  terrassement: number | null
  total: number | null
  /** What is missing for a total. */
  manque: string[]
}

export interface Estimation {
  lignes: LigneCout[]
  volume: number
  tonnage: number
  total: number
  /** Every line has its price. */
  complet: boolean
}

export const tonnage = (volume: number, densiteHumide: number) => volume * densiteHumide

export function estimer(volumes: Partial<Record<Filiere, number>>, densiteHumide: number, prix: Prix, destinations: Partial<Record<Filiere, Destination | null>>): Estimation {
  const lignes: LigneCout[] = []
  for (const f of ORDRE_FILIERES) {
    const volume = volumes[f] ?? 0
    if (volume <= 0) continue
    const t = tonnage(volume, densiteHumide)
    const d = destinations[f] ?? null
    const routiere = d?.routeKm != null
    const distance = d ? (routiere ? d.routeKm! : d.km * prix.detour) : null
    const pa = prix.acceptation[f] ?? null
    const manque: string[] = []
    if (f === 'indetermine') manque.push('filière à déterminer (analyses à compléter)')
    if (pa === null && f !== 'indetermine') manque.push('prix d’acceptation')
    if (prix.transport !== null && distance === null) manque.push('installation de destination')
    const acceptation = pa === null ? null : t * pa
    const transport = prix.transport === null || distance === null ? null : t * prix.transport * distance
    const terrassement = prix.terrassement === null ? null : volume * prix.terrassement
    const parts = [acceptation, transport, terrassement]
    lignes.push({
      filiere: f,
      volume,
      tonnage: t,
      rotations: Math.ceil(t / Math.max(1, prix.chargeUtile)),
      destination: d,
      distance,
      distanceRoutiere: routiere,
      acceptation,
      transport,
      terrassement,
      total: manque.length ? null : parts.reduce<number>((s, x) => s + (x ?? 0), 0),
      manque,
    })
  }
  return {
    lignes,
    volume: lignes.reduce((s, l) => s + l.volume, 0),
    tonnage: lignes.reduce((s, l) => s + l.tonnage, 0),
    total: lignes.reduce((s, l) => s + (l.acceptation ?? 0) + (l.transport ?? 0) + (l.terrassement ?? 0), 0),
    complet: lignes.every((l) => l.total !== null),
  }
}

export interface PointCout {
  seuil: number
  volume: number
  partMasse: number
  partVolume: number
  cout: number
  complet: boolean
}

/** For each cut-off, the soil at or above it: its volume, the share of the mass removed, its cost. */
export function coutsParSeuil(
  liste: Bloc[],
  seuils: number[],
  total: Pick<Bilan, 'volume' | 'masse'>,
  densites: { seche: number; humide: number },
  prix: Prix,
  destinations: Partial<Record<Filiere, Destination | null>>,
): PointCout[] {
  return [...new Set(seuils)]
    .sort((a, b) => a - b)
    .map((seuil) => {
      const volumes: Partial<Record<Filiere, number>> = {}
      let masse = 0
      let volume = 0
      for (const b of liste) {
        if (b.valeur < seuil) continue
        volumes[b.filiere] = (volumes[b.filiere] ?? 0) + b.volume
        masse += masseKg(b.volume, b.valeur, densites.seche)
        volume += b.volume
      }
      const e = estimer(volumes, densites.humide, prix, destinations)
      return {
        seuil,
        volume,
        partMasse: total.masse ? masse / total.masse : 0,
        partVolume: total.volume ? volume / total.volume : 0,
        cout: e.total,
        complet: e.complet,
      }
    })
}
