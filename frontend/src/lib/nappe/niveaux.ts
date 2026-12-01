/**
 * Aquifer levels tapped by the wells. Wells screened in different aquifers
 * (or at different depths of a stratified one) hold different waters: their
 * field parameters are compared with those of their own level, and the
 * background of the "> 2 × background" criteria is taken in the same level.
 *
 * The level of a well is, in this order:
 * 1. the aquifer the user names ("Alluvions", "Craie"…), which always wins;
 * 2. otherwise, a grouping by tapped depth, proposed when no level is named
 *    at all. The depth is read from the well name ("TPz2 (15)",
 *    "MW1 (5-9m)"), else from the sheet: screen, pump depth, well depth.
 *    Two depth groups are told apart when their tapped intervals do not
 *    overlap and their mid-depths are at least `ECART_NIVEAUX` apart.
 *
 * Pure: takes the wells of the data set and what the user typed.
 */

import type { Ouvrage } from './donnees.ts'
import { nombreFr } from '../format.ts'

export type SourceCaptage = 'nom' | 'crepine' | 'pompage' | 'ouvrage'

export interface Captage {
  /** Depth below the measuring point (m): top and bottom of what is tapped (equal for a point). */
  haut: number
  bas: number
  source: SourceCaptage
}

export const LIBELLES_SOURCE: Record<SourceCaptage, string> = {
  nom: 'nom de l’ouvrage',
  crepine: 'crépine (fiche)',
  pompage: 'profondeur de pompage (fiche)',
  ouvrage: 'profondeur de l’ouvrage (fiche)',
}

/** Minimum distance (m) between the mid-depths of two depth groups. */
export const ECART_NIVEAUX = 5

const NB = String.raw`(\d+(?:[.,]\d+)?)`
const nb = (s: string) => Number(s.replace(',', '.'))

/** "TPz2 (15)" → 15 m; "MW1 (5-9m)", "Pz3 5 à 9 m" → 5–9 m. */
export function captageDuNom(nom: string): { base: string; haut: number; bas: number } | null {
  const parenthese = new RegExp(String.raw`^(.*?)\s*\(\s*${NB}\s*(?:m\s*)?(?:[-–/à]|a)?\s*${NB}?\s*m?\s*\)`, 'i').exec(nom)
  const libre = new RegExp(String.raw`^(.*?\S)\s+${NB}\s*(?:m\s*)?[-–à]\s*${NB}\s*m\b`, 'i').exec(nom)
  const m = parenthese ?? libre
  if (!m || !m[1].trim()) return null
  const haut = nb(m[2])
  const bas = m[3] ? nb(m[3]) : haut
  if (!(bas >= haut) || bas > 300) return null
  return { base: m[1].trim(), haut, bas }
}

export function captageOuvrage(o: Pick<Ouvrage, 'nom' | 'fiche'>): Captage | null {
  const n = captageDuNom(o.nom)
  if (n) return { haut: n.haut, bas: n.bas, source: 'nom' }
  const f = o.fiche
  if (f?.crepine) return { ...f.crepine, source: 'crepine' }
  if (typeof f?.profondeurPompage === 'number') return { haut: f.profondeurPompage, bas: f.profondeurPompage, source: 'pompage' }
  if (typeof f?.profondeurOuvrage === 'number') return { haut: f.profondeurOuvrage, bas: f.profondeurOuvrage, source: 'ouvrage' }
  return null
}

export const libelleCaptage = (c: Pick<Captage, 'haut' | 'bas'>) =>
  c.haut === c.bas ? `${nombreFr(c.haut, 1)} m` : `${nombreFr(c.haut, 1)}–${nombreFr(c.bas, 1)} m`

export interface NiveauOuvrage {
  /** Group key; '' for a well whose level is not known. */
  id: string
  libelle: string
  captage: Captage | null
}

export interface Groupe {
  id: string
  libelle: string
  /** Wells, by key, shallowest first. */
  cles: string[]
}

export interface Niveaux {
  parCle: Map<string, NiveauOuvrage>
  /** Levels with at least one well (the unknown level excluded). */
  groupes: Groupe[]
  /** Several levels told apart: comparisons are made level by level. */
  multiples: boolean
  /** 'saisie': levels named by the user; 'profondeur': proposed from depths; null: a single level. */
  origine: 'saisie' | 'profondeur' | null
  /** Wells with no level while others have one. */
  sansNiveau: string[]
}

