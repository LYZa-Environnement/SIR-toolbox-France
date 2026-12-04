/**
 * Everything the dossier knows of one well, borehole or probe: its point
 * (coordinates, elevations), its log, its results campaign after campaign
 * (groundwater, soil samples, soil gas), its water levels and the files it
 * appears in. Read from the dossier's files when the card is opened.
 *
 * Runs in the browser (the files are read with the tools' readers).
 */

import type { Forage } from '../modele3d/types.ts'
import { cleCompose } from '../resultats/campagnes.ts'
import { normaliser, type ContexteMetaux, type Repere } from '../resultats/guides.ts'
import type { Mesure, Parametre } from '../resultats/parse.ts'
import { cleOuvrage, ouvrageDeEchantillon } from './controles'
import { libelleProfondeur, pointDe, profondeurDe, type PointRef } from './association'
import { libelleCampagne, SITE, type JeuDonnees } from './donnees'

export interface LigneChronique {
  cle: string
  nom: string
  famille: string
  unite: string
  /** Comparison value in the row's unit, and where it comes from. */
  guide: { valeur: number; source: string } | null
  /** By column id. */
  valeurs: Record<string, Mesure>
}

export interface Colonne {
  id: string
  libelle: string
  date: string
  /** Depth of the sample on the well or borehole (m): from its name, else from its sampling sheet. */
  profondeur?: { haut: number; bas: number }
  /** The depth comes from the sampling sheet (below its measuring point): how it was read. */
  profondeurFiche?: string
}

export interface Tableau {
  colonnes: Colonne[]
  lignes: LigneChronique[]
}

export interface Niveau {
  date: string
  profondeur: number | null
  charge: number | null
  source: string
}

export interface DonneesOuvrage {
  nom: string
  fichiers: JeuDonnees[]
  log: Forage | null
  eaux: Tableau
  sols: Tableau
  gaz: Tableau
  niveaux: Niveau[]
  erreurs: string[]
}

/** The point of a sample of a dataset: matched (association.ts), else the sample's own well name. */
export function pointDuJeu(j: JeuDonnees, echantillon: string, ref: PointRef[]): string | null {
  if (j.type === 'logs') return echantillon
  if (j.associations?.[echantillon] === '') return null
  return pointDe(j, echantillon, ref) ?? (ouvrageDeEchantillon(echantillon) || null)
}

/** Whether a dataset holds samples of the point. */
export const appartient = (j: JeuDonnees, cle: string, ref: PointRef[]) => j.ouvrages.some((o) => {
  const p = pointDuJeu(j, o, ref)
  return !!p && cleOuvrage(p) === cle
})

/** The points the samples of some datasets belong to (a campaign's wells), in natural order. */
export function pointsDesJeux(jeux: JeuDonnees[], ref: PointRef[]): string[] {
  const noms = new Map<string, string>()
  for (const j of jeux) {
    if (j.type === 'points' || j.matrice === 'rejet' || j.type === 'livrable' || j.type === 'autre' || j.type === 'chromato') continue
    for (const o of j.ouvrages) {
      const p = pointDuJeu(j, o, ref)
      if (p && !noms.has(cleOuvrage(p))) noms.set(cleOuvrage(p), p)
    }
  }
  return [...noms.values()].sort((a, b) => a.localeCompare(b, 'fr', { numeric: true, sensitivity: 'base' }))
}

/** Every well, borehole and probe of the dossier: its points, then the names met in the files. */
export function ouvragesDuDossier(jeux: JeuDonnees[], ref: PointRef[]): string[] {
  const parCle = new Map<string, string>()
  for (const p of ref) parCle.set(cleOuvrage(p.nom), p.nom)
  for (const j of jeux) {
    if (j.matrice === 'rejet' || j.type === 'livrable' || j.type === 'autre' || j.type === 'chromato' || j.type === 'points') continue
    for (const o of j.ouvrages) {
      const nom = pointDuJeu(j, o, ref)
      if (nom && !parCle.has(cleOuvrage(nom))) parCle.set(cleOuvrage(nom), nom)
    }
  }
  const naturel = (a: string, b: string) => a.localeCompare(b, 'fr', { numeric: true, sensitivity: 'base' })
  return [...parCle.values()].sort(naturel)
}

