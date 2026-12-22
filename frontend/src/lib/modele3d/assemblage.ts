/**
 * The sources of the model put together: boreholes matched by name across
 * sources (a later source completes or replaces an earlier one), soil
 * results attached to the samples of the boreholes, and the groundwater
 * monitoring consolidated by the Suivi temporel's own code (campaigns,
 * wells, compounds in a common unit, heads).
 */

import { cleOuvrage } from '../resultats/campagnes.ts'
import { lireProfondeur } from '../resultats/expert/profondeur.ts'
import { facteurUnite } from '../resultats/guides.ts'
import { CORRECTIONS_VIDES, construireBase, placerLots, type Base, type CampagneSaisie, type Corrections, type Lot, type Releve } from '../suivi/modele.ts'
import { cleSol } from './logs.ts'
import type { EchantillonSol, Forage, LectureSol, OuvrageDecrit, ParametreSol, Placement, Source, ValeurSol } from './types.ts'

/** A soil gas result set at a probe, matched with a borehole by name. */
export interface MesureGaz {
  /** Borehole key (cleOuvrage of the point's name). */
  cle: string
  nom: string
  fichier: string
  date: string
  resultats: Record<string, ValeurSol>
}

/** An investigation point of the dossier (Points d'investigation): Lambert 93, ground and measuring point elevations. */
export interface PointRepere {
  nom: string
  x93: number
  y93: number
  /** Ground level, m NGF. */
  altitude?: number
  /** Top of casing or measuring point, m NGF. */
  repere?: number
}

export interface Donnees {
  forages: Forage[]
  parametresSol: ParametreSol[]
  /** Soil gas, in µg/m³. */
  parametresGaz: ParametreSol[]
  gaz: MesureGaz[]
  /** Soil gas points with no borehole of their name: left out of the 3D model, shown on the 2D map when they have coordinates. */
  gazSansForage?: MesureGaz[]
  /** Outline of the site's parcels (Lambert 93 rings), when a source gives it. */
  parcelles: [number, number][][] | null
  /** Investigation points of the dossier, by key: coordinates and elevations the files do not give. */
  pointsDossier: (PointRepere & { cle: string })[]
  base: Base | null
  corrections: Corrections
  /** Groundwater samples' depths, for the plume in depth (panache3d.ts). */
  profondeursEaux: ProfondeurEau[]
  /** What each groundwater sampling sheet gives of the sampling depth (panache3d.ts). */
  fichesEaux: FicheEau[]
  /** What became of each lab sample when put on the wells (diagnostics). */
  placements: Placement[]
  avertissements: string[]
}

/** A groundwater sampling sheet's depths, below its measuring point (m). */
export interface FicheEau {
  /** Well key (cleOuvrage). */
  ouvrage: string
  fichier: string
  date: string
  /** Elevation of the measuring point written on the sheet, or null. */
  repere: number | null
  /** Sampled interval (the pump's depth twice when the sheet gives one depth), or null. */
  pompe: { haut: number; bas: number } | null
  crepine: { haut: number; bas: number } | null
  /** Pump placed from the bottom with no well depth on the sheet: the offset (m), for the log's depth. */
  sousFond?: number | null
  /** How the sheet gave the sampling depth ("fond - 1 m : ouvrage de 9,5 m − 1 m"). */
  note?: string
}

/**
 * Where a groundwater sample was taken: the depth read in its name (below
 * ground), or the pump's depth of the sampling sheet (below the measuring
 * point); another depth of a well sampled at several levels carries its
 * results.
 */
export interface ProfondeurEau {
  /** Well key (cleOuvrage). */
  ouvrage: string
  /** Lab file (the campaign's files list it), or the sheet's. */
  fichier: string
  date: string
  origine: 'nom'
  /** Below ground (nom) or below the measuring point (pompe), m. */
  haut: number
  bas: number
  repere?: number | null
  /** Another level of the well: its results by compound key, and its sample name. */
  valeurs?: Record<string, { valeur: number; inferieur: boolean }>
  nom?: string
}

const normUnite = (u: string) => u.toLowerCase().replace(/\s+/g, '').replace('μ', 'µ').replace(/^ug/, 'µg')

const proche = (a: number, b: number) => Math.abs(a - b) < 0.05

/** Sample names compared as the lab and the field sheet write them: "PZ1 (0,5-1 m)" = "pz1 0.5-1". */
const cleEchantillon = (id: string) =>
  id
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/(\d),(\d)/g, '$1.$2')
    .replace(/\s*M\b/g, '')
    .replace(/[^A-Z0-9.]+/g, '')

