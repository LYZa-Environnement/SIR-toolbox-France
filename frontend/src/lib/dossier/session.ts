/**
 * The dossier open in this tab, shared by every tool of the tab — the
 * React tools and the standalone pages alike, which reach it through the
 * same tab's sessionStorage and IndexedDB. Framework-free: React reads it
 * with useSyncExternalStore, the standalone pages through `dossier.js`.
 */

import type { Site } from '../../types/site'
import {
  autorisation,
  choisirRepertoire,
  creerSousRepertoire,
  ecrire,
  estVide,
  existe,
  lireEmplacement,
  lireRecent,
  lireTexte,
  listerRecents,
  messageErreur,
  navigateurCompatible,
  nomsDans,
  oublierRecent,
  retenirEmplacement,
  retenirRecent,
  type Recent,
  type Repertoire,
} from './acces'
import { ecrireFiche, FICHIER_FICHE, lireFiche, nomDeRepertoire, nomLibre, nouvelleFiche, REPERTOIRE_EXPORTS, REPERTOIRE_SOURCES, type FicheDossier } from './format'

export interface DossierOuvert {
  repertoire: Repertoire
  fiche: FicheDossier
}

export type EtatSession =
  | { etat: 'indisponible' }
  | { etat: 'demarrage' }
  | { etat: 'aucun' }
  /** Known dossier whose permission the browser has forgotten: one click to resume. */
  | { etat: 'a-autoriser'; id: string; nom: string }
  | { etat: 'ouvert'; dossier: DossierOuvert }

const CLE_COURANT = 'sir-toolbox.dossier'
const CLE_AUTEUR = 'sir-toolbox.auteur'

let etat: EtatSession = navigateurCompatible() ? { etat: 'demarrage' } : { etat: 'indisponible' }
const abonnes = new Set<() => void>()

function poser(suite: EtatSession) {
  etat = suite
  for (const f of abonnes) f()
}

export function abonner(f: () => void): () => void {
  abonnes.add(f)
  return () => abonnes.delete(f)
}

export const lireEtat = (): EtatSession => etat

/** The dossier open in the tab, even while tools are used on the fly. */
export function dossierReel(): DossierOuvert | null {
  return etat.etat === 'ouvert' ? etat.dossier : null
}

/**
 * The dossier the tools work in: none while they are used on the fly
 * ("à la volée") — nothing is read from or saved to the dossier then.
 */
export function dossierOuvert(): DossierOuvert | null {
  return volee ? null : dossierReel()
}

// ---- Tools on the fly -------------------------------------------------------------------------

const CLE_VOLEE = 'sir-toolbox.volee'

function lireVolee(): boolean {
  try {
    return typeof sessionStorage !== 'undefined' && sessionStorage.getItem(CLE_VOLEE) === '1'
  } catch {
    return false
  }
}

let volee = lireVolee()

/** Tools used on the fly in this tab: nothing saved, even with a dossier open. */
export const enVolee = () => volee

function poserVolee(v: boolean) {
  if (v === volee) return
  volee = v
  try {
    if (v) sessionStorage.setItem(CLE_VOLEE, '1')
    else sessionStorage.removeItem(CLE_VOLEE)
  } catch {
    /* kept until the page is left */
  }
  if (!v) fichiersVolee.length = 0
  poser({ ...etat })
}

export const passerEnVolee = () => poserVolee(true)
export const quitterVolee = () => poserVolee(false)

/** Files handed to the tools on the fly in this tab, to add them to a dossier afterwards. */
const fichiersVolee: File[] = []
export const lireFichiersVolee = (): File[] => [...fichiersVolee]

function retenirVolee(fichiers: File[]) {
  const relais = relaisApplication()
  if (relais) {
    relais.volee(fichiers)
    return
  }
  for (const f of fichiers) if (!fichiersVolee.some((x) => x.name === f.name && x.size === f.size && x.lastModified === f.lastModified)) fichiersVolee.push(f)
  poser({ ...etat })
}

// ---- Author -----------------------------------------------------------------------------------

/** Name or initials of whoever works on this computer, written on every save. */
export function auteur(): string {
  try {
    return localStorage.getItem(CLE_AUTEUR) ?? ''
  } catch {
    return ''
  }
}

export function definirAuteur(nom: string) {
  try {
    localStorage.setItem(CLE_AUTEUR, nom.trim())
  } catch {
    /* asked again next time */
  }
  poser({ ...etat })
}

export const signature = () => auteur() || 'Poste sans nom'

