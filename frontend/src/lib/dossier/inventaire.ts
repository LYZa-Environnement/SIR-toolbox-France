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

import { listerFichiers, messageErreur, lireFichierDisque, lireTexte, ecrire, supprimer, type Repertoire } from './acces'
import { APPLICATION, encoder, FORMAT, lireEnveloppe, nouvelIdentifiant, REPERTOIRE_EXPORTS, type Trace } from './format'
import type { JeuDonnees } from './donnees'
import type { Reconnu } from './reconnaissance'
import { abonner as abonnerSession, copierSource, dossierOuvert, dossierReel, enregistrerSurDepot, signature, type DossierOuvert } from './session'

export const REPERTOIRE_DONNEES = 'donnees'
export const REPERTOIRE_CORBEILLE = 'corbeille'
export const REPERTOIRE_JOURNAL = 'journal'
const OUTIL_JEU = 'jeu'
const VERSION_JEU = 1

export interface FichierExport {
  nom: string
  date: number
  taille: number
}

/** A dataset set aside: it can be put back. */
export interface JeuRetire extends JeuDonnees {
  retire: Trace
}

export type QuoiEvenement = 'depot' | 'modification' | 'retrait' | 'restauration' | 'export'

/** One line of the dossier's journal: who did what, when. */
export interface Evenement {
  quoi: QuoiEvenement
  fichier: string
  detail: string
  le: string
  par: string
}

export type EtatInventaire =
  | { etat: 'aucun' }
  | { etat: 'chargement' }
  | { etat: 'pret'; jeux: JeuDonnees[]; exports: FichierExport[]; corbeille: JeuRetire[]; journal: Evenement[]; erreurs: string[] }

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
    ...(d.extrait ? { extrait: d.extrait } : {}),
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
    unites: d.unites ?? [],
    ...(d.associations ? { associations: d.associations } : {}),
    ...(d.typesOuvrages ? { typesOuvrages: d.typesOuvrages } : {}),
    aVerifier: d.aVerifier ?? [],
    ajoute: d.ajoute ?? vide,
    modifie: d.modifie ?? vide,
  }
}

/** Journal: one small file per event (never two writers on one file), the latest first. */
async function lireJournal(rep: Repertoire): Promise<Evenement[]> {
  const fichiers = (await listerFichiers(rep, REPERTOIRE_JOURNAL)).filter((f) => f.nom.endsWith('.json')).sort((a, b) => b.nom.localeCompare(a.nom)).slice(0, 300)
  const evenements: Evenement[] = []
  for (const f of fichiers) {
    try {
      const lu = await lireTexte(rep, `${REPERTOIRE_JOURNAL}/${f.nom}`)
      if (lu) evenements.push(JSON.parse(lu.texte) as Evenement)
    } catch {
      /* an unreadable line is skipped */
    }
  }
  return evenements.sort((a, b) => b.le.localeCompare(a.le))
}

async function lireCorbeille(rep: Repertoire): Promise<JeuRetire[]> {
  const liste: JeuRetire[] = []
  for (const f of await listerFichiers(rep, REPERTOIRE_CORBEILLE)) {
    if (!f.nom.endsWith('.json')) continue
    try {
      const lu = await lireTexte(rep, `${REPERTOIRE_CORBEILLE}/${f.nom}`)
      if (!lu) continue
      const j = lireJeu(lu.texte, f.nom) as JeuRetire
      const brut = lireEnveloppe(lu.texte, OUTIL_JEU, f.nom).donnees as { retire?: Trace }
      liste.push({ ...j, retire: brut.retire ?? j.modifie })
    } catch {
      /* skipped */
    }
  }
  return liste.sort((a, b) => b.retire.le.localeCompare(a.retire.le))
}

/** Writes one event of the journal. */
export async function noter(rep: Repertoire, e: Omit<Evenement, 'le' | 'par'>): Promise<void> {
  const t = trace()
  const nom = `${t.le.replace(/[-:.TZ]/g, '')}-${Math.random().toString(36).slice(2, 8)}.json`
  await ecrire(rep, `${REPERTOIRE_JOURNAL}/${nom}`, JSON.stringify({ ...e, ...t }))
}

