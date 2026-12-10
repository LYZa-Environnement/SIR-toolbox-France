/**
 * The other tools' work in the open dossier, read as sources of the model:
 * Logs de forage (boreholes, lithology, equipment, soil results attached to
 * the samples), Suivi temporel (every campaign, as grouped and corrected
 * there) and Résultats labo (one soil or groundwater campaign, with the
 * campaigns compared to it). Each tool's file is read as it is on disk,
 * without changing it.
 */

import type { Repertoire } from '../dossier/acces.ts'
import { lireFichierDisque, listerFichiers, lireTexte } from '../dossier/acces.ts'
import { campagneDe, libelleCampagne, SITE, type JeuDonnees } from '../dossier/donnees.ts'
import { lireJeu, REPERTOIRE_DONNEES } from '../dossier/inventaire.ts'
import { etape, etapeAsync, noter } from '../diagnostic.ts'
import { lire as lireAuLoin } from '../lecture/lire.ts'
import { pointDe, referentiel, type PointRef } from '../dossier/association.ts'
import { placerSurLesPoints } from './placement.ts'
import { extrairePoints } from '../dossier/points.ts'
import { lireEnveloppe, nomFichierOutil } from '../dossier/format.ts'
import type { Lecture } from '../resultats/parse.ts'
import type { Regime } from '../resultats/campagnes.ts'
import type { FicheTerrain, ParamTerrain } from '../nappe/fiches.ts'
import { convertir, lireNombre, volumeLitres } from '../resultats/calc.ts'
import { lireDate } from '../suivi/dates.ts'
import type { FichierLu } from '../suivi/import.ts'
import { nouvelId, type CampagneSaisie, type Corrections, type Lot, type Releve } from '../suivi/modele.ts'
import { cleSol, depuisLogsForage } from './logs.ts'
import type { LectureGaz, ParametreSol, Source, ValeurSol } from './types.ts'

const pluriel = (n: number, mot: string) => `${n} ${mot}${n > 1 ? 's' : ''}`

/** Suivi temporel's state (suivi-temporel.json). */
export function depuisSuiviTemporel(donnees: unknown): Source | null {
  const d = donnees as { fichiers?: FichierLu[]; campagnes?: CampagneSaisie[]; corrections?: Corrections } | null
  const fichiers = (d?.fichiers ?? []).filter((f) => f && Array.isArray(f.lots))
  if (!fichiers.length) return null
  const lots = fichiers.flatMap((f) => f.lots)
  const releves = fichiers.flatMap((f) => f.releves ?? [])
  const campagnes = (d?.campagnes ?? []).filter((c) => c.date)
  return {
    id: 'dossier:suivi-temporel',
    origine: 'dossier',
    outil: 'suivi-temporel',
    nom: 'Suivi temporel',
    resume: [pluriel(campagnes.length, 'campagne'), pluriel(fichiers.length, 'fichier'), releves.length ? pluriel(releves.length, 'relevé') : null].filter(Boolean).join(' · '),
    forages: [],
    parametresSol: [],
    sols: [],
    eaux: { lots, campagnes: d?.campagnes ?? [], releves, ouvrages: fichiers.flatMap((f) => f.ouvrages ?? []), corrections: d?.corrections ?? null },
    avertissements: [],
  }
}

interface EtatResultats {
  matrice?: 'eau' | 'sol' | 'air' | null
  lecture?: Lecture | null
  fichier?: string
  infoPrincipale?: { date?: string; regime?: Regime }
  autres?: { lecture: Lecture; fichier: string; date: string; regime: Regime }[]
  /** Conditions de la nappe: the groundwater sampling sheets read there. */
  etatNappe?: { fiches?: FicheTerrain[]; fichiersFiches?: string[] } | null
  /** Air and soil gas: "gaz du sol", "air intérieur"… */
  milieu?: string
  /** Air: sampling duration and flows entered (or read on the sheets), by sample. */
  saisies?: Record<string, { duree?: string; debitDebut?: string; debitFin?: string }>
}

/**
 * Soil gas of Résultats labo as concentrations (µg/m³): masses per support
 * converted with the sampled volume entered there (flow × duration, calc.ts),
 * concentrations given by the lab taken as they are. Measurement zone only.
 */