interface Contexte {
  metaux: ContexteMetaux
  repere: Repere
}

function ajouter(t: Tableau, colonne: Colonne, parametres: Parametre[], valeurs: Record<string, Mesure> | undefined, matrice: 'eau' | 'sol' | 'air', guideDe: (m: 'eau' | 'sol' | 'air', p: Parametre) => LigneChronique['guide']) {
  if (!valeurs) return
  if (!t.colonnes.some((c) => c.id === colonne.id)) t.colonnes.push(colonne)
  for (const p of parametres) {
    const m = valeurs[p.cle]
    if (!m) continue
    const cle = cleCompose(p)
    let l = t.lignes.find((x) => x.cle === cle)
    if (!l) {
      l = { cle, nom: p.nom, famille: p.famille, unite: p.unite, guide: guideDe(matrice, p), valeurs: {} }
      t.lignes.push(l)
    }
    l.valeurs[colonne.id] = m
  }
}

/** Rows of one compound written with and without its CAS number, as one row (a CAS row takes the name rows). */
function reunir(t: Tableau) {
  const parNom = new Map<string, LigneChronique>()
  for (const l of t.lignes) if (!l.cle.startsWith('nom:')) parNom.set(`${normaliser(l.nom)}|${l.unite}|${l.cle.split('|')[1] ?? ''}`, l)
  t.lignes = t.lignes.filter((l) => {
    if (!l.cle.startsWith('nom:')) return true
    const cible = parNom.get(`${normaliser(l.nom)}|${l.unite}|${l.cle.split('|')[1] ?? ''}`)
    if (!cible) return true
    for (const [k, v] of Object.entries(l.valeurs)) cible.valeurs[k] ??= v
    return false
  })
}