const milieu = (c: Captage) => (c.haut + c.bas) / 2

/**
 * @param saisies well key → aquifer typed by the user ('' or missing: not named).
 */
export function attribuerNiveaux(ouvrages: Pick<Ouvrage, 'cle' | 'nom' | 'fiche'>[], saisies: Record<string, string> = {}): Niveaux {
  const captages = new Map(ouvrages.map((o) => [o.cle, captageOuvrage(o)]))
  const parCle = new Map<string, NiveauOuvrage>()
  const groupes: Groupe[] = []
  const nommes = ouvrages.filter((o) => saisies[o.cle]?.trim())

  if (nommes.length) {
    const parNom = new Map<string, Groupe>()
    for (const o of ouvrages) {
      const nom = saisies[o.cle]?.trim() ?? ''
      const id = nom.toLowerCase().replace(/\s+/g, ' ')
      parCle.set(o.cle, { id, libelle: nom || 'Niveau non renseigné', captage: captages.get(o.cle) ?? null })
      if (!id) continue
      let g = parNom.get(id)
      if (!g) parNom.set(id, (g = { id, libelle: nom, cles: [] }))
      g.cles.push(o.cle)
    }
    groupes.push(...parNom.values())
  } else {
    // Depth groups: sort by mid-depth, cut where intervals part and the gap is wide.
    const avec = ouvrages.filter((o) => captages.get(o.cle)).sort((a, b) => milieu(captages.get(a.cle)!) - milieu(captages.get(b.cle)!))
    const paquets: string[][] = []
    let basPaquet = -Infinity
    let milieuPrecedent = -Infinity
    for (const o of avec) {
      const c = captages.get(o.cle)!
      const nouveau = !paquets.length || (c.haut > basPaquet && milieu(c) - milieuPrecedent >= ECART_NIVEAUX)
      if (nouveau) {
        paquets.push([])
        basPaquet = -Infinity
      }
      paquets[paquets.length - 1].push(o.cle)
      basPaquet = Math.max(basPaquet, c.bas)
      milieuPrecedent = milieu(c)
    }
    if (paquets.length > 1) {
      paquets.forEach((cles, k) => {
        const cs = cles.map((c) => captages.get(c)!)
        const etendue = { haut: Math.min(...cs.map((c) => c.haut)), bas: Math.max(...cs.map((c) => c.bas)) }
        const libelle = `${k === 0 ? 'Niveau superficiel' : k === paquets.length - 1 ? 'Niveau profond' : `Niveau intermédiaire${paquets.length > 3 ? ` ${k}` : ''}`} (${libelleCaptage(etendue)})`
        const id = `p${k + 1}`
        groupes.push({ id, libelle, cles })
        for (const c of cles) parCle.set(c, { id, libelle, captage: captages.get(c)! })
      })
    }
    for (const o of ouvrages) {
      if (!parCle.has(o.cle)) parCle.set(o.cle, { id: paquets.length > 1 ? '' : 'unique', libelle: paquets.length > 1 ? 'Profondeur non renseignée' : '', captage: captages.get(o.cle) ?? null })
    }
  }

  // Shallowest first, when depths are known.
  const prof = (g: Groupe) => {
    const z = g.cles.map((c) => captages.get(c)).filter((c): c is Captage => !!c).map(milieu)
    return z.length ? Math.min(...z) : Infinity
  }
  groupes.sort((a, b) => prof(a) - prof(b))
  for (const g of groupes) g.cles.sort((a, b) => (captages.get(a) ? milieu(captages.get(a)!) : Infinity) - (captages.get(b) ? milieu(captages.get(b)!) : Infinity))

  const multiples = groupes.length > 1
  return {
    parCle,
    groupes,
    multiples,
    origine: !multiples ? null : nommes.length ? 'saisie' : 'profondeur',
    sansNiveau: multiples ? ouvrages.filter((o) => !parCle.get(o.cle)?.id).map((o) => o.nom) : [],
  }
}

/** The single level every well shares: nothing to separate. */
export const NIVEAU_UNIQUE: Niveaux = { parCle: new Map(), groupes: [], multiples: false, origine: null, sansNiveau: [] }
