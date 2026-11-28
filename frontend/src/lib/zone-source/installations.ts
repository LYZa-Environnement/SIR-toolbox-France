/**
 * Treatment and disposal sites around the site, for the routes of the
 * excavated soil: the installations classées of Géorisques (API v1,
 * `installations_classees`, the endpoint lib/georisques.ts and the
 * standalone page already call) read by their rubriques of the ICPE
 * nomenclature (annexe à l'article R. 511-9 du code de l'environnement):
 *
 * - 2760-1 hazardous-waste landfill (ISDD), 2760-2 non-hazardous-waste
 *   landfill (ISDND), 2760-3 inert-waste landfill (ISDI);
 * - 2770 thermal treatment of hazardous waste, 2771 of non-hazardous waste,
 *   3520 incineration (IED);
 * - 2790 treatment of hazardous waste, 2791 of non-hazardous waste, 3510 and
 *   3532 (IED): biocentres, stabilisation and physico-chemical units among
 *   many others — to be confirmed with the site;
 * - 3540 landfill (IED), when no 2760 alinea says which.
 *
 * A rubrique says what a site may do, not that it takes excavated soil, nor
 * at which conditions: each one's arrêté préfectoral and acceptance
 * conditions decide (an ISDI takes « ISDI+ » soil only when its arrêté
 * raises the limits). Distances: as the crow flies, and by road on demand
 * (IGN Géoplateforme route service). The search radius of the API is
 * capped (20 km, as the standalone page uses it): a wider search is made of
 * several circles.
 */

import { haversineMeters } from '../geo.ts'
import { requete } from '../reseau.ts'
import type { Filiere } from './filieres.ts'

export interface Installation {
  id: string
  nom: string
  commune: string
  adresse: string | null
  lat: number
  lon: number
  /** Routes the site may take. */
  filieres: Filiere[]
  /** Rubriques read ("2760-3", "2790"). */
  rubriques: string[]
  regime: string | null
  etat: string | null
  source: 'georisques' | 'saisie'
  ficheUrl: string | null
  /** Routes a precise rubrique gives; the others come from a broad rubrique or the name, to be confirmed. */
  sures: Filiere[]
  /** Road distance from the site, when asked (km). */
  routeKm?: number | null
  routeMin?: number | null
}

/** What a rubrique, with its alinea, tells of the routes. */
export function filieresDeRubrique(numero: string, alinea: string): { filieres: Filiere[]; sures: Filiere[] } | null {
  const a = alinea.replace(/[^0-9a-z]/gi, '').toLowerCase()
  switch (numero) {
    case '2760':
      if (a.startsWith('1')) return { filieres: ['isdd', 'stabilisation'], sures: ['isdd'] }
      if (a.startsWith('2')) return { filieres: ['isdnd'], sures: ['isdnd'] }
      // « ISDI+ » only when the site's arrêté préfectoral raises the limits.
      if (a.startsWith('3')) return { filieres: ['isdi', 'isdi-plus'], sures: ['isdi'] }
      return null
    case '2770':
      return { filieres: ['thermique'], sures: ['thermique'] }
    case '3520':
      return { filieres: ['thermique'], sures: a.startsWith('b') ? ['thermique'] : [] }
    case '2771':
      return { filieres: ['thermique'], sures: [] }
    case '2790':
    case '3510':
      return { filieres: ['biocentre', 'stabilisation'], sures: [] }
    case '2791':
    case '3532':
      return { filieres: ['biocentre'], sures: [] }
    case '3540':
      return { filieres: ['isdnd', 'isdd'], sures: [] }
    default:
      return null
  }
}

const NOM_BIOCENTRE = /bio[\s-]*centre|biotertre|traitement\s+des\s+(terres|sols)|terres\s+pollu|sols\s+pollu|d[ée]pollution\s+des\s+sols/i
const NOM_ISDI = /\bISDI\b|d[ée]chets\s+inertes/i
const NOM_ISDD = /\bISDD\b|d[ée]chets\s+dangereux/i
const ETEINTE = /cessation|arr[êe]t|ferm|r[ée]colement|non\s+construit|abandon/i

type Json = Record<string, unknown>
const texte = (v: unknown): string | null => (v === null || v === undefined || v === '' ? null : String(v))
const nombre = (v: unknown): number | null => {
  const n = typeof v === 'string' ? Number(v.replace(',', '.')) : v
  return typeof n === 'number' && Number.isFinite(n) ? n : null
}