export function gazDeResultats(d: EtatResultats, nom: string): { gaz: LectureGaz; sansVolume: string[] } | null {
  const lecture = d.lecture
  if (!lecture) return null
  const concentration = lecture.mode === 'concentration'
  const parametres: ParametreSol[] = lecture.parametres.CM.map((p) => ({
    cle: cleSol(p.nom, p.cas, false),
    nom: p.nom,
    cas: p.cas,
    unite: concentration ? p.unite : 'µg/m³',
    famille: p.famille,
    eluat: false,
  }))
  const points: Record<string, Record<string, ValeurSol>> = {}
  const sansVolume: string[] = []
  for (const pt of lecture.points) {
    const s = d.saisies?.[pt.nom]
    const volume = concentration ? null : volumeLitres({ duree: lireNombre(s?.duree ?? ''), debitDebut: lireNombre(s?.debitDebut ?? ''), debitFin: lireNombre(s?.debitFin ?? '') })
    if (!concentration && !volume) {
      sansVolume.push(pt.nom)
      continue
    }
    const r: Record<string, ValeurSol> = {}
    lecture.parametres.CM.forEach((p, i) => {
      const m = lecture.valeurs.CM[pt.nom]?.[p.cle]
      if (!m || m.valeur === null) return
      if (concentration) r[parametres[i].cle] = { valeur: m.valeur, inferieur: m.inferieur, brut: m.brut }
      else {
        const c = convertir(m, p, volume, 'µg/m³')
        if (c) r[parametres[i].cle] = { valeur: c.valeur, inferieur: c.inferieur, brut: `${c.inferieur ? '<' : ''}${String(Number(c.valeur.toPrecision(3))).replace('.', ',')}` }
      }
    })
    points[pt.nom] = r
  }
  return { gaz: { fichier: nom, date: d.infoPrincipale?.date ?? '', parametres, points }, sansVolume }
}

/**
 * Water levels of the groundwater sampling sheets, as Suivi temporel reads
 * them (suivi/import.ts): static level below the measuring point, its
 * elevation, the head when the sheet gives it, end-of-purge readings. A
 * sheet without a readable date takes the campaign's date.
 */
export function relevesDesFiches(fiches: FicheTerrain[], dateCampagne: string, source: string): Releve[] {
  const releves: Releve[] = []
  for (const x of fiches) {
    if (x.vide) continue
    const date = lireDate(x.date) ?? dateCampagne
    if (!date) continue
    const terrain: Partial<Record<ParamTerrain, number>> = {}
    for (const [k, v] of Object.entries(x.finale ?? {}) as [ParamTerrain, { valeur: number } | undefined][]) if (v) terrain[k] = v.valeur
    releves.push({ ouvrage: x.ouvrage || x.onglet, date, profondeur: x.niveauStatique, charge: x.charge, terrain, repere: x.altitudeRepere, profondeurPompage: x.profondeurPompage, prelevement: x.prelevement ?? null, crepine: x.crepine ?? null, pompeSousFond: x.pompeSousFond ?? null, profondeurOuvrage: x.profondeurOuvrage ?? null, ...(x.notePrelevement ? { notePrelevement: x.notePrelevement } : {}), fiche: true, source })
  }
  return releves
}

