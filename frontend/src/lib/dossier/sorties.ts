/**
 * What can be made of the dossier's data ("Analyser et exporter"): each
 * output is a tool, opened with the chosen datasets already loaded. An
 * output that the chosen data cannot feed says what is missing.
 *
 * Pure: takes the chosen datasets and their campaigns, returns which files
 * go to which tool, and how.
 */

import { LIBELLES_MATRICE, libelleCampagne, SITE, type JeuDonnees, type Matrice } from './donnees'

export type IdSortie =
  | 'resultats-labo'
  | 'conditions-nappe'
  | 'suivi-temporel'
  | 'interpretation-pfas'
  | 'chromatogrammes'
  | 'cartographie'
  | 'modele-3d'
  | 'logs-forage'
  | 'points'
  | 'conformite-rejets'
  | 'verification-livrables'

export type GroupeSortie = 'tableaux' | 'interpretations' | 'synthese' | 'controle'

export const LIBELLES_GROUPE: Record<GroupeSortie, string> = {
  tableaux: 'Tableaux et exports',
  interpretations: 'Interprétations',
  synthese: 'Synthèse et terrain',
  controle: 'Contrôle',
}

export interface Sortie {
  id: IdSortie
  titre: string
  description: string
  groupe: GroupeSortie
  /** Identifier of the receiving tool (transmission). */
  outil: string
  route?: string
  page?: string
  /** What comes out: "Excel", "Excel et figures"… */
  produit: string
}

export const SORTIES: Sortie[] = [
  {
    id: 'resultats-labo',
    titre: 'Tableau de résultats',
    description: 'Mis en forme, comparé aux valeurs guides ; export standard ou expert (amont / aval, profondeur, filières ISDI).',
    groupe: 'tableaux',
    outil: 'resultats-labo',
    route: '/resultats-labo',
    produit: 'Excel',
  },
  {
    id: 'conditions-nappe',
    titre: 'Conditions de la nappe',
    description: 'Purges, paramètres physico-chimiques, qualité des prélèvements, atténuation naturelle.',
    groupe: 'tableaux',
    outil: 'resultats-labo',
    route: '/resultats-labo',
    produit: 'Excel',
  },
  {
    id: 'suivi-temporel',
    titre: 'Suivi temporel',
    description: 'Chaque ouvrage et chaque composé dans le temps : tendances, ruptures, piézométrie, déchloration.',
    groupe: 'interpretations',
    outil: 'suivi-temporel',
    route: '/suivi-temporel',
    produit: 'Excel et figures',
  },
  {
    id: 'interpretation-pfas',
    titre: 'Interprétation PFAS',
    description: 'Somme des 20, TFA, profils par longueur de chaîne, pistes de sources.',
    groupe: 'interpretations',
    outil: 'interpretation-pfas',
    route: '/interpretation-pfas',
    produit: 'Excel',
  },
  {
    id: 'chromatogrammes',
    titre: 'Chromatogrammes hydrocarbures',
    description: 'Produit probable, origine, biodégradation, âge approché.',
    groupe: 'interpretations',
    outil: 'chromatogrammes',
    route: '/chromatogrammes',
    produit: 'Fiche de lecture',
  },
  {
    id: 'cartographie',
    titre: 'Cartographie des résultats',
    description: "Carte 2D à l'échelle : sur chaque point, la courbe d'un paramètre ou un camembert ; fonds IGN, parcelle, géologie, BSS, isopièzes.",
    groupe: 'synthese',
    outil: 'cartographie',
    route: '/cartographie',
    produit: 'PNG, SVG, PDF',
  },
  {
    id: 'modele-3d',
    titre: 'Modèle 3D et schéma conceptuel',
    description: 'Logs, géologie, nappe, panache et sa délimitation, terres par filière, schéma conceptuel exportable.',
    groupe: 'synthese',
    outil: 'modele-3d',
    route: '/modele-3d',
    produit: 'Vue 3D, SVG',
  },
  {
    id: 'logs-forage',
    titre: 'Logs de forage',
    description: 'Logs au format ERM : lithologie, équipement, PID, échantillons et résultats.',
    groupe: 'synthese',
    outil: 'logs-forage',
    route: '/logs-forage',
    produit: 'PDF, SVG',
  },
  {
    id: 'points',
    titre: "Points d'investigation",
    description: 'Carte, conversions Lambert 93 / WGS 84, exports GeoJSON, KML, GPX, EDD EQuIS.',
    groupe: 'synthese',
    outil: 'points',
    route: '/points',
    produit: 'SIG, EQuIS',
  },
  {
    id: 'conformite-rejets',
    titre: 'Conformité des rejets',
    description: 'Rejets air ou eau d’une unité de traitement au regard de l’arrêté du 2 février 1998.',
    groupe: 'controle',
    outil: 'conformite-rejets',
    route: '/conformite-rejets',
    produit: 'Excel',
  },
  {
    id: 'verification-livrables',
    titre: 'Vérification de livrables',
    description: 'ATTES, IOTA, NF X31-620, référentiel LNE SSP.',
    groupe: 'controle',
    outil: 'verification-livrables',
    route: '/verification-livrables',
    produit: 'Excel',
  },
]