// ---- Current dossier of the tab -----------------------------------------------------------------

function memoriserCourant(id: string | null) {
  try {
    if (id) sessionStorage.setItem(CLE_COURANT, id)
    else sessionStorage.removeItem(CLE_COURANT)
  } catch {
    /* the dossier stays open until the page is left */
  }
}

function courantMemorise(): string | null {
  try {
    return sessionStorage.getItem(CLE_COURANT)
  } catch {
    return null
  }
}

let demarrage: Promise<void> | null = null

/** Resumes the tab's dossier, if any — without a click when the browser still allows it. */
export function demarrer(): Promise<void> {
  if (etat.etat === 'indisponible') return Promise.resolve()
  demarrage ??= (async () => {
    const id = courantMemorise()
    const recent = id ? await lireRecent(id).catch(() => undefined) : undefined
    if (!recent) {
      poser({ etat: 'aucun' })
      return
    }
    try {
      if ((await autorisation(recent.repertoire, false)) === 'granted') {
        await charger(recent.repertoire, false)
        return
      }
    } catch {
      /* asked below */
    }
    poser({ etat: 'a-autoriser', id: recent.id, nom: recent.nom })
  })()
  return demarrage
}

async function charger(repertoire: Repertoire, choisi = true): Promise<DossierOuvert> {
  const lu = await lireTexte(repertoire, FICHIER_FICHE)
  if (!lu) throw new Error(`« ${repertoire.name} » n'est pas (ou plus) un dossier SIR Toolbox : dossier.json est introuvable.`)
  const fiche = lireFiche(lu.texte, repertoire.name)
  const dossier = { repertoire, fiche }
  memoriserCourant(fiche.id)
  // A dossier opened by hand: back to working in it.
  if (choisi && volee) {
    volee = false
    try {
      sessionStorage.removeItem(CLE_VOLEE)
    } catch {
      /* nothing */
    }
  }
  await retenirRecent({ id: fiche.id, nom: fiche.nom, affaire: fiche.affaire, repertoire, ouvert: new Date().toISOString() })
  poser({ etat: 'ouvert', dossier })
  return dossier
}

/** After a click: asks the browser for the dossier it has forgotten. */
export async function autoriser(): Promise<void> {
  if (etat.etat !== 'a-autoriser') return
  await ouvrirRecent(etat.id)
}

export async function ouvrirRecent(id: string): Promise<void> {
  const recent = await lireRecent(id)
  if (!recent) throw new Error("Ce dossier n'est plus dans la liste des dossiers récents.")
  if ((await autorisation(recent.repertoire, true)) !== 'granted') throw new Error("L'accès au dossier n'a pas été autorisé.")
  try {
    await charger(recent.repertoire)
  } catch (e) {
    throw new Error(`« ${recent.nom} » : ${messageErreur(e)}`, { cause: e })
  }
}

/** Opens a folder known to be a dossier (already allowed by the picker). */
export async function ouvrirRepertoire(repertoire: Repertoire): Promise<void> {
  await charger(repertoire)
}

export type ResultatOuverture = { etat: 'ouvert' } | { etat: 'annule' } | { etat: 'pas-un-dossier'; repertoire: Repertoire }

/** "Open a dossier…": the picker, then the card of the chosen folder. */
export async function ouvrirAutre(): Promise<ResultatOuverture> {
  const repertoire = await choisirRepertoire()
  if (!repertoire) return { etat: 'annule' }
  if (!(await existe(repertoire, FICHIER_FICHE))) return { etat: 'pas-un-dossier', repertoire }
  await charger(repertoire)
  return { etat: 'ouvert' }
}

/** Makes an existing folder (with or without files) a dossier. */
export async function initialiser(repertoire: Repertoire, nom: string, affaire: string): Promise<void> {
  const fiche = nouvelleFiche(nom || repertoire.name, affaire, signature())
  await ecrire(repertoire, FICHIER_FICHE, ecrireFiche(fiche))
  await charger(repertoire)
}

export type ResultatCreation = { etat: 'ouvert'; emplacement: string } | { etat: 'annule' } | { etat: 'deja-un-dossier'; repertoire: Repertoire }

/** Name of the folder where new dossiers are created on this computer; null before the first one. */
export async function emplacementCreation(): Promise<string | null> {
  const rep = await lireEmplacement().catch(() => null)
  return rep?.name ?? null
}

/**
 * "New dossier": in the folder chosen for the dossiers on this computer
 * (asked the first time, or when `changer`), a new sub-folder named after
 * the dossier. An empty folder just made in the picker becomes the
 * dossier itself.
 */
