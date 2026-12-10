/**
 * What a file dropped in a dossier holds, read with the tools' own readers:
 * the ERM logs workbook (Logs de forage), a lab report, sampling sheets or a
 * history table (Suivi temporel's reader, which also finds the sampling
 * dates), investigation points (Points d'investigation's reader), a
 * chromatogram or a document to check (by name and kind of file).
 *
 * Runs in the browser; the readers are loaded on first use.
 */

import { estNomChromato, famillesDe, matriceDuRapport, TYPES_SITE, SITE, type JeuDonnees, type Matrice, type OrigineDate, type TypeJeu } from './donnees'

export type Reconnu = Partial<Pick<JeuDonnees, 'typesOuvrages' | 'extrait'>> &
  Pick<
    JeuDonnees,
    'type' | 'matrice' | 'date' | 'dateFin' | 'origineDate' | 'resume' | 'ouvrages' | 'familles' | 'unites' | 'aVerifier' | 'campagne' | 'regime'
  > & {
    /** A multi-campaign export (EQuIS): one dataset per campaign and matrix, each with its `extrait`. */
    parties?: (Reconnu & { extrait: string })[]
  }

const pluriel = (n: number, mot: string) => `${n} ${mot}${n > 1 ? 's' : ''}`
const ext = (nom: string) => (/\.([a-z0-9]+)$/i.exec(nom)?.[1] ?? '').toLowerCase()

const TABLEURS = ['xlsx', 'xlsm', 'xls', 'ods', 'csv', 'txt']
const GEO = ['geojson', 'kml', 'kmz', 'gpx', 'shp', 'dbf', 'prj', 'cpg', 'shx']
const IMAGES = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp']
const DOCUMENTS = ['docx', 'doc', 'odt', 'rtf']

const minMax = (dates: string[]) => {
  const d = dates.filter(Boolean).sort()
  return { date: d[0] ?? '', dateFin: d[d.length - 1] ?? '' }
}

function vide(type: TypeJeu, matrice: Matrice | null = null): Reconnu {
  return { type, matrice, date: '', dateFin: '', origineDate: '', resume: '', ouvrages: [], familles: [], unites: [], aVerifier: [], campagne: null, regime: null }
}

async function dateDuNom(nom: string): Promise<{ date: string; origineDate: OrigineDate }> {
  const { dateDepuisNom } = await import('../suivi/dates.ts')
  const d = dateDepuisNom(nom)
  return d ? { date: d, origineDate: 'fichier' } : { date: '', origineDate: '' }
}

async function points(fichier: File): Promise<Reconnu | null> {
  const { lireFichiers } = await import('../localisations/lecture.ts')
  const { couches } = await lireFichiers([fichier])
  const pts = couches.flatMap((c) => c.points)
  if (!pts.length) return null
  const avecXY = pts.filter((p) => p.x !== null).length
  return {
    ...vide('points'),
    resume: `${pluriel(pts.length, 'ouvrage')} ou point${pts.length > 1 ? 's' : ''} de prélèvement${avecXY < pts.length ? `, dont ${avecXY} avec coordonnées` : ''}`,
    ouvrages: pts.map((p) => p.nom),
  }
}