/** The rubriques of an API record, whatever the spelling of the fields. */
export function rubriquesDe(item: Json): { numero: string; alinea: string }[] {
  const liste = [item.rubriques, item.rubriquesIC, item.rubriques_ic, item.listeRubriques].find(Array.isArray) as unknown[] | undefined
  if (!liste) return []
  return liste.flatMap((r) => {
    if (typeof r === 'string' || typeof r === 'number') {
      const m = String(r).match(/(\d{4})(?:[\s.-]*([0-9][0-9a-z.-]*))?/i)
      return m ? [{ numero: m[1], alinea: m[2] ?? '' }] : []
    }
    if (!r || typeof r !== 'object') return []
    const o = r as Json
    const brut = texte(o.numeroRubrique ?? o.numero_rubrique ?? o.numero ?? o.rubrique ?? o.code ?? o.codeRubrique) ?? ''
    const m = brut.match(/(\d{4})(?:[\s.-]*([0-9][0-9a-z.-]*))?/i)
    if (!m) return []
    const alinea = texte(o.alinea ?? o.alineaRubrique ?? o.alinea_rubrique) ?? m[2] ?? ''
    return [{ numero: m[1], alinea }]
  })
}

/**
 * A record of `installations_classees` as a treatment site, or null when it
 * is not one (no waste rubrique, nor a name that says so), is not classified
 * or has stopped.
 */
export function lireInstallation(item: Json): Installation | null {
  const lat = nombre(item.latitude)
  const lon = nombre(item.longitude)
  if (lat === null || lon === null) return null
  const regime = texte(item.regime)
  if (regime && /^non\s*icpe$/i.test(regime)) return null
  const etat = texte(item.etatActivite)
  if (etat && ETEINTE.test(etat)) return null
  const nom = texte(item.raisonSociale) ?? texte(item.nom) ?? 'Établissement'
  const rubriques = rubriquesDe(item)
  // A 3540 landfill whose 2760 alinea is given: the alinea says which landfill it is.
  const avec2760 = rubriques.some((r) => r.numero === '2760' && filieresDeRubrique(r.numero, r.alinea))
  const filieres = new Set<Filiere>()
  const sures = new Set<Filiere>()
  const ecrites: string[] = []
  for (const r of rubriques) {
    const f = filieresDeRubrique(r.numero, r.alinea)
    if (!f) continue
    ecrites.push(r.alinea ? `${r.numero}-${r.alinea}` : r.numero)
    if (r.numero === '3540' && avec2760) continue
    f.filieres.forEach((x) => filieres.add(x))
    f.sures.forEach((x) => sures.add(x))
  }
  // The name, when the rubriques say nothing or only a broad treatment.
  if (NOM_BIOCENTRE.test(nom)) filieres.add('biocentre')
  if (!rubriques.length) {
    if (NOM_ISDI.test(nom)) filieres.add('isdi')
    else if (NOM_ISDD.test(nom) && /stockage/i.test(nom)) filieres.add('isdd')
  }
  if (!filieres.size) return null
  const code = texte(item.codeAIOT)
  return {
    id: `georisques:${code ?? `${lat},${lon}`}`,
    nom,
    commune: texte(item.commune) ?? '',
    adresse: [texte(item.adresse1), texte(item.codePostal)].filter(Boolean).join(', ') || null,
    lat,
    lon,
    filieres: [...filieres],
    rubriques: ecrites,
    regime,
    etat,
    source: 'georisques',
    ficheUrl: code ? `https://www.georisques.gouv.fr/risques/installations/donnees/details/${encodeURIComponent(code)}` : null,
    sures: [...sures],
  }
}

// ---- Search -------------------------------------------------------------------------------

const BASE = 'https://georisques.gouv.fr/api/v1/installations_classees'
/** Radius of one query (m): the cap the standalone page applies. */
export const RAYON_REQUETE_M = 20000
const TAILLE_PAGE = 100
const PAGES_MAX = 30

/**
 * Centres of the circles that cover a disc of `rayonKm` around the site: a
 * hexagonal grid spaced √3 times the radius of a query, which leaves no gap.
 */
export function centresRecherche(lat: number, lon: number, rayonKm: number): { lat: number; lon: number }[] {
  const r = RAYON_REQUETE_M / 1000
  if (rayonKm <= r) return [{ lat, lon }]
  const pas = Math.sqrt(3) * r
  const kmLat = 111.32
  const kmLon = 111.32 * Math.cos((lat * Math.PI) / 180)
  const centres: { lat: number; lon: number }[] = []
  const n = Math.ceil((rayonKm + r) / pas) + 1
  for (let j = -n; j <= n; j++)
    for (let i = -n; i <= n; i++) {
      // Axial coordinates of a hexagonal lattice.
      const x = pas * (i + j / 2)
      const y = pas * ((Math.sqrt(3) / 2) * j)
      if (Math.hypot(x, y) > rayonKm + r * 0.5) continue
      centres.push({ lat: lat + y / kmLat, lon: lon + x / kmLon })
    }
  return centres
}

export interface Recherche {
  installations: Installation[]
  /** Queries cut short by the page cap: sites may be missing there. */
  tronquee: boolean
  /** Queries that failed. */
  echecs: number
  requetes: number
  /** Records read that carried no rubrique at all: the API may not give them in lists. */
  sansRubriques: number
  lus: number
}