function fusionnerEchantillons(a: EchantillonSol[], b: EchantillonSol[]): EchantillonSol[] {
  const liste = a.map((e) => ({ ...e, resultats: { ...e.resultats } }))
  for (const e of b) {
    const meme = liste.find((x) => cleEchantillon(x.id) === cleEchantillon(e.id) || (proche(x.de, e.de) && proche(x.a, e.a)))
    if (!meme) liste.push({ ...e, resultats: { ...e.resultats } })
    else {
      Object.assign(meme.resultats, e.resultats)
      if (!meme.date) meme.date = e.date
    }
  }
  return liste.sort((p, q) => p.de - q.de)
}

/** A borehole met again in a later source: what the later one gives wins, what it lacks is kept. */
function fusionnerForage(avant: Forage, apres: Forage): Forage {
  return {
    ...apres,
    x: apres.x ?? avant.x,
    y: apres.y ?? avant.y,
    z: apres.z ?? avant.z,
    profondeur: Math.max(apres.profondeur, apres.lithologie.length ? 0 : avant.profondeur),
    lithologie: apres.lithologie.length ? apres.lithologie : avant.lithologie,
    equipement: apres.equipement.length ? apres.equipement : avant.equipement,
    pid: apres.pid.length ? apres.pid : avant.pid,
    observations: apres.observations.length ? apres.observations : avant.observations,
    niveauEau: apres.niveauEau ?? avant.niveauEau,
    echantillons: fusionnerEchantillons(avant.echantillons, apres.echantillons),
    date: apres.date || avant.date,
  }
}

/**
 * Soil parameters of a source registered, brought to the unit already met
 * for them; another kind of unit makes another parameter. Returns the
 * conversion of that source's results.
 */
function harmoniser(parametres: Map<string, ParametreSol>, source: ParametreSol[]): (r: Record<string, ValeurSol>) => Record<string, ValeurSol> {
  const renommer = new Map<string, { cle: string; facteur: number }>()
  for (const p of source) {
    const deja = parametres.get(p.cle)
    if (!deja) {
      parametres.set(p.cle, p)
      continue
    }
    if (normUnite(deja.unite) === normUnite(p.unite)) continue
    const f = facteurUnite(p.unite, deja.unite, p.nom)
    if (f !== null) renommer.set(p.cle, { cle: p.cle, facteur: f })
    else {
      const cle = `${p.cle}@${normUnite(p.unite)}`
      renommer.set(p.cle, { cle, facteur: 1 })
      if (!parametres.has(cle)) parametres.set(cle, { ...p, cle })
    }
  }
  return (resultats) => {
    if (!renommer.size) return resultats
    const r: Record<string, ValeurSol> = {}
    for (const [k, v] of Object.entries(resultats)) {
      const n = renommer.get(k)
      r[n?.cle ?? k] = n && n.facteur !== 1 && v.valeur !== null ? { ...v, valeur: v.valeur * n.facteur } : v
    }
    return r
  }
}

/**
 * Soil lab results attached to the boreholes by sample name: "S3 (0,5-1 m)"
 * goes to borehole S3 between 0.5 and 1 m, onto the sample of the log at
 * the same depths when there is one.
 */
