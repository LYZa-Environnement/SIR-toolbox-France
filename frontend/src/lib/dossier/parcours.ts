/**
 * Where a site study stands, step by step, read from what the dossier
 * holds: site, points, logs, lab reports by campaign, deliverables.
 * Shown on the home page with the open dossier, each step with the tool
 * that takes it further.
 *
 * Pure.
 */
import { LIBELLES_MATRICE, ranger, type JeuDonnees, type Matrice } from './donnees'

export type EtatEtape = 'fait' | 'en-cours' | 'a-faire' | 'facultatif'

export interface Action {
  libelle: string
  /** In-app route. */
  route: string
}

export interface Etape {
  id: 'contexte' | 'terrain' | 'labo' | 'synthese' | 'conformite'
  titre: string
  etat: EtatEtape
  /** What the dossier holds for this step, in a line. */
  detail: string
  actions: Action[]
}

export interface Parcours {
  etapes: Etape[]
  /** Files the reading flagged, and files with no date nor campaign. */
  aVerifier: number
  aDater: number
}

const pluriel = (n: number, mot: string) => `${n} ${mot}${n > 1 ? 's' : ''}`

/** The study's steps for a dossier: `site` its address, `points` the number of investigation points. */
export function parcours(jeux: JeuDonnees[], site: { label: string } | null, points: number): Parcours {
  const nb = (t: JeuDonnees['type']) => jeux.filter((j) => j.type === t).length
  const r = ranger(jeux)
  const labo = jeux.filter((j) => j.type === 'labo' || j.type === 'historique')
  const campagnesLabo = r.campagnes.filter((c) => c.jeux.some((j) => j.type === 'labo' || j.type === 'historique'))
  const parMatrice = new Map<Matrice, number>()
  for (const c of campagnesLabo) {
    for (const m of new Set(c.jeux.filter((j) => j.type === 'labo' || j.type === 'historique').map((j) => j.matrice))) {
      if (m) parMatrice.set(m, (parMatrice.get(m) ?? 0) + 1)
    }
  }
  const eaux = parMatrice.get('eau') ?? 0
  const logs = nb('logs')
  const rejets = labo.filter((j) => j.matrice === 'rejet').length
  const livrables = nb('livrable')

  const etapes: Etape[] = []

  etapes.push({
    id: 'contexte',
    titre: 'Préparer',
    etat: site ? 'fait' : 'a-faire',
    detail: site ? `Site : ${site.label}` : 'Site à définir : il donne le contexte, la carte et les parcelles à tous les outils.',
    actions: site ? [{ libelle: 'Site Setting', route: '/site-setting' }] : [{ libelle: 'Définir le site', route: '/dossier' }],
  })

  const terrain = [points ? pluriel(points, 'point') : '', logs ? pluriel(logs, 'classeur') + ' de logs' : ''].filter(Boolean)
  etapes.push({
    id: 'terrain',
    titre: 'Investiguer',
    etat: points && logs ? 'fait' : points || logs ? 'en-cours' : 'a-faire',
    detail: terrain.length
      ? `${terrain.join(' · ')}${!points ? ' — sans coordonnées des points' : !logs ? ' — sans logs de forage' : ''}`
      : 'Ni points ni logs : déposez-les dans le dossier.',
    actions: [
      ...(!points ? [{ libelle: "Points d'investigation", route: '/points' }] : []),
      ...(!logs ? [{ libelle: 'Logs de forage', route: '/logs-forage' }] : []),
    ],
  })

  const matrices = [...parMatrice].filter(([m]) => m !== 'rejet').map(([m, n]) => `${LIBELLES_MATRICE[m].toLowerCase()} (${n})`)
  etapes.push({
    id: 'labo',
    titre: 'Interpréter',
    etat: matrices.length ? 'fait' : 'a-faire',
    detail: matrices.length
      ? `${pluriel(campagnesLabo.length, 'campagne')} d’analyses : ${matrices.join(', ')}`
      : 'Aucun rapport de laboratoire.',
    actions: [
      ...(matrices.length ? [{ libelle: 'Analyser et exporter', route: '/dossier?vue=analyser' }] : []),
      ...(eaux >= 2 ? [{ libelle: 'Suivi temporel', route: '/dossier?vue=analyser&sortie=suivi-temporel' }] : []),
    ],
  })

  const pret3d = logs > 0 && matrices.length > 0
  etapes.push({
    id: 'synthese',
    titre: 'Synthétiser',
    etat: pret3d ? 'en-cours' : 'a-faire',
    detail: pret3d
      ? `Logs et résultats réunis : le modèle 3D les lit directement${eaux >= 2 ? ', avec l’évolution du panache' : ''}.`
      : `Le modèle 3D attend ${[!logs ? 'des logs' : '', !matrices.length ? 'des résultats' : ''].filter(Boolean).join(' et ')}.`,
    actions: [{ libelle: 'Modèle 3D', route: '/modele-3d' }],
  })

  etapes.push({
    id: 'conformite',
    titre: 'Vérifier',
    etat: rejets || livrables ? 'en-cours' : 'facultatif',
    detail:
      rejets || livrables
        ? [rejets ? pluriel(rejets, 'rapport') + ' de rejets' : '', livrables ? pluriel(livrables, 'livrable') : ''].filter(Boolean).join(' · ')
        : 'Rejets d’une unité de traitement, livrable à contrôler avant diffusion.',
    actions: [
      ...(rejets ? [{ libelle: 'Conformité des rejets', route: '/dossier?vue=analyser&sortie=conformite-rejets' }] : []),
      { libelle: 'Vérification de livrables', route: '/verification-livrables' },
    ],
  })

  return { etapes, aVerifier: jeux.filter((j) => j.aVerifier.length).length, aDater: r.aDater.length }
}