/** An EQuIS export: each campaign and matrix it holds, a dataset of its own when there are several. */
async function edd(feuilles: import('../fichiers.ts').Feuille[]): Promise<Reconnu> {
  const { lireEdd, libelleExtrait } = await import('../resultats/edd.ts')
  const { parties, avertissements } = lireEdd(feuilles)
  const lus = parties.map((p) => {
    const l = p.lecture
    const r: Reconnu & { extrait: string } = {
      ...vide('labo', p.matrice),
      extrait: p.extrait,
      date: p.debut,
      dateFin: p.fin,
      origineDate: p.debut ? 'rapport' : '',
      resume: `${parties.length > 1 ? `Export EQuIS, ${libelleExtrait(p.extrait)} · ` : ''}${pluriel(l.points.length, 'échantillon')} · ${pluriel(l.parametres.CM.length, 'paramètre')}`,
      ouvrages: l.points.map((x) => x.nom),
      familles: famillesDe(l.parametres.CM),
      unites: l.unites,
      aVerifier: [
        ...avertissements,
        ...(p.debut ? [] : ['Date de prélèvement non trouvée : choisissez la campagne.']),
        ...((p.matrice === 'gaz' || p.matrice === 'air') && l.mode === 'support' ? ['Résultats en masse par support : la conversion en µg/m³ (durée et débit des prélèvements) se fait dans Résultats labo.'] : []),
      ],
    }
    return r
  })
  const entier = (r: Reconnu): Reconnu => {
    const copie = { ...r }
    delete copie.extrait
    return copie
  }
  if (lus.length === 1) return entier(lus[0])
  const annees = [...new Set(parties.map((p) => p.debut.slice(0, 4)).filter(Boolean))].sort()
  const campagnes = new Set(parties.map((p) => p.debut.slice(0, 7))).size
  // The file as a whole: what the drop shows; the parts are what the dossier records.
  return {
    ...entier(lus[0]),
    resume: `Export EQuIS multi-campagnes : ${pluriel(campagnes, 'campagne')}${annees.length ? ` (${annees[0]}–${annees[annees.length - 1]})` : ''} · ${pluriel(parties.length, 'lot')} (un par campagne et matrice), rangés chacun à sa date`,
    parties: lus,
  }
}

async function tableur(fichier: File): Promise<Reconnu> {
  const { lireFeuilles } = await import('../fichiers.ts')
  // 1. Borehole logs (ERM workbook).
  const feuillesDates = await lireFeuilles(fichier, { cellDates: true })
  // An EQuIS export of lab results (one row per result).
  const { estEdd } = await import('../resultats/edd.ts')
  // Raw cells, as the parts are later extracted from (lecture/fonctions.ts): the same dates, the same keys.
  if (estEdd(feuillesDates)) return edd(await lireFeuilles(fichier))
  const { lireClasseurLogs, resumeForages } = await import('../modele3d/logs.ts')
  const logs = lireClasseurLogs(feuillesDates, fichier.name)
  if (logs) {
    const { date, dateFin } = minMax(logs.forages.map((f) => f.date))
    return {
      ...vide('logs', 'sol'),
      date,
      dateFin,
      origineDate: date ? 'logs' : '',
      resume: resumeForages(logs.forages),
      ouvrages: logs.forages.map((f) => f.nom),
      typesOuvrages: Object.fromEntries(logs.forages.map((f) => [f.nom, f.equipement.some((e) => e.element === 'CREPINE') ? 'piezometre' : 'sondage'])),
      aVerifier: logs.avertissements,
    }
  }
  // 2. EQuIS GeologyEDD: the Locations sheet holds the points.
  if (feuillesDates.some((f) => /^locations$/i.test(f.nom.trim()))) {
    const p = await points(fichier)
    if (p) return p
  }
  // 3. History table, sampling sheets or lab report.
  const { lireFichier } = await import('../suivi/import.ts')
  const { LectureImpossible } = await import('../resultats/parse.ts')
  // The workbook decoded once (raw cells) for the lab report, the sheets and the sampling dates.
  const feuillesBrutes = await lireFeuilles(fichier)
  try {
    const lu = await lireFichier(fichier, feuillesBrutes)
    if (lu.type === 'fiches') {
      const { date, dateFin } = minMax(lu.releves.map((r) => r.date))
      return {
        ...vide('fiches', 'eau'),
        date,
        dateFin,
        origineDate: date ? 'fiches' : '',
        resume: lu.resume,
        ouvrages: [...new Set(lu.releves.map((r) => r.ouvrage))],
        aVerifier: [...lu.avertissements, ...(date ? [] : ['Aucune date lisible sur les fiches : choisissez la campagne.'])],
      }
    }
    if (lu.type === 'historique') {
      const dates = lu.lots.map((l) => l.date).filter(Boolean)
      const { date, dateFin } = minMax(dates)
      return {
        ...vide('historique', 'eau'),
        date,
        dateFin,
        origineDate: date ? 'rapport' : '',
        // A history spans several campaigns: kept with the site's data, read by the monitoring.
        campagne: SITE,
        resume: `${lu.resume}${date ? ` (${date.slice(0, 4)}–${dateFin.slice(0, 4)})` : ''}`,
        ouvrages: [...new Set(lu.lots.flatMap((l) => l.lecture.points.map((p) => p.nom)))],
        familles: famillesDe(lu.lots.flatMap((l) => l.lecture.parametres.CM)),
        aVerifier: lu.avertissements,
      }
    }
    const lot = lu.lots[0]
    const lecture = lot.lecture
    const noms = lecture.points.map((p) => p.nom)
    const { matrice, sur } = matriceDuRapport(lecture.unites, noms, fichier.name)
    // Every sampling date of the report, for a campaign spanning several days.
    const { datesPrelevement } = await import('../suivi/dates.ts')
    const { parEchantillon, toutes } = datesPrelevement(feuillesBrutes, lecture)
    const dates = Object.values(parEchantillon).length ? Object.values(parEchantillon) : toutes
    const etendue = minMax(dates)
    const date = lot.date
    const aVerifier = [...lu.avertissements.filter((a) => !/unités en \/kg/.test(a))]
    if (!sur) aVerifier.push(`Matrice déduite des unités (${lecture.unites.slice(0, 3).join(', ')}) : à confirmer.`)
    if (!date) aVerifier.push('Date de prélèvement non trouvée, ni dans le rapport ni dans le nom du fichier : choisissez la campagne.')
    return {
      ...vide('labo', matrice),
      date,
      dateFin: etendue.dateFin && etendue.dateFin > date ? etendue.dateFin : date,
      origineDate: lot.origineDate === 'rapport' ? 'rapport' : lot.origineDate === 'fichier' ? 'fichier' : '',
      resume: `${matrice === 'rejet' ? `Rejet ${/m\s*[3³]/i.test(lecture.unites.join(' ')) ? 'air' : 'eau'} · ` : ''}${pluriel(noms.length, 'échantillon')} · ${pluriel(lecture.parametres.CM.length, 'paramètre')}`,
      ouvrages: noms,
      familles: famillesDe(lecture.parametres.CM),
      unites: lecture.unites,
      aVerifier,
    }
  } catch (e) {
    if (!(e instanceof LectureImpossible)) throw e
    // 4. A table of points (surveyor, GPS, Field Maps).
    const p = await points(fichier).catch(() => null)
    if (p) return p
    return { ...vide('autre'), resume: 'Classeur non reconnu', aVerifier: [`Ni rapport de laboratoire, ni fiches, ni logs, ni coordonnées d'ouvrages : ${e.message}`] }
  }
}