export async function creer(nom: string, affaire: string, changer = false): Promise<ResultatCreation> {
  let parent: Repertoire | null = null
  let choisi = false
  if (!changer) {
    const memo = await lireEmplacement().catch(() => null)
    // Asking again for a folder already allowed: the click on « Créer » is the user's gesture.
    if (memo && (await autorisation(memo, true).catch(() => 'denied')) === 'granted') parent = memo
  }
  if (!parent) {
    parent = await choisirRepertoire()
    if (!parent) return { etat: 'annule' }
    choisi = true
  }
  if (await existe(parent, FICHIER_FICHE)) return { etat: 'deja-un-dossier', repertoire: parent }
  let repertoire = parent
  if (!choisi || !(await estVide(parent))) {
    const base = nomDeRepertoire([affaire, nom].filter((x) => x.trim()).join(' ')) || 'Dossier SIR'
    const noms = await nomsDans(parent, '')
    repertoire = await creerSousRepertoire(parent, nomLibre(base, (n) => noms.has(n.toLowerCase())))
    await retenirEmplacement(parent).catch(() => undefined)
  }
  await initialiser(repertoire, nom, affaire)
  return { etat: 'ouvert', emplacement: repertoire === parent ? parent.name : `${parent.name} › ${repertoire.name}` }
}

export function fermer() {
  memoriserCourant(null)
  volee = false
  poser({ etat: 'aucun' })
}

export { listerRecents, oublierRecent, type Recent }

// ---- Card -------------------------------------------------------------------------------------

let fileFiche: Promise<unknown> = Promise.resolve()

/**
 * Changes dossier.json. The card on disk is read again first: a colleague
 * may have changed it since (another tool's trace, the site), and those
 * changes are kept. Changes are queued, never written at the same time.
 */
export function modifierFiche(modif: (f: FicheDossier) => FicheDossier | null): Promise<FicheDossier | null> {
  const suite = fileFiche.then(async () => {
    const d = dossierOuvert()
    if (!d) return null
    const lu = await lireTexte(d.repertoire, FICHIER_FICHE)
    const actuelle = lu ? lireFiche(lu.texte, d.repertoire.name) : d.fiche
    const nouvelle = modif(actuelle)
    if (!nouvelle) {
      if (lu) majFicheLocale(d, actuelle)
      return actuelle
    }
    const datee = { ...nouvelle, modifie: { le: new Date().toISOString(), par: signature() } }
    await ecrire(d.repertoire, FICHIER_FICHE, ecrireFiche(datee))
    majFicheLocale(d, datee)
    return datee
  })
  fileFiche = suite.catch(() => undefined)
  return suite
}

function majFicheLocale(d: DossierOuvert, fiche: FicheDossier) {
  if (dossierOuvert() !== d) return
  poser({ etat: 'ouvert', dossier: { ...d, fiche } })
}

/** Re-reads the card (when coming back to the tab), to show a colleague's changes. */
export async function rafraichirFiche(): Promise<void> {
  const d = dossierOuvert()
  if (!d) return
  const lu = await lireTexte(d.repertoire, FICHIER_FICHE).catch(() => null)
  if (!lu) return
  const fiche = lireFiche(lu.texte, d.repertoire.name)
  if (JSON.stringify(fiche) !== JSON.stringify(d.fiche)) majFicheLocale(d, fiche)
}

export function enregistrerSite(site: Site | null): Promise<FicheDossier | null> {
  return modifierFiche((f) => (JSON.stringify(f.site) === JSON.stringify(site) ? null : { ...f, site }))
}

export const siteDuDossier = (): Site | null => dossierOuvert()?.fiche.site ?? null

/** Records on the card that a tool was changed (at most every few minutes per person). */
export function tracerOutil(outil: string): Promise<unknown> {
  const par = signature()
  return modifierFiche((f) => {
    const t = f.outils[outil]
    if (t && t.par === par && Date.now() - new Date(t.le).getTime() < 5 * 60_000) return null
    return { ...f, outils: { ...f.outils, [outil]: { le: new Date().toISOString(), par } } }
  })
}

// ---- Sources and exports ------------------------------------------------------------------------

/**
 * Copies a file dropped in a tool into sources/. The same file dropped twice
 * (same name, same size) is copied once; another file of the same name is
 * kept beside it, numbered.
 */
let fileCopies: Promise<unknown> = Promise.resolve()