function rattacherSols(forages: Map<string, Forage>, parametres: Map<string, ParametreSol>, sols: LectureSol[], points: (PointRepere & { cle: string })[] = []): string[] {
  const nonRattaches: string[] = []
  // A sample without depth in its name, but described in a log's Samples sheet under the same name.
  const parId = new Map<string, { f: Forage; de: number; a: number }>()
  for (const f of forages.values()) for (const e of f.echantillons) parId.set(cleOuvrage(e.id), { f, de: e.de, a: e.a })
  // A well or borehole of the dossier's points with no log: its soil samples still find their place.
  const pointParCle = new Map(points.map((p) => [p.cle, p]))
  const forageDe = (nom: string): Forage | undefined => {
    const cle = cleOuvrage(nom)
    const f = forages.get(cle)
    if (f) return f
    const p = pointParCle.get(cle)
    if (!p) return undefined
    const nouveau: Forage = { nom: p.nom, cle, x: p.x93, y: p.y93, z: p.altitude ?? null, profondeur: 0, lithologie: [], equipement: [], pid: [], observations: [], niveauEau: null, echantillons: [], date: '' }
    forages.set(cle, nouveau)
    return nouveau
  }
  for (const s of sols) {
    const params = s.lecture.parametres.CM
    const temp: ParametreSol[] = params.map((p) => {
      const eluat = /[ée]luat|lixiv/i.test(p.famille) || /[ée]luat|lixiv/i.test(p.nom)
      return { cle: cleSol(p.nom, p.cas, eluat), nom: p.nom, cas: p.cas, unite: p.unite, famille: p.famille, eluat }
    })
    const convertir = harmoniser(parametres, temp)
    for (const pt of s.lecture.points) {
      const lu = lireProfondeur(pt.nom)
      const duLog = lu ? null : parId.get(cleOuvrage(pt.nom))
      const prof = lu ? { haut: lu.haut, bas: lu.bas } : duLog ? { haut: duLog.de, bas: duLog.a } : null
      const f = lu ? forageDe(lu.sondage) : duLog?.f
      if (!prof || !f) {
        nonRattaches.push(pt.nom)
        continue
      }
      const resultats: Record<string, ValeurSol> = {}
      const valeurs = s.lecture.valeurs.CM[pt.nom] ?? {}
      params.forEach((p, i) => {
        const m = valeurs[p.cle]
        if (m && (m.valeur !== null || m.inferieur)) resultats[temp[i].cle] = { valeur: m.valeur, inferieur: m.inferieur, brut: m.brut }
      })
      f.echantillons = fusionnerEchantillons(f.echantillons, [{ id: duLog ? (f.echantillons.find((e) => cleOuvrage(e.id) === cleOuvrage(pt.nom))?.id ?? pt.nom) : pt.nom, de: prof.haut, a: prof.bas, date: s.date, resultats: convertir(resultats) }])
      if (prof.bas > f.profondeur) f.profondeur = prof.bas
    }
  }
  return nonRattaches
}

/**
 * The sources put together. `pointsDossier`: the dossier's investigation
 * points, read by the monitoring as Suivi temporel reads them (measuring
 * point elevations, coordinates when no well has its own) and by the model
 * (coordinates and ground elevations the files do not give).
 */
