/**
 * Public maps under and over the 2D results map, asked as one image of the
 * view in Lambert 93 (WMS): the map keeps an exact scale, and the exported
 * figure is the one on screen.
 */

import { fromLambert93 } from '../geo.ts'
import { requete } from '../reseau.ts'

export type Fond = 'aucun' | 'plan' | 'ortho' | 'ortho-1950' | 'etat-major' | 'geologie'
export type Superposition = 'geologie' | 'cadastre' | 'hydro' | 'bss'

interface CoucheWms {
  libelle: string
  source: string
  service: string
  couches: string
  format: string
  version?: '1.1.1'
}

const IGN = 'https://data.geopf.fr/wms-r'
const GEOLOGIE: CoucheWms = { libelle: 'Carte géologique 1/50 000', source: 'BRGM, BD Scan-Géol-50', service: 'https://geoservices.brgm.fr/geologie', couches: 'SCAN_D_GEOL50', format: 'image/png' }

export const FONDS: Record<Exclude<Fond, 'aucun'>, CoucheWms> = {
  plan: { libelle: 'Plan IGN', source: 'IGN, Plan IGN', service: IGN, couches: 'GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2', format: 'image/jpeg' },
  ortho: { libelle: 'Photographie aérienne', source: 'IGN, BD ORTHO®', service: IGN, couches: 'ORTHOIMAGERY.ORTHOPHOTOS', format: 'image/jpeg' },
  'ortho-1950': { libelle: 'Photographie aérienne 1950-1965', source: 'IGN, BD ORTHO® historique', service: IGN, couches: 'ORTHOIMAGERY.ORTHOPHOTOS.1950-1965', format: 'image/png' },
  'etat-major': { libelle: 'Carte de l’état-major (1820-1866)', source: 'IGN, carte de l’état-major', service: IGN, couches: 'GEOGRAPHICALGRIDSYSTEMS.ETATMAJOR40', format: 'image/jpeg' },
  geologie: GEOLOGIE,
}

export const SUPERPOSITIONS: Record<Superposition, CoucheWms> = {
  geologie: GEOLOGIE,
  cadastre: { libelle: 'Cadastre', source: 'DGFiP / IGN, Parcellaire Express', service: IGN, couches: 'CADASTRALPARCELS.PARCELLAIRE_EXPRESS', format: 'image/png' },
  hydro: { libelle: 'Cours d’eau et plans d’eau', source: 'IGN, BD TOPO®', service: IGN, couches: 'IGNF_HYDROGRAPHY.HYDROGRAPHY', format: 'image/png' },
  bss: {
    libelle: 'Ouvrages de la BSS',
    source: 'BRGM, banque du sous-sol (InfoTerre)',
    service: 'https://mapsref.brgm.fr/wxs/infoterre/catalogue',
    couches: 'BSS_TOTAL,BSS_SEMIS_2,BSS_SEMIS_1,BSS_SEMIS_0',
    format: 'image/png',
    version: '1.1.1',
  },
}

export interface Emprise {
  xmin: number
  ymin: number
  xmax: number
  ymax: number
}

/** Pixels of the longest side of a requested image. */
const PIXELS = 1800

export function urlCouche(c: CoucheWms, e: Emprise, transparent: boolean): string {
  const [w, h] = [e.xmax - e.xmin, e.ymax - e.ymin]
  const k = PIXELS / Math.max(w, h)
  const q = new URLSearchParams({
    SERVICE: 'WMS',
    VERSION: c.version ?? '1.3.0',
    REQUEST: 'GetMap',
    LAYERS: c.couches,
    STYLES: '',
    [c.version === '1.1.1' ? 'SRS' : 'CRS']: 'EPSG:2154',
    BBOX: [e.xmin, e.ymin, e.xmax, e.ymax].map((v) => v.toFixed(2)).join(','),
    WIDTH: String(Math.round(w * k)),
    HEIGHT: String(Math.round(h * k)),
    FORMAT: transparent ? 'image/png' : c.format,
    ...(transparent ? { TRANSPARENT: 'TRUE' } : {}),
  })
  return `${c.service}?${q}`
}

/** An image as a data URL, which an exported figure can hold; null when its server does not allow it. */
export async function enDonnees(url: string): Promise<string | null> {
  try {
    const r = await requete(url)
    if (!r.ok) return null
    const blob = await r.blob()
    if (!blob.type.startsWith('image/')) return null
    return await new Promise((ok, ko) => {
      const l = new FileReader()
      l.onload = () => ok(l.result as string)
      l.onerror = () => ko(l.error)
      l.readAsDataURL(blob)
    })
  } catch {
    return null
  }
}

export interface OuvrageBss {
  id: string
  indice: string
  nom: string
  nature: string
  profondeur: string
  eau: string
  date: string
  log: boolean
}

/** The BRGM's text answer ("bss_id = 'BSS001ABCD'"), or null when no borehole is there. */
export function lireBss(txt: string): OuvrageBss | null {
  const get = (cle: string) => txt.match(new RegExp(`\\b${cle}\\s*=\\s*'([^']*)'`))?.[1] ?? ''
  const id = get('bss_id')
  const indice = get('indice')
  if (!id && !indice) return null
  return {
    id,
    indice,
    nom: get('nom_local'),
    nature: get('nature'),
    profondeur: get('prof_atteinte'),
    eau: get('prof_eau_sol'),
    date: get('date_realisation'),
    log: /pr.sente/i.test(get('coupe_geologique')) || /pr.sente|valid.e/i.test(get('log_geol_valide')),
  }
}

/** The borehole of the BSS under a point of the map; `mpp`: metres per pixel of the image shown. */
export async function interrogerBss(x: number, y: number, mpp: number): Promise<OuvrageBss | null> {
  const demi = 50 * mpp
  const [o, s] = fromLambert93(x - demi, y - demi)
  const [e, n] = fromLambert93(x + demi, y + demi)
  const c = SUPERPOSITIONS.bss
  const q = new URLSearchParams({
    SERVICE: 'WMS',
    VERSION: '1.1.1',
    REQUEST: 'GetFeatureInfo',
    LAYERS: c.couches,
    QUERY_LAYERS: c.couches,
    STYLES: '',
    SRS: 'EPSG:4326',
    BBOX: [o, s, e, n].join(','),
    WIDTH: '101',
    HEIGHT: '101',
    X: '50',
    Y: '50',
    INFO_FORMAT: 'text/plain',
    FEATURE_COUNT: '1',
  })
  const r = await requete(`${c.service}?${q}`)
  if (!r.ok) throw new Error(`service du BRGM : erreur ${r.status}`)
  return lireBss(await r.text())
}

export const ficheBss = (id: string) => `http://ficheinfoterre.brgm.fr/InfoterreFiche/ficheBss.action?id=${encodeURIComponent(id)}`
