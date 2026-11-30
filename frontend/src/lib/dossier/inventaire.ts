/**
 * The datasets of the open dossier, on disk: one small file per dataset in
 * donnees/ (two colleagues adding files at the same time never write the
 * same file), the dropped file itself in sources/.
 *
 *   donnees/<id>.json    what the file is, its date, its campaign, what to check
 *   sources/<file>       the file as dropped
 *
 * Every file handed to a tool while the dossier is open is recorded here
 * too, so that the dossier holds everything that was loaded in it.
 *
 * Framework-free; React reads it with useInventaire().
 */

import { listerFichiers, lireFichierDisque, lireTexte, ecrire, supprimer, type Repertoire } from './acces'
import { APPLICATION, encoder, FORMAT, lireEnveloppe, nouvelIdentifiant, REPERTOIRE_EXPORTS, type Trace } from './format'
import type { JeuDonnees } from './donnees'
import { abonner as abonnerSession, copierSource, dossierOuvert, dossierReel, enregistrerSurDepot, signature, type DossierOuvert } from './session'

export const REPERTOIRE_DONNEES = 'donnees'
const OUTIL_JEU = 'jeu'
const VERSION_JEU = 1

export interface FichierExport {
  nom: string
  date: number
  taille: number
}

export type EtatInventaire =
  | { etat: 'aucun' }
  | { etat: 'chargement' }
  | { etat: 'pret'; jeux: JeuDonnees[]; exports: FichierExport[]; erreurs: string[] }

let etat: EtatInventaire = { etat: 'aucun' }
let dossierId: string | null = null
const abonnes = new Set<() => void>()

function poser(e: EtatInventaire) {
  etat = e
  abonnes.forEach((f) => f())
}

export const lireEtatInventaire = () => etat
export function abonnerInventaire(f: () => void): () => void {
  abonnes.add(f)
  return () => abonnes.delete(f)
}

const cheminJeu = (id: string) => `${REPERTOIRE_DONNEES}/${id}.json`
const trace = (): Trace => ({ le: new Date().toISOString(), par: signature() })

function encoderJeu(j: JeuDonnees): string {
  return encoder({ application: APPLICATION, format: FORMAT, outil: OUTIL_JEU, version: VERSION_JEU, revision: 0, modifie: j.modifie, donnees: j })
}

/** A dataset file as read, filling what an older one lacks. */
export function lireJeu(texte: string, nom: string): JeuDonnees {
  const d = lireEnveloppe(texte, OUTIL_JEU, nom).donnees as Partial<JeuDonnees>
  const vide = { le: '', par: '' }
  return {
    id: d.id ?? nom.replace(/\.json$/, ''),
    fichier: d.fichier ?? '',
    source: d.source ?? '',
    taille: d.taille ?? 0,
    type: d.type ?? 'autre',
    matrice: d.matrice ?? null,
    date: d.date ?? '',
    dateFin: d.dateFin ?? d.date ?? '',
    origineDate: d.origineDate ?? '',
    campagne: d.campagne ?? null,
    regime: d.regime ?? null,
    resume: d.resume ?? '',
    ouvrages: d.ouvrages ?? [],
    familles: d.familles ?? [],
    aVerifier: d.aVerifier ?? [],
    ajoute: d.ajoute ?? vide,
    modifie: d.modifie ?? vide,
  }
}

async function lireTout(rep: Repertoire): Promise<{ jeux: JeuDonnees[]; exports: FichierExport[]; erreurs: string[] }> {
  const jeux: JeuDonnees[] = []
  const erreurs: string[] = []
  for (const f of await listerFichiers(rep, REPERTOIRE_DONNEES)) {
    if (!f.nom.endsWith('.json')) continue
    try {
      const lu = await lireTexte(rep, `${REPERTOIRE_DONNEES}/${f.nom}`)
      if (lu) jeux.push(lireJeu(lu.texte, f.nom))
    } catch (e) {
      erreurs.push(`${f.nom} : ${(e as Error).message}`)
    }
  }
  const exports = (await listerFichiers(rep, REPERTOIRE_EXPORTS)).sort((a, b) => b.date - a.date)
  return { jeux, exports, erreurs }
}

/** Reads donnees/ and exports/ again (on opening, when coming back to the tab, after a change). */
export function rafraichirInventaire(): Promise<void> {
  const d = dossierReel()
  if (!d) {
    dossierId = null
    poser({ etat: 'aucun' })
    return Promise.resolve()
  }
  if (dossierId !== d.fiche.id) {
    dossierId = d.fiche.id
    poser({ etat: 'chargement' })
  }
  const id = d.fiche.id
  return lireTout(d.repertoire)
    .then((r) => {
      if (dossierReel()?.fiche.id !== id) return
      const avant = etat.etat === 'pret' ? encoder([etat.jeux, etat.exports]) : null
      if (avant !== encoder([r.jeux, r.exports]) || etat.etat !== 'pret') poser({ etat: 'pret', ...r })
    })
    .catch((e) => {
      if (dossierReel()?.fiche.id === id) poser({ etat: 'pret', jeux: [], exports: [], erreurs: [`Lecture des données du dossier impossible : ${(e as Error).message}`] })
    })
}