/** The well's data, read from the dossier's files. */
export async function chargerOuvrage(nom: string, jeux: JeuDonnees[], place: Map<string, string | null>, lire: (j: JeuDonnees) => Promise<File | null>, ctx: Contexte, ref: PointRef[]): Promise<DonneesOuvrage> {
  const cle = cleOuvrage(nom)
  const fichiers = jeux.filter((j) => appartient(j, cle, ref))
  const estDuPoint = (j: JeuDonnees, echantillon: string) => {
    const p = pointDuJeu(j, echantillon, ref)
    return !!p && cleOuvrage(p) === cle
  }
  const d: DonneesOuvrage = { nom, fichiers, log: null, eaux: { colonnes: [], lignes: [] }, sols: { colonnes: [], lignes: [] }, gaz: { colonnes: [], lignes: [] }, niveaux: [], erreurs: [] }
  const { valeurGuideEn } = await import('../resultats/guides.ts')
  const guideDe = (m: 'eau' | 'sol' | 'air', p: Parametre) => valeurGuideEn(m, p, ctx, p.unite)
  // Read in the worker: the card never freezes the page.
  const { lire: lireAuLoin } = await import('../lecture/lire.ts')
  // Sampling depths of the well's sheets, for the samples whose name gives none.
  const prelevements: { date: string; haut: number; bas: number; note: string }[] = []
  for (const j of fichiers) {
    try {
      const f = await lire(j)
      if (!f) {
        d.erreurs.push(`${j.fichier} : introuvable dans ${j.source}.`)
        continue
      }
      if (j.type === 'logs') {
        const s = await lireAuLoin('lireLogs', f)
        d.log = s?.forages.find((x) => x.cle === cle || cleOuvrage(x.nom) === cle) ?? d.log
        continue
      }
      if (j.type !== 'labo' && j.type !== 'fiches' && j.type !== 'historique') continue
      const lu = await lireAuLoin('lireFichierSuivi', f)
      for (const r of lu.releves) {
        if (!estDuPoint(j, r.ouvrage)) continue
        d.niveaux.push({ date: r.date, profondeur: r.profondeur, charge: r.charge, source: j.fichier })
        if (r.prelevement) prelevements.push({ date: r.date, ...r.prelevement, note: r.notePrelevement ?? `fiche du ${r.date.split('-').reverse().join('/')}` })
      }
      const c = place.get(j.id)
      for (const lot of lu.lots) {
        const id = j.type === 'historique' ? (lot.date || lot.libelle || j.id) : c && c !== SITE ? c : lot.date || j.id
        const libelle = j.type === 'historique' ? lot.libelle || lot.date : c && c !== SITE ? libelleCampagne(c) : lot.date || j.fichier
        const date = (j.origineDate === 'saisie' && j.type !== 'historique' ? j.date : lot.date) || j.date
        const echantillons = lot.lecture.points.filter((p) => estDuPoint(j, p.nom))
        for (const p of echantillons) {
          // Several samples of one well at several depths: one column each, labelled with its depth.
          const prof = profondeurDe(p.nom, nom)
          const aProf = prof ? { profondeur: { haut: prof.haut, bas: prof.bas } } : {}
          const avecProf = (l: string) => (prof ? `${libelleProfondeur(prof)}${prof.reste ? ` · « ${prof.reste} »` : ''} · ${l}` : l)
          if (j.matrice === 'sol') ajouter(d.sols, { id: `${id}|${p.nom}`, libelle: prof ? avecProf(libelle) : `${p.nom} · ${libelle}`, date, ...aProf }, lot.lecture.parametres.CM, lot.lecture.valeurs.CM[p.nom], 'sol', guideDe)
          else if (j.matrice === 'gaz' || j.matrice === 'air') ajouter(d.gaz, { id: `${id}|${p.nom}`, libelle: avecProf(libelle), date, ...aProf }, lot.lecture.parametres.CM, lot.lecture.valeurs.CM[p.nom], 'air', guideDe)
          else ajouter(d.eaux, { id: prof || echantillons.length > 1 ? `${id}|${p.nom}` : id, libelle: prof ? avecProf(libelle) : echantillons.length > 1 ? `${p.nom} · ${libelle}` : libelle, date, ...aProf }, lot.lecture.parametres.CM, lot.lecture.valeurs.CM[p.nom], 'eau', guideDe)
        }
      }
    } catch (e) {
      d.erreurs.push(`${j.fichier} : ${(e as Error).message}`)
    }
  }
  // Water samples without a depth in their name: the sheet of the well within 20 days of the sample.
  const jours = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / 86_400_000
  const nb = (v: number) => v.toLocaleString('fr-FR', { maximumFractionDigits: 2 })
  for (const c of d.eaux.colonnes) {
    if (c.profondeur || !c.date) continue
    const f = prelevements.filter((x) => x.date && jours(x.date, c.date) <= 20).sort((a, b) => jours(a.date, c.date) - jours(b.date, c.date))[0]
    if (!f) continue
    c.profondeur = { haut: f.haut, bas: f.bas }
    c.profondeurFiche = f.note
    c.libelle = `${f.haut === f.bas ? `à ${nb(f.haut)} m` : `${nb(f.haut)}–${nb(f.bas)} m`} (fiche) · ${c.libelle}`
  }
  // By date, then from the top down; soils from the top down first (a profile), then by date.
  const parDate = (a: Colonne, b: Colonne) => (a.date || a.id).localeCompare(b.date || b.id)
  const parProf = (a: Colonne, b: Colonne) => (a.profondeur && b.profondeur ? a.profondeur.haut - b.profondeur.haut || a.profondeur.bas - b.profondeur.bas : Number(!a.profondeur) - Number(!b.profondeur))
  d.sols.colonnes.sort((a, b) => parProf(a, b) || parDate(a, b))
  for (const t of [d.eaux, d.gaz]) t.colonnes.sort((a, b) => parDate(a, b) || parProf(a, b))
  d.niveaux.sort((a, b) => a.date.localeCompare(b.date))
  for (const t of [d.eaux, d.sols, d.gaz]) reunir(t)
  return d
}

/** Above the comparison value: a quantified result greater than the guide. */
export const depasse = (m: Mesure | undefined, guide: LigneChronique['guide']) => !!m && !m.inferieur && m.valeur !== null && !!guide && m.valeur > guide.valeur