export function assembler(sources: Source[], pointsDossier: PointRepere[] = []): Donnees {
  const avertissements: string[] = []
  const forages = new Map<string, Forage>()
  const parametres = new Map<string, ParametreSol>()
  for (const s of sources) {
    const convertir = harmoniser(parametres, s.parametresSol)
    const copies = s.forages.map((f) => ({ ...f, echantillons: f.echantillons.map((e) => ({ ...e, resultats: convertir({ ...e.resultats }) })) }))
    for (const f of copies) {
      const avant = forages.get(f.cle)
      forages.set(f.cle, avant ? fusionnerForage(avant, f) : f)
    }
  }
  const nonRattaches = rattacherSols(
    forages,
    parametres,
    sources.flatMap((s) => s.sols),
    pointsDossier.map((p) => ({ ...p, cle: cleOuvrage(p.nom) })),
  )
  if (nonRattaches.length)
    avertissements.push(
      `Échantillons de sol sans forage correspondant (nom attendu : forage puis profondeurs, « S3 (0,5-1 m) ») : ${nonRattaches.slice(0, 12).join(', ')}${nonRattaches.length > 12 ? '…' : ''}.`,
    )

  // Groundwater: the campaigns of Suivi temporel as the user grouped them, the other lots placed in them.
  const eaux = sources.flatMap((s) => (s.eaux ? [s.eaux] : []))
  const lots: Lot[] = eaux.flatMap((e) => e.lots)
  const releves: Releve[] = eaux.flatMap((e) => e.releves)
  const ouvragesDecrits: OuvrageDecrit[] = eaux.flatMap((e) => e.ouvrages)
  const corrections = eaux.find((e) => e.corrections)?.corrections ?? CORRECTIONS_VIDES
  let campagnes: CampagneSaisie[] = eaux.find((e) => e.campagnes.length)?.campagnes ?? []
  const places = new Set(campagnes.flatMap((c) => c.lots))
  campagnes = placerLots(
    campagnes,
    lots.filter((l) => !places.has(l.id)),
  )
  let base: Base | null = null
  if (lots.length || releves.length) {
    try {
      base = construireBase({ lots, campagnes, releves, ouvragesDecrits, corrections, pointsDossier })
      if (base.sansDate.length) avertissements.push(`${base.sansDate.length} campagne(s) d'eaux souterraines sans date, laissée(s) de côté : datez-les dans Suivi temporel.`)
    } catch (e) {
      avertissements.push(`Eaux souterraines : les données n'ont pas pu être réunies (${(e as Error).message}).`)
    }
  }

  // Soil gas: concentrations brought to µg/m³, each probe matched with a borehole by name.
  const parametresGaz = new Map<string, ParametreSol>()
  const nonConvertis = new Set<string>()
  const gaz: MesureGaz[] = []
  for (const l of sources.flatMap((s) => s.gaz ?? [])) {
    // A unit that is not a mass per m³ (ppbv, %) stays apart, under its own key: never mixed with µg/m³.
    const conversions = new Map(
      l.parametres.map((p) => {
        const f = facteurUnite(p.unite, 'µg/m³', p.nom)
        return [p.cle, f === null ? { cle: `${p.cle}@${normUnite(p.unite)}`, f: 1, unite: p.unite } : { cle: p.cle, f, unite: 'µg/m³' }]
      }),
    )
    for (const p of l.parametres) {
      const c = conversions.get(p.cle)!
      if (!parametresGaz.has(c.cle)) parametresGaz.set(c.cle, { ...p, cle: c.cle, unite: c.unite })
      if (c.unite !== 'µg/m³') nonConvertis.add(`${p.nom} (${p.unite})`)
    }
    for (const [nom, valeurs] of Object.entries(l.points)) {
      const resultats: Record<string, ValeurSol> = {}
      for (const [k, v] of Object.entries(valeurs)) {
        const c = conversions.get(k) ?? { cle: k, f: 1 }
        resultats[c.cle] = c.f === 1 || v.valeur === null ? v : { ...v, valeur: v.valeur * c.f, brut: `${v.inferieur ? '<' : ''}${String(Number((v.valeur * c.f).toPrecision(3))).replace('.', ',')}` }
      }
      gaz.push({ cle: cleOuvrage(nom), nom, fichier: l.fichier, date: l.date, resultats })
    }
  }
  if (nonConvertis.size) avertissements.push(`Gaz du sol : unité non convertie en µg/m³, résultats montrés à part dans leur unité : ${[...nonConvertis].slice(0, 8).join(', ')}.`)
  const sansForage = gaz.filter((g) => !forages.has(g.cle)).map((g) => g.nom)
  if (sansForage.length) avertissements.push(`Gaz du sol sans forage du même nom (non placés) : ${sansForage.join(', ')}.`)

  const liste = [...forages.values()].sort((a, b) => a.nom.localeCompare(b.nom, 'fr', { numeric: true }))
  const utilises = new Set(liste.flatMap((f) => f.echantillons.flatMap((e) => Object.keys(e.resultats))))
  return {
    forages: liste,
    parametresSol: [...parametres.values()].filter((p) => utilises.has(p.cle)),
    parametresGaz: [...parametresGaz.values()],
    gaz: gaz.filter((g) => forages.has(g.cle)),
    gazSansForage: gaz.filter((g) => !forages.has(g.cle)),
    parcelles: sources.find((s) => s.parcelles?.length)?.parcelles ?? null,
    pointsDossier: pointsDossier.map((p) => ({ cle: cleOuvrage(p.nom), nom: p.nom, x93: p.x93, y93: p.y93, altitude: p.altitude, repere: p.repere })),
    base,
    corrections,
    profondeursEaux: [
      ...lots.flatMap((l) => [
        ...Object.entries(l.profondeurs ?? {}).map(([nom, p]): ProfondeurEau => ({ ouvrage: cleOuvrage(nom), fichier: l.fichier, date: l.date, origine: 'nom', haut: p.haut, bas: p.bas })),
        ...(l.niveaux ?? []).map((n): ProfondeurEau => ({ ouvrage: cleOuvrage(n.ouvrage), fichier: l.fichier, date: l.date, origine: 'nom', haut: n.haut, bas: n.bas, valeurs: n.valeurs, nom: n.nom })),
      ]),
    ],
    fichesEaux: releves
      .filter((r) => r.fiche || (typeof r.profondeurPompage === 'number' && r.profondeurPompage > 0))
      .map((r) => ({
        ouvrage: cleOuvrage(r.ouvrage),
        fichier: r.source,
        date: r.date,
        repere: r.repere ?? null,
        pompe: r.prelevement ?? (typeof r.profondeurPompage === 'number' && r.profondeurPompage > 0 ? { haut: r.profondeurPompage, bas: r.profondeurPompage } : null),
        crepine: r.crepine ?? null,
        ...(typeof r.pompeSousFond === 'number' && !r.prelevement ? { sousFond: r.pompeSousFond } : {}),
        ...(r.notePrelevement ? { note: r.notePrelevement } : {}),
      })),
    placements: sources.flatMap((s) => s.placements ?? []),
    avertissements: [...avertissements, ...sources.flatMap((s) => s.avertissements.map((a) => `${s.nom} : ${a}`))],
  }
}