/** Résultats labo's state (resultats-labo.json): soil results, or groundwater campaigns. */
export function depuisResultatsLabo(donnees: unknown): Source | null {
  const d = donnees as EtatResultats | null
  if (!d?.matrice || (!d.lecture && !d.etatNappe?.fiches?.length)) return null
  const nom = d.fichier || 'Résultats labo'
  if (d.matrice === 'sol' && d.lecture)
    return {
      id: 'dossier:resultats-labo',
      origine: 'dossier',
      outil: 'resultats-labo',
      nom: 'Résultats labo (sols)',
      resume: `${pluriel(d.lecture.points.length, 'échantillon')} de sol · ${nom}`,
      forages: [],
      parametresSol: [],
      sols: [{ fichier: nom, lecture: d.lecture, date: d.infoPrincipale?.date ?? '' }],
      eaux: null,
      avertissements: [],
    }
  if (d.matrice === 'air') {
    if (!/gaz/i.test(d.milieu ?? 'gaz du sol')) return null
    const g = gazDeResultats(d, nom)
    if (!g || !Object.keys(g.gaz.points).length) return null
    return {
      id: 'dossier:resultats-labo',
      origine: 'dossier',
      outil: 'resultats-labo',
      nom: 'Résultats labo (gaz du sol)',
      resume: `${pluriel(Object.keys(g.gaz.points).length, 'prélèvement')} de gaz du sol · ${nom}`,
      forages: [],
      parametresSol: [],
      sols: [],
      eaux: null,
      gaz: [g.gaz],
      avertissements: g.sansVolume.length ? [`volume prélevé inconnu (durée ou débit à saisir dans Résultats labo) : ${g.sansVolume.join(', ')}.`] : [],
    }
  }
  if (d.matrice !== 'eau') return null
  const campagnes = d.lecture ? [{ lecture: d.lecture, fichier: nom, date: d.infoPrincipale?.date ?? '', regime: d.infoPrincipale?.regime ?? null }, ...(d.autres ?? [])] : []
  const lots: Lot[] = campagnes.map((c) => ({ id: nouvelId('l'), fichier: c.fichier, lecture: c.lecture, date: c.date, origineDate: c.date ? 'saisie' : '', libelle: '', regime: c.regime }))
  const sansDate = lots.filter((l) => !l.date).length
  const fiches = d.etatNappe?.fiches ?? []
  const releves = relevesDesFiches(fiches, d.infoPrincipale?.date ?? '', 'Fiches de prélèvement (Résultats labo)')
  const fichesSansDate = fiches.filter((f) => !f.vide).length - releves.length
  return {
    id: 'dossier:resultats-labo',
    origine: 'dossier',
    outil: 'resultats-labo',
    nom: 'Résultats labo (eaux souterraines)',
    resume: [
      lots.length ? pluriel(lots.length, 'campagne') : null,
      d.lecture ? pluriel(d.lecture.points.length, 'échantillon') : null,
      releves.length ? `${pluriel(releves.length, 'fiche')} de prélèvement (${releves.filter((r) => r.profondeur !== null || r.charge !== null).length} niveau(x) d’eau)` : null,
    ]
      .filter(Boolean)
      .join(' · '),
    forages: [],
    parametresSol: [],
    sols: [],
    eaux: { lots, campagnes: [], releves, ouvrages: [], corrections: null },
    avertissements: [
      ...(sansDate ? ['date de campagne à saisir dans Résultats labo (une campagne sans date ne peut pas être placée dans le temps).'] : []),
      ...(fichesSansDate > 0 ? [`${pluriel(fichesSansDate, 'fiche')} de prélèvement sans date lisible ni date de campagne : niveaux non placés dans le temps.`] : []),
    ],
  }
}

const LECTEURS: { outil: 'logs-forage' | 'suivi-temporel' | 'resultats-labo'; lire: (d: unknown) => Source | null }[] = [
  { outil: 'logs-forage', lire: (d) => depuisLogsForage(d) },
  { outil: 'suivi-temporel', lire: depuisSuiviTemporel },
  { outil: 'resultats-labo', lire: depuisResultatsLabo },
]

export interface LectureDossier {
  sources: Source[]
  erreurs: string[]
  /** Files read and their last change: the same signature, nothing changed on disk. */
  signature: string
}

/** Sources already read, by dataset and version: coming back to the tab reads only what changed. */
const cache = new Map<string, Source | null>()

/** Types of datasets the model reads. */
const TYPES_MODELE = new Set(['logs', 'labo', 'fiches', 'historique'])

/**
 * The dossier's data (donnees/, see lib/dossier/inventaire.ts): one source
 * per dataset, dated and placed as in the dossier. The tools' former files
 * (Logs de forage, Suivi temporel, Résultats labo) are still read for what
 * the dossier's data does not hold — a dossier whose logs are only in the
 * standalone Logs de forage page, for instance.
 */