/** Path of the copy in the dossier ("sources/rapport.xlsx"), or null when no dossier is open. */
export function copierSource(fichier: File, d: DossierOuvert | null = dossierOuvert()): Promise<string | null> {
  // One copy at a time: two drops of the same file never make "rapport (2).xlsx".
  const suite = fileCopies.then(async () => {
    if (!d) return null
    const deja = await existe(d.repertoire, `${REPERTOIRE_SOURCES}/${fichier.name}`)
    if (deja && deja.taille === fichier.size) return `${REPERTOIRE_SOURCES}/${fichier.name}`
    const noms = await nomsDans(d.repertoire, REPERTOIRE_SOURCES)
    const nom = nomLibre(fichier.name, (n) => noms.has(n.toLowerCase()))
    await ecrire(d.repertoire, `${REPERTOIRE_SOURCES}/${nom}`, fichier)
    return `${REPERTOIRE_SOURCES}/${nom}`
  })
  fileCopies = suite.catch(() => undefined)
  return suite
}

/** Called with the files handed to a tool of the open dossier and their copies: the inventory records them. */
type SurDepot = (fichiers: { fichier: File; source: string }[]) => void
let surDepot: SurDepot | null = null
export function enregistrerSurDepot(f: SurDepot) {
  surDepot = f
}

/**
 * A standalone page shown inside the application (a frame of the same
 * site): its dropped files are recorded by the application around it, and
 * files used on the fly are kept there for "Ajouter au dossier".
 */
interface Relais {
  surDepot(fichiers: { fichier: File; source: string }[]): void
  volee(fichiers: File[]): void
}

declare global {
  interface Window {
    __sirRelais?: Relais
  }
}

function relaisApplication(): Relais | null {
  try {
    return typeof window !== 'undefined' && window.top && window.top !== window ? (window.top.__sirRelais ?? null) : null
  } catch {
    return null
  }
}

if (typeof window !== 'undefined' && window.top === window)
  window.__sirRelais = {
    surDepot: (f) => surDepot?.(f),
    volee: (f) => retenirVolee(f),
  }

export async function copierSources(fichiers: File[]): Promise<void> {
  const copies: { fichier: File; source: string }[] = []
  for (const f of fichiers) {
    const source = await copierSource(f).catch(() => null)
    if (source) copies.push({ fichier: f, source })
  }
  if (!copies.length) return
  if (surDepot) surDepot(copies)
  else relaisApplication()?.surDepot(copies)
}

/** Drops inside these elements are handled by the page itself (the dossier's own drop zone). */
const horsSuivi = (cible: EventTarget | null) => cible instanceof Element && !!cible.closest('[data-depot-dossier]')

let depotsSuivis = false

/**
 * Every file the user hands to a tool — chosen in a file dialog or dropped
 * on the page — is copied into sources/ while a dossier is open. Listened
 * to once for the whole page, ahead of the tools' own handlers.
 */
export function suivreDepots() {
  if (depotsSuivis || typeof document === 'undefined') return
  depotsSuivis = true
  document.addEventListener(
    'change',
    (e) => {
      const cible = e.target
      if (!(cible instanceof HTMLInputElement) || cible.type !== 'file' || !cible.files?.length || horsSuivi(cible)) return
      if (dossierOuvert()) void copierSources([...cible.files])
      else if (volee) retenirVolee([...cible.files])
    },
    true,
  )
  document.addEventListener(
    'drop',
    (e) => {
      const fichiers = e.dataTransfer?.files
      if (!fichiers?.length || horsSuivi(e.target)) return
      if (dossierOuvert()) void copierSources([...fichiers])
      else if (volee) retenirVolee([...fichiers])
    },
    true,
  )
}

/**
 * Keeps a copy of a produced file in exports/ (the download itself still
 * happens). The same export made again replaces the former one.
 */
export async function copierExport(contenu: Blob, nomFichier: string): Promise<void> {
  const d = dossierOuvert()
  if (!d) return
  const nom = nomFichier.replace(/[\\/:*?"<>|]/g, '-')
  await ecrire(d.repertoire, `${REPERTOIRE_EXPORTS}/${nom}`, contenu)
  // The journal: who made which export (inventaire.ts reads journal/).
  const le = new Date().toISOString()
  await ecrire(d.repertoire, `journal/${le.replace(/[-:.TZ]/g, '')}-${Math.random().toString(36).slice(2, 8)}.json`, JSON.stringify({ quoi: 'export', fichier: nom, detail: 'exporté', le, par: signature() })).catch(() => undefined)
}