/** A group of files of one campaign, by index in `fichiers`. */
export interface LotTransmis {
  indices: number[]
  date: string
  regime: 'HE' | 'BE' | null
  libelle: string
}

/** Options handed to Résultats labo. */
export interface OptionsResultats {
  matrice: 'eau' | 'sol' | 'air'
  milieu?: 'gaz du sol' | 'air intérieur'
  principale: LotTransmis
  /** Sampling sheets of the main campaign. */
  fiches: number[]
  /** Open on the aquifer's conditions. */
  nappe?: boolean
  /** Sample → point chosen in the dossier ('' : no point), over the automatic match. */
  associations?: Record<string, string>
}

/** Options handed to Suivi temporel: what the dossier knows of each file (same order as the files). */
export interface OptionsSuivi {
  /** Sampling date and regime of each file as set in the dossier ('' / null: as read in the file). */
  fichiers: { date: string; regime: 'HE' | 'BE' | null; campagne?: string | null }[]
  associations: Record<string, string>
}

/** The sample → point choices made in the dossier on these datasets. */
export function associationsDe(jeux: JeuDonnees[]): Record<string, string> {
  return Object.assign({}, ...jeux.map((j) => j.associations ?? {}))
}

/** Options handed to the Logs de forage page: workbooks of logs, then of soil results. */
export interface OptionsLogs {
  logs: number[]
  labo: number[]
}

export interface OptionsRejets {
  milieu: 'air' | 'eau'
}

export type Preparation =
  | { possible: true; jeux: JeuDonnees[]; options: unknown; resume: string }
  | { possible: false; raison: string }

const pluriel = (n: number, mot: string) => `${n} ${mot}${n > 1 ? 's' : ''}`
const non = (raison: string): Preparation => ({ possible: false, raison })

/** Lab reports of the matrices that Résultats labo reads. */
const MATRICES_LABO: Matrice[] = ['eau', 'sol', 'gaz', 'air']

function parCampagne(jeux: JeuDonnees[], place: Map<string, string | null>): [string, JeuDonnees[]][] {
  const m = new Map<string, JeuDonnees[]>()
  for (const j of jeux) {
    const c = place.get(j.id) ?? ''
    if (!m.has(c)) m.set(c, [])
    m.get(c)!.push(j)
  }
  // Most recent first; files with no campaign last.
  return [...m.entries()].sort((a, b) => (b[0] || '0').localeCompare(a[0] || '0'))
}

function lot(liste: JeuDonnees[], tous: JeuDonnees[], campagne: string): LotTransmis {
  const dates = liste.map((j) => j.date).filter(Boolean).sort()
  const regimes = liste.map((j) => j.regime).filter(Boolean)
  return { indices: liste.map((j) => tous.indexOf(j)), date: dates[0] ?? '', regime: (regimes[0] as 'HE' | 'BE' | undefined) ?? null, libelle: campagne ? libelleCampagne(campagne) : 'sans campagne' }
}