export async function lireSourcesDossier(repertoire: Repertoire): Promise<LectureDossier> {
  const sources: Source[] = []
  const erreurs: string[] = []
  const signature: string[] = []
  const jeux: JeuDonnees[] = []
  for (const f of await listerFichiers(repertoire, REPERTOIRE_DONNEES).catch(() => [])) {
    if (!f.nom.endsWith('.json')) continue
    try {
      const lu = await lireTexte(repertoire, `${REPERTOIRE_DONNEES}/${f.nom}`)
      if (lu) jeux.push(lireJeu(lu.texte, f.nom))
    } catch (e) {
      erreurs.push(`${f.nom} : ${(e as Error).message}`)
    }
  }
  const utiles = jeux.filter((j) => TYPES_MODELE.has(j.type) && j.matrice !== 'rejet' && j.matrice !== 'air')
  noter('dossier lu', `${jeux.length} jeux de données, ${utiles.length} utiles au modèle (${utiles.map((j) => `${j.type}/${j.matrice ?? '-'} ${Math.round(j.taille / 1024)} ko`).join(', ')})`)
  const place = campagneDe(jeux)
  // Samples named after the points ("PZ3-HE") placed on them, as matched in the dossier.
  let points: PointRef[] = []
  try {
    const lu = await lireTexte(repertoire, 'points.json')
    if (lu) points = extrairePoints(lireEnveloppe(lu.texte, 'points', 'points.json').donnees)
  } catch {
    /* without points, the logs' boreholes */
  }
  const ref = referentiel(points, jeux)
  const refCle = ref.map((p) => p.nom).join(',')
  for (const j of utiles) {
    const cle = `${j.id}:${j.modifie.le}:${j.taille}:${j.date}:${j.regime}:${place.get(j.id)}:${refCle}`
    signature.push(cle)
    try {
      let s = cache.get(cle)
      if (s === undefined) {
        // A part of a multi-campaign export (EQuIS): that part alone.
        const f = await etapeAsync(`lecture du fichier ${j.fichier}`, async () => {
          const brut = await lireFichierDisque(repertoire, j.source)
          return brut && j.extrait ? lireAuLoin('extraire', brut, j.extrait) : brut
        })
        if (!f) {
          erreurs.push(`${j.fichier} : introuvable dans ${j.source}.`)
          continue
        }
        const c = place.get(j.id)
        // Decoded in the readings' worker: a workbook of several megabytes takes seconds.
        s = await etapeAsync(`décodage de ${j.fichier}`, () => lireAuLoin('sourceDeFichier', f, `dossier:jeu:${j.id}`, {
          origine: 'dossier',
          matrice: j.matrice,
          date: j.origineDate === 'saisie' ? j.date : undefined,
          regime: j.regime,
          prefixe: c && c !== SITE ? libelleCampagne(c) : undefined,
        }), (r) => (r ? `${r.forages.length} forages, ${r.sols.length} lots de sols, ${r.eaux ? `${r.eaux.lots.length} lots d’eaux` : 'pas d’eaux'}` : 'rien pour le modèle'))
        if (s && j.matrice === 'gaz' && !s.gaz?.length) s = null
        // The dossier's campaign of the file is the campaign of its lots, whatever their dates.
        if (s?.eaux && c && c !== SITE) s = { ...s, eaux: { ...s.eaux, lots: s.eaux.lots.map((l) => ({ ...l, campagne: c })) } }
        // On the wells as matched in the dossier, the user's corrections included.
        if (s) {
          const brute = s
          s = etape(`rattachement aux ouvrages (${j.fichier})`, () =>
            placerSurLesPoints(brute, (nom) => {
              if (j.associations?.[nom] === '') return { ecarte: 'laissé sans ouvrage dans le dossier' }
              const ouvrage = pointDe(j, nom, ref)
              if (ouvrage) return { ouvrage }
              return ref.length ? { ecarte: 'sans ouvrage : à associer dans les contrôles du dossier' } : null
            }),
          )
        }
        cache.set(cle, s)
      }
      if (s) sources.push(s)
      else if (j.matrice === 'gaz') erreurs.push(`${j.fichier} : gaz du sol en masse par support, à convertir en µg/m³ dans Résultats labo (durée et débit des prélèvements) pour le modèle.`)
    } catch (e) {
      erreurs.push(`${j.fichier} : ${(e as Error).message}`)
    }
  }
  // The former tools' files, for what the dossier's data does not hold.
  const aDesLogs = utiles.some((j) => j.type === 'logs')
  const aDesResultats = utiles.some((j) => j.type !== 'logs')
  for (const { outil, lire } of LECTEURS) {
    if (outil === 'logs-forage' ? aDesLogs : aDesResultats) continue
    const nom = nomFichierOutil(outil)
    try {
      const lu = await lireTexte(repertoire, nom)
      if (!lu) continue
      signature.push(`${nom}:${lu.date}:${lu.texte.length}`)
      const s = lire(lireEnveloppe(lu.texte, outil, nom).donnees)
      if (s) sources.push(s)
    } catch (e) {
      erreurs.push(`${nom} : ${(e as Error).message}`)
    }
  }
  return { sources, erreurs, signature: signature.join('|') }
}