async function lireTout(rep: Repertoire): Promise<{ jeux: JeuDonnees[]; exports: FichierExport[]; corbeille: JeuRetire[]; journal: Evenement[]; erreurs: string[] }> {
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
  return { jeux, exports, corbeille: await lireCorbeille(rep), journal: await lireJournal(rep), erreurs }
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
      const avant = etat.etat === 'pret' ? encoder([etat.jeux, etat.exports, etat.corbeille, etat.journal]) : null
      if (avant !== encoder([r.jeux, r.exports, r.corbeille, r.journal]) || etat.etat !== 'pret') poser({ etat: 'pret', ...r })
    })
    .catch((e) => {
      if (dossierReel()?.fiche.id === id) poser({ etat: 'pret', jeux: [], exports: [], corbeille: [], journal: [], erreurs: [`Lecture des données du dossier impossible : ${(e as Error).message}`] })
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
  const detail = Object.keys(modif)
    .map((k) => ({ type: 'type', matrice: 'matrice', date: 'date', campagne: 'campagne', regime: 'régime', aVerifier: 'vérifié' })[k as 'type'] ?? null)
    .filter(Boolean)
    .join(', ')
  if (detail) await noter(d.repertoire, { quoi: 'modification', fichier: j.fichier, detail }).catch(() => undefined)
}

/** Removes a dataset; its file stays in sources/ unless asked. */
/** Sets a dataset aside, in corbeille/: it leaves the analyses and can be put back. */
export async function retirerJeu(j: JeuDonnees): Promise<void> {
  const d = dossierReel()
  if (!d) return
  const retire: JeuRetire = { ...j, retire: trace() }
  await ecrire(d.repertoire, `${REPERTOIRE_CORBEILLE}/${j.id}.json`, encoderJeu(retire))
  await supprimer(d.repertoire, cheminJeu(j.id))
  if (etat.etat === 'pret') poser({ ...etat, jeux: etat.jeux.filter((x) => x.id !== j.id), corbeille: [retire, ...etat.corbeille] })
  await noter(d.repertoire, { quoi: 'retrait', fichier: j.fichier, detail: 'mis à la corbeille' }).catch(() => undefined)
  void rafraichirInventaire()
}

/** Puts a dataset back from the corbeille. */
export async function restaurerJeu(j: JeuRetire): Promise<void> {
  const d = dossierReel()
  if (!d) return
  const { retire: _retire, ...jeu } = j
  void _retire
  const remis: JeuDonnees = { ...jeu, modifie: trace() }
  await ecrireJeu(d, remis)
  await supprimer(d.repertoire, `${REPERTOIRE_CORBEILLE}/${j.id}.json`)
  if (etat.etat === 'pret') poser({ ...etat, jeux: [...etat.jeux, remis], corbeille: etat.corbeille.filter((x) => x.id !== j.id) })
  await noter(d.repertoire, { quoi: 'restauration', fichier: j.fichier, detail: 'remis dans le dossier' }).catch(() => undefined)
  void rafraichirInventaire()
}

/** Removes a dataset for good (its file stays in sources/). */
export async function supprimerDefinitivement(j: JeuRetire): Promise<void> {
  const d = dossierReel()
  if (!d) return
  await supprimer(d.repertoire, `${REPERTOIRE_CORBEILLE}/${j.id}.json`)
  if (etat.etat === 'pret') poser({ ...etat, corbeille: etat.corbeille.filter((x) => x.id !== j.id) })
}

/** The dropped file of a dataset, read back from sources/ — for a part of a multi-campaign export, that part alone. */
export async function fichierDuJeu(j: JeuDonnees): Promise<File | null> {
  const d = dossierReel()
  if (!d || !j.source) return null
  return partieDuFichier(await lireFichierDisque(d.repertoire, j.source), j)
}

/** A dataset's own part of its file (the file itself, unless it is a part of a multi-campaign export). */
export async function partieDuFichier(f: File | null, j: Pick<JeuDonnees, 'extrait'>): Promise<File | null> {
  if (!f || !j.extrait) return f
  const { lire } = await import('../lecture/lire')
  return lire('extraire', f, j.extrait)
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
/** Some files of a drop could not be added: the others were. */
export class DepotPartiel extends Error {
  readonly ajoutes: JeuDonnees[]
  readonly refuses: { fichier: string; raison: string }[]
  constructor(ajoutes: JeuDonnees[], refuses: { fichier: string; raison: string }[]) {
    super(
      refuses.length === 1
        ? `« ${refuses[0].fichier} » n’a pas été ajouté : ${refuses[0].raison}`
        : `${refuses.length} fichiers n’ont pas été ajoutés :\n${refuses.map((r) => `« ${r.fichier} » : ${r.raison}`).join('\n')}`,
    )
    this.name = 'DepotPartiel'
    this.ajoutes = ajoutes
    this.refuses = refuses
  }
}

/** Why a dropped file cannot be read: it is no longer where it was chosen, or not on the disk yet. */
const ILLISIBLE =
  'le navigateur ne peut pas le lire. Fichier déplacé, supprimé ou modifié depuis son choix, pièce jointe glissée depuis Outlook, fichier ouvert dans un zip ou fichier OneDrive pas encore téléchargé : enregistrez-le d’abord sur le disque (ou « Toujours conserver sur cet appareil »), puis déposez-le à nouveau.'

/**
 * A copy in memory of a dropped file: read at once, before anything else,
 * so that a file that cannot be read is told apart from a dossier that
 * cannot be written to.
 */
async function enMemoire(f: File): Promise<File> {
  const octets = await f.arrayBuffer()
  return new File([octets], f.name, { type: f.type, lastModified: f.lastModified })
}

/**
 * Adds files to the open dossier: copied into sources/, recognised,
 * recorded. Each file on its own: one that fails does not stop the others;
 * the failures are thrown at the end as a DepotPartiel.
 */
export function ajouterAuDossier(fichiers: { fichier: File; source?: string }[], surProgres?: (fait: number) => void): Promise<JeuDonnees[]> {
  const suite = fileAjouts.then(async () => {
    const d = dossierReel()
    if (!d) return []
    // Read in the worker: a large workbook never freezes the page.
    const { lire } = await import('../lecture/lire')
    const reconnaitre = (f: File) => lire('reconnaitre', f)
    // Datasets on disk, to recognise a file dropped again.
    const existants = (await lireTout(d.repertoire).catch(() => null))?.jeux ?? (etat.etat === 'pret' ? etat.jeux : [])
    const ajoutes: JeuDonnees[] = []
    const refuses: { fichier: string; raison: string }[] = []
    let fait = 0
    for (const { fichier: depose, source: connue } of fichiers) {
      let fichier: File
      try {
        fichier = await enMemoire(depose)
      } catch {
        refuses.push({ fichier: depose.name, raison: ILLISIBLE })
        surProgres?.(++fait)
        continue
      }
      let source: string | null
      try {
        source = connue ?? (await copierSource(fichier, d))
      } catch (e) {
        refuses.push({ fichier: depose.name, raison: `copie dans le dossier impossible. ${messageErreur(e)}` })
        surProgres?.(++fait)
        continue
      }
      if (!source) continue
      let reconnu: Reconnu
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
          unites: [],
          aVerifier: [`Lecture impossible : ${(e as Error).message}`],
          campagne: null,
          regime: null,
        }
      }
      const t = trace()
      // A multi-campaign export: one dataset per campaign and matrix, all on the same file.
      const { parties, ...seul } = reconnu
      const lus: (Reconnu & { extrait?: string })[] = parties?.length ? parties : [seul]
      for (const r of lus) {
        const deja = existants.find((j) => j.source === source && (j.extrait ?? '') === (r.extrait ?? ''))
        const j: JeuDonnees = deja
          ? // A file dropped again: what was read is updated, what was set by hand is kept.
            { ...deja, ...r, campagne: deja.campagne ?? r.campagne, regime: deja.regime ?? r.regime, taille: fichier.size, modifie: t }
          : { id: nouvelIdentifiant(), fichier: fichier.name, source, taille: fichier.size, ...r, ajoute: t, modifie: t }
        try {
          await ecrireJeu(d, j)
        } catch (e) {
          refuses.push({ fichier: depose.name, raison: `enregistrement dans le dossier impossible. ${messageErreur(e)}` })
          break
        }
        await noter(d.repertoire, { quoi: 'depot', fichier: j.fichier, detail: deja ? 'déposé à nouveau, relu' : `${j.resume || j.type}` }).catch(() => undefined)
        ajoutes.push(j)
      }
      surProgres?.(++fait)
    }
    if (dossierReel() === d) {
      if (etat.etat === 'pret') majLocale(ajoutes)
      void rafraichirInventaire()
    }
    if (refuses.length) throw new DepotPartiel(ajoutes, refuses)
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