function resultats(selection: JeuDonnees[], place: Map<string, string | null>, nappe: boolean): Preparation {
  const labo = selection.filter((j) => j.type === 'labo' && j.matrice && MATRICES_LABO.includes(j.matrice))
  if (nappe) {
    const eaux = labo.filter((j) => j.matrice === 'eau')
    const fiches = selection.filter((j) => j.type === 'fiches')
    if (!eaux.length) return non('Il faut un rapport du laboratoire sur les eaux souterraines.')
    if (!fiches.length) return non('Il faut les fiches de prélèvement des eaux souterraines (niveaux, purges, paramètres de terrain).')
  }
  if (!labo.length) return non('Aucun rapport de laboratoire (eaux, sols, gaz du sol ou air) dans la sélection.')
  const matrices = [...new Set(labo.map((j) => j.matrice!))]
  if (matrices.length > 1) return non(`Une matrice à la fois : la sélection mêle ${matrices.map((m) => LIBELLES_MATRICE[m].toLowerCase()).join(', ')}.`)
  const m = matrices[0]
  const groupes = parCampagne(labo, place)
  if (m === 'eau') {
    const [principale, ...autres] = groupes
    const fiches = selection.filter((j) => j.type === 'fiches' && (place.get(j.id) ?? '') === principale[0])
    const jeux = [...principale[1], ...fiches]
    const options: OptionsResultats = {
      matrice: 'eau',
      principale: lot(principale[1], jeux, principale[0]),
      fiches: fiches.map((j) => jeux.indexOf(j)),
      nappe,
      associations: associationsDe(jeux),
    }
    return {
      possible: true,
      jeux,
      options,
      resume: `${principale[0] ? libelleCampagne(principale[0]) : 'Campagne sans date'}${autres.length ? `, la plus récente des ${groupes.length} campagnes choisies` : ''}${fiches.length ? ` · ${pluriel(fiches.length, 'fichier')} de fiches` : ''}`,
    }
  }
  const options: OptionsResultats = {
    matrice: m === 'sol' ? 'sol' : 'air',
    ...(m === 'gaz' ? { milieu: 'gaz du sol' as const } : m === 'air' ? { milieu: 'air intérieur' as const } : {}),
    principale: lot(labo, labo, groupes[0][0]),
    fiches: [],
    associations: associationsDe(labo),
  }
  return { possible: true, jeux: labo, options, resume: `${LIBELLES_MATRICE[m]} · ${pluriel(labo.length, 'rapport')} réunis dans un tableau` }
}