async function pages(lat: number, lon: number, rayon: number, signal?: AbortSignal): Promise<{ items: Json[]; tronquee: boolean }> {
  const items: Json[] = []
  for (let page = 1; page <= PAGES_MAX; page++) {
    const url = `${BASE}?latlon=${lon.toFixed(5)},${lat.toFixed(5)}&rayon=${Math.round(rayon)}&page=${page}&page_size=${TAILLE_PAGE}`
    const r = await requete(url, { signal })
    if (!r.ok) throw new Error(`Géorisques : réponse ${r.status}`)
    const j = (await r.json()) as Json
    const data = Array.isArray(j.data) ? (j.data as Json[]) : []
    items.push(...data)
    const total = typeof j.total_pages === 'number' ? j.total_pages : 1
    if (page >= total || !data.length) return { items, tronquee: false }
  }
  return { items, tronquee: true }
}

/** Treatment sites within `rayonKm` of the site, nearest first. */
export async function chercherInstallations(lat: number, lon: number, rayonKm: number, signal?: AbortSignal, progression?: (faites: number, total: number) => void): Promise<Recherche> {
  const centres = centresRecherche(lat, lon, rayonKm)
  const rayon = Math.min(RAYON_REQUETE_M, rayonKm * 1000)
  const trouvees = new Map<string, Installation>()
  let tronquee = false
  let echecs = 0
  let faites = 0
  let sansRubriques = 0
  let lus = 0
  // Three queries at a time: a wide search is a few dozen requests.
  for (let k = 0; k < centres.length; k += 3) {
    const lot = centres.slice(k, k + 3)
    const reponses = await Promise.allSettled(lot.map((c) => pages(c.lat, c.lon, rayon, signal)))
    for (const r of reponses) {
      faites++
      if (r.status === 'rejected') {
        if (signal?.aborted) throw r.reason
        echecs++
        continue
      }
      tronquee ||= r.value.tronquee
      for (const item of r.value.items) {
        lus++
        if (!rubriquesDe(item).length) sansRubriques++
        const ins = lireInstallation(item)
        if (!ins) continue
        const d = haversineMeters(lat, lon, ins.lat, ins.lon) / 1000
        if (d <= rayonKm) trouvees.set(ins.id, ins)
      }
    }
    progression?.(faites, centres.length)
  }
  if (echecs === centres.length) throw new Error('Géorisques ne répond pas : la recherche des installations a échoué.')
  const installations = [...trouvees.values()].sort((a, b) => haversineMeters(lat, lon, a.lat, a.lon) - haversineMeters(lat, lon, b.lat, b.lon))
  return { installations, tronquee, echecs, requetes: centres.length, sansRubriques, lus }
}

// ---- Distances ----------------------------------------------------------------------------

export const distanceKm = (lat: number, lon: number, i: Pick<Installation, 'lat' | 'lon'>) => haversineMeters(lat, lon, i.lat, i.lon) / 1000

/** Road distance and duration by the IGN Géoplateforme route service (car, fastest). */
export async function distanceRoutiere(de: { lat: number; lon: number }, vers: { lat: number; lon: number }, signal?: AbortSignal): Promise<{ km: number; minutes: number | null } | null> {
  const url =
    'https://data.geopf.fr/navigation/itineraire?resource=bdtopo-osrm&profile=car&optimization=fastest' +
    `&start=${de.lon.toFixed(6)},${de.lat.toFixed(6)}&end=${vers.lon.toFixed(6)},${vers.lat.toFixed(6)}` +
    '&distanceUnit=kilometer&timeUnit=minute&getSteps=false&getBbox=false&geometryFormat=geojson'
  const r = await requete(url, { signal })
  if (!r.ok) return null
  const j = (await r.json()) as Json
  const d = nombre(j.distance)
  if (d === null) return null
  const unite = texte(j.distanceUnit) ?? 'kilometer'
  const km = /^m(eter|ètre)?$/i.test(unite) ? d / 1000 : d
  const t = nombre(j.duration)
  const uniteT = texte(j.timeUnit) ?? 'minute'
  const minutes = t === null ? null : /^s/i.test(uniteT) ? t / 60 : /^h/i.test(uniteT) ? t * 60 : t
  return { km, minutes }
}

/** The route of a site comes from a broad rubrique or its name only. */
export const aConfirmer = (i: Pick<Installation, 'sures'>, f: Filiere) => !i.sures.includes(f)

/** The n sites nearest to the site that may take a route. */
export function plusProches(installations: Installation[], filiere: Filiere, lat: number, lon: number, n = 3): (Installation & { km: number })[] {
  return installations
    .filter((i) => i.filieres.includes(filiere))
    .map((i) => ({ ...i, km: distanceKm(lat, lon, i) }))
    .sort((a, b) => a.km - b.km)
    .slice(0, n)
}