async function ecrireJeu(d: DossierOuvert, j: JeuDonnees): Promise<void> {
  await ecrire(d.repertoire, cheminJeu(j.id), encoderJeu(j))
}

function majLocale(jeux: JeuDonnees[]) {
  if (etat.etat !== 'pret') return
  const parId = new Map(etat.jeux.map((j) => [j.id, j]))
  for (const j of jeux) parId.set(j.id, j)
  poser({ ...etat, jeux: [...parId.values()] })
}

/** Changes a dataset (campaign, matrix, date, type, checks done). */
export async function modifierJeu(id: string, modif: Partial<JeuDonnees>): Promise<void> {
  const d = dossierReel()
  if (!d) return
  // The file on disk may hold a colleague's change since: it is the base.
  const lu = await lireTexte(d.repertoire, cheminJeu(id))
  const base = lu ? lireJeu(lu.texte, `${id}.json`) : etat.etat === 'pret' ? etat.jeux.find((j) => j.id === id) : undefined
  if (!base) return
  const j = { ...base, ...modif, id, modifie: trace() }
  await ecrireJeu(d, j)
  majLocale([j])
}

/** Removes a dataset; its file stays in sources/ unless asked. */
export async function retirerJeu(j: JeuDonnees, avecSource = false): Promise<void> {
  const d = dossierReel()
  if (!d) return
  await supprimer(d.repertoire, cheminJeu(j.id))
  if (avecSource && j.source) await supprimer(d.repertoire, j.source)
  if (etat.etat === 'pret') poser({ ...etat, jeux: etat.jeux.filter((x) => x.id !== j.id) })
}

/** The dropped file of a dataset, read back from sources/. */
export async function fichierDuJeu(j: JeuDonnees): Promise<File | null> {
  const d = dossierReel()
  if (!d || !j.source) return null
  return lireFichierDisque(d.repertoire, j.source)
}

export async function fichierExport(nom: string): Promise<File | null> {
  const d = dossierReel()
  return d ? lireFichierDisque(d.repertoire, `${REPERTOIRE_EXPORTS}/${nom}`) : null
}

let fileAjouts: Promise<unknown> = Promise.resolve()

/**
 * Records files in the dossier: copied into sources/ (unless already
 * there), recognised, dated, and a dataset written for each. The same file
 * dropped again updates its dataset instead of adding one.
 */
export function ajouterAuDossier(fichiers: { fichier: File; source?: string }[], surProgres?: (fait: number) => void): Promise<JeuDonnees[]> {
  const suite = fileAjouts.then(async () => {
    const d = dossierReel()
    if (!d) return []
    const { reconnaitre } = await import('./reconnaissance')
    // Datasets on disk, to recognise a file dropped again.
    const existants = (await lireTout(d.repertoire).catch(() => null))?.jeux ?? (etat.etat === 'pret' ? etat.jeux : [])
    const ajoutes: JeuDonnees[] = []
    let fait = 0
    for (const { fichier, source: connue } of fichiers) {
      const source = connue ?? (await copierSource(fichier, d))
      if (!source) continue
      const deja = existants.find((j) => j.source === source)
      let reconnu
      try {
        reconnu = await reconnaitre(fichier)
      } catch (e) {
        reconnu = {
          type: 'autre' as const,
          matrice: null,
          date: '',
          dateFin: '',
          origineDate: '' as const,
          resume: 'Fichier non lu',
          ouvrages: [],
          familles: [],
          aVerifier: [`Lecture impossible : ${(e as Error).message}`],
          campagne: null,
          regime: null,
        }
      }
      const t = trace()
      const j: JeuDonnees = deja
        ? // A file dropped again: what was read is updated, what was set by hand is kept.
          { ...deja, ...reconnu, campagne: deja.campagne ?? reconnu.campagne, regime: deja.regime ?? reconnu.regime, taille: fichier.size, modifie: t }
        : { id: nouvelIdentifiant(), fichier: fichier.name, source, taille: fichier.size, ...reconnu, ajoute: t, modifie: t }
      await ecrireJeu(d, j)
      ajoutes.push(j)
      surProgres?.(++fait)
    }
    if (dossierReel() === d) {
      if (etat.etat === 'pret') majLocale(ajoutes)
      void rafraichirInventaire()
    }
    return ajoutes
  })
  fileAjouts = suite.catch(() => undefined)
  return suite
}

let actif = false

/** Follows the open dossier; files handed to its tools are recorded. Called once by the app. */
export function activerInventaire() {
  if (actif) return
  actif = true
  enregistrerSurDepot((copies) => {
    // A tool of the open dossier (not on the fly): the files become datasets.
    if (dossierOuvert()) void ajouterAuDossier(copies)
  })
  abonnerSession(() => {
    const id = dossierReel()?.fiche.id ?? null
    if (id !== dossierId) void rafraichirInventaire()
  })
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && dossierReel()) void rafraichirInventaire()
  })
  void rafraichirInventaire()
}