/** What a file holds, its date and where it goes. */
export async function reconnaitre(fichier: File): Promise<Reconnu> {
  const e = ext(fichier.name)
  if (GEO.includes(e) || e === 'zip') {
    const p = await points(fichier).catch(() => null)
    if (p) return p
    return { ...vide('autre'), resume: 'Fichier géographique sans ouvrage lisible', aVerifier: ['Aucun ouvrage ni point de prélèvement lu dans ce fichier.'] }
  }
  if (e === 'json') {
    const p = await points(fichier).catch(() => null)
    if (p) return p
    return { ...vide('autre'), resume: 'Fichier JSON' }
  }
  if (TABLEURS.includes(e)) return tableur(fichier)
  if (IMAGES.includes(e) || (e === 'pdf' && estNomChromato(fichier.name))) {
    const d = await dateDuNom(fichier.name)
    return {
      ...vide('chromato', 'eau'),
      ...d,
      dateFin: d.date,
      resume: e === 'pdf' ? 'Chromatogramme (PDF)' : 'Chromatogramme (image)',
      aVerifier: [
        ...(IMAGES.includes(e) && !estNomChromato(fichier.name) ? ['Image rangée comme chromatogramme : à confirmer.'] : []),
        'Matrice (eaux ou sols) à confirmer.',
        ...(d.date ? [] : ['Date non trouvée dans le nom du fichier : choisissez la campagne.']),
      ],
    }
  }
  if (e === 'pdf' || DOCUMENTS.includes(e)) {
    return { ...vide('livrable'), resume: e === 'pdf' ? 'Document PDF' : 'Document Word', aVerifier: e === 'pdf' ? ['Rapport ou attestation à vérifier, ou rapport du laboratoire avec ses chromatogrammes ? Changez le type au besoin.'] : [] }
  }
  return { ...vide('autre'), resume: 'Format non lu par les outils' }
}

/** Datasets placed with the site's data by default (logs, points, documents). */
export const estDuSite = (t: TypeJeu) => TYPES_SITE.includes(t)