/** The datasets an output takes from the selection, or why it cannot be made. */
export function preparer(id: IdSortie, selection: JeuDonnees[], place: Map<string, string | null>): Preparation {
  switch (id) {
    case 'resultats-labo':
      return resultats(selection, place, false)
    case 'conditions-nappe':
      return resultats(selection, place, true)
    case 'suivi-temporel': {
      const jeux = selection.filter((j) => (j.type === 'labo' && j.matrice === 'eau') || j.type === 'fiches' || j.type === 'historique')
      const campagnes = new Set(jeux.filter((j) => j.type === 'labo').map((j) => place.get(j.id) ?? j.id))
      const historique = jeux.some((j) => j.type === 'historique')
      if (!jeux.some((j) => j.type !== 'fiches')) return non('Aucun résultat d’eaux souterraines dans la sélection.')
      if (campagnes.size < 2 && !historique) return non('Il faut au moins deux campagnes d’eaux souterraines (ou un tableau historique).')
      const options: OptionsSuivi = {
        fichiers: jeux.map((j) => {
          const c = j.type === 'historique' ? null : (place.get(j.id) ?? null)
          return { date: j.type === 'historique' ? '' : j.date, regime: j.regime, campagne: c && c !== SITE ? c : null }
        }),
        associations: associationsDe(jeux),
      }
      return { possible: true, jeux, options, resume: `${pluriel(campagnes.size, 'campagne')}${historique ? ' et l’historique' : ''} · ${pluriel(jeux.length, 'fichier')}` }
    }
    case 'interpretation-pfas': {
      const jeux = selection.filter((j) => j.type === 'labo' && (j.matrice === 'eau' || j.matrice === 'sol') && j.familles.includes('PFAS'))
      if (!jeux.length) return non('Aucun PFAS analysé dans les rapports sélectionnés.')
      return { possible: true, jeux, options: null, resume: pluriel(jeux.length, 'rapport') + ' avec des PFAS' }
    }
    case 'chromatogrammes': {
      const jeux = selection.filter((j) => j.type === 'chromato')
      if (!jeux.length) return non('Aucun chromatogramme dans la sélection.')
      return { possible: true, jeux, options: null, resume: pluriel(jeux.length, 'chromatogramme') }
    }
    case 'cartographie': {
      const jeux = selection.filter((j) => j.type === 'historique' || j.type === 'fiches' || j.type === 'logs' || (j.type === 'labo' && (j.matrice === 'eau' || j.matrice === 'sol' || j.matrice === 'gaz')))
      if (!jeux.some((j) => j.type === 'labo' || j.type === 'historique')) return non('Il faut des résultats (eaux souterraines, sols ou gaz du sol) dans la sélection.')
      return { possible: true, jeux, options: null, resume: `${pluriel(jeux.length, 'fichier')} · coordonnées reprises des points d’investigation` }
    }
    case 'modele-3d': {
      const utiles = selection.filter((j) => j.type === 'logs' || j.type === 'points' || j.type === 'historique' || j.type === 'fiches' || (j.type === 'labo' && j.matrice !== 'rejet' && j.matrice !== 'air'))
      if (!utiles.length) return non("Il faut des logs, les coordonnées des ouvrages ou des résultats (eaux, sols, gaz du sol).")
      return { possible: true, jeux: utiles, options: null, resume: `${pluriel(utiles.length, 'fichier')} du dossier` }
    }
    case 'logs-forage': {
      const logs = selection.filter((j) => j.type === 'logs')
      if (!logs.length) return non('Aucun classeur de logs dans la sélection.')
      // The soil results are attached to the logs' samples.
      const labo = selection.filter((j) => j.type === 'labo' && j.matrice === 'sol')
      const jeux = [...logs, ...labo]
      const options: OptionsLogs = { logs: logs.map((_, i) => i), labo: labo.map((_, i) => logs.length + i) }
      return { possible: true, jeux, options, resume: `${pluriel(logs.length, 'classeur')}${labo.length ? ` · ${pluriel(labo.length, 'rapport')} de sols rattaché${labo.length > 1 ? 's' : ''} aux échantillons` : ''}` }
    }
    case 'points': {
      const jeux = selection.filter((j) => j.type === 'points')
      if (!jeux.length) return non("Aucun fichier de coordonnées d'ouvrages dans la sélection.")
      return { possible: true, jeux, options: null, resume: `${pluriel(jeux.length, 'fichier')} de coordonnées d'ouvrages` }
    }
    case 'conformite-rejets': {
      const jeux = parCampagne(
        selection.filter((j) => j.type === 'labo' && j.matrice === 'rejet'),
        place,
      ).flatMap(([, l]) => l)
      if (!jeux.length) return non('Aucune analyse de rejet dans la sélection.')
      // The tool reads one file: the most recent.
      const options: OptionsRejets = { milieu: /^Rejet air/.test(jeux[0].resume) ? 'air' : 'eau' }
      return { possible: true, jeux: [jeux[0]], options, resume: `${jeux[0].fichier}${jeux.length > 1 ? ' (le plus récent)' : ''}` }
    }
    case 'verification-livrables': {
      const jeux = selection.filter((j) => j.type === 'livrable')
      if (!jeux.length) return non('Aucun document à vérifier dans la sélection.')
      return { possible: true, jeux, options: null, resume: pluriel(jeux.length, 'document') }
    }
  }
}
