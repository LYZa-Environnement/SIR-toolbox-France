import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ouvrirMenuDossier } from '../components/dossier/bandeau'
import '../components/dossier/dossier.css'
import { creerDemonstration, demonstrationDisponible } from '../lib/dossier/demonstration'
import { ranger } from '../lib/dossier/donnees'
import { ilYa, quand } from '../lib/dossier/format'
import { listerRecents, ouvrirRecent, passerEnVolee, quitterVolee, type Recent } from '../lib/dossier/session'
import { useDossierReel, useInventaire, usePointsDossier } from '../lib/dossier/useSynchroDossier'
import Parcours from '../components/dossier/Parcours'

interface Outil {
  titre: string
  accroche: string
  description: string
  points: string[]
  /** In-app route, or a standalone page under the site base. */
  route?: string
  page?: string
}

/** Tools grouped by stage of a site study; each group has its own colour (`.categorie--<id>`). */
interface Categorie {
  id: 'contexte' | 'terrain' | 'labo' | 'synthese' | 'conformite'
  titre: string
  /** Stage of the study, shown as a short label. */
  etape: string
  description: string
  outils: Outil[]
}

const CATEGORIES: Categorie[] = [
  {
    id: 'contexte',
    titre: 'Contexte du site et préparation des investigations',
    etape: 'Préparer',
    description: 'Lire les données publiques autour du site, repérer les réseaux, puis dessiner le maillage des investigations.',
    outils: [
      {
        titre: 'Assistant Site Setting',
        accroche: "L'environnement d'une adresse",
        description:
          'Saisissez une adresse ou des parcelles : eau, air, sol, nature et risques sont lus en direct dans les bases publiques et restitués sur carte.',
        points: ['Géorisques, Hub’Eau, IGN, INPN', 'Distances et sources pour chaque donnée'],
        route: '/site-setting',
      },
      {
        titre: 'Données environnementales publiques',
        accroche: 'Carte interactive',
        description:
          'Explorez sur une carte les ouvrages, captages, sites et sols pollués, zones naturelles et photographies aériennes historiques.',
        points: ['BRGM, BNPE, AtlaSanté', 'Remonter le temps (IGN)'],
        route: '/donnees-environnementales',
      },
      {
        titre: 'Réseaux et concessionnaires',
        accroche: 'Avant les sondages',
        description:
          'Électricité, gaz, eau, assainissement, éclairage public, fibre, chaleur : les tracés ouverts autour d’un point, la distance de chaque réseau et les exploitants à consulter.',
        points: ['Agence ORE, IGN, Géoportail de l’Urbanisme, collectivités', 'Ne remplace pas la DT-DICT'],
        route: '/reseaux',
      },
      {
        titre: 'Création maillage',
        accroche: "Plan d'échantillonnage",
        description:
          "Dessinez un maillage d'investigation sur parcelles : grille orientée, zones multiples, types de points, saisie de terrain et restitution.",
        points: ['Fond cadastral et photo aérienne', 'Export des points'],
        route: '/creation-maillage',
      },
    ],
  },
  {
    id: 'terrain',
    titre: 'Données de terrain',
    etape: 'Investiguer',
    description: 'Mettre en forme les observations des sondages et des piézomètres.',
    outils: [
      {
        titre: "Points d'investigation",
        accroche: 'Coordonnées des ouvrages',
        description:
          'Déposez les fichiers de localisation tels qu’ils arrivent (EQuIS, Field Maps, tableau du géomètre, GPS, SIG) : points convertis en Lambert 93 et WGS 84, réunis sur une carte, exportés.',
        points: ['Doublons entre fichiers repérés', 'GeoJSON, KML, GPX, Excel, EDD EQuIS'],
        route: '/points',
      },
      {
        titre: 'Logs de forage',
        accroche: 'Sondages et piézomètres',
        description:
          "Générez les logs de sondages et de piézomètres au format ERM depuis le classeur de saisie : lithologie, équipement, PID, niveau d'eau, échantillons et résultats d'analyses.",
        points: ['Un log par page, valeurs guides ERM', 'Contrôles de cohérence, impression PDF et SVG'],
        route: '/logs-forage',
      },
    ],
  },
  {
    id: 'labo',
    titre: "Résultats d'analyses et interprétation",
    etape: 'Interpréter',
    description: 'Mettre en forme les résultats du laboratoire, suivre leur évolution d’une campagne à l’autre et interpréter les familles de composés qui le demandent.',
    outils: [
      {
        titre: 'Résultats labo',
        accroche: 'Mise en forme des résultats',
        description:
          'Chargez un rapport de laboratoire (eau, sol, gaz du sol / air ambiant) et les fiches de prélèvement : tableau mis en forme, comparaison aux valeurs de référence, conditions de la nappe et qualité des prélèvements, export Excel.',
        points: ['Conversion µg/support → µg/m³, qualité des gaz du sol captés', 'Eaux : conditions physico-chimiques, purges, atténuation naturelle', 'Export standard ou expert'],
        route: '/resultats-labo',
      },
      {
        titre: 'Suivi temporel',
        accroche: 'Bilan quadriennal',
        description:
          'Chargez les rapports de laboratoire de toutes les campagnes : chaque ouvrage et chaque composé suivi dans le temps — tendances, ruptures, dépassements, déchloration, piézométrie — avec les faits marquants en direct et des pistes pour la surveillance.',
        points: ['Mann-Kendall, pente de Sen, Pettitt (méthodes HYPE / BRGM)', 'Classeur Excel complet et graphiques pour le rapport'],
        route: '/suivi-temporel',
      },
      {
        titre: 'Interprétation PFAS',
        accroche: 'Ordres de grandeur et sources',
        description:
          'Chargez des résultats PFAS (eaux souterraines ou sols) : la somme des 20, le TFA et le 6:2 FTS situés sur des valeurs publiées, le profil de chaque échantillon et des pistes de sources, chaque lecture sourcée.',
        points: ['Directive 2020/2184, ANSES, RIVM, littérature', 'Profil par longueur de chaîne, bilan du fluor'],
        route: '/interpretation-pfas',
      },
      {
        titre: 'Chromatogrammes hydrocarbures',
        accroche: 'Nature, altération, âge',
        description:
          'Déposez le rapport du laboratoire ou une capture du chromatogramme C10–C40 : le tracé est numérisé et lu — produit probable, origine pétrolière ou végétale, stade de biodégradation, âge approché du déversement, comparaison entre échantillons.',
        points: ['Démarche du rapport BRGM RP-64174-FR', 'HAP et BTEX du laboratoire, étalons C10/C40, n-C17/pristane'],
        route: '/chromatogrammes',
      },
    ],
  },
  {
    id: 'synthese',
    titre: 'Synthèse et modèle conceptuel',
    etape: 'Synthétiser',
    description: 'Réunir les logs, la géologie, les eaux souterraines et les résultats du dossier dans une même vue, pour lire le site comme un tout.',
    outils: [
      {
        titre: 'Modèle 3D du site',
        accroche: 'Vue d’ensemble en 3D',
        description:
          'Formations géologiques continues dans les parcelles du site, nappe krigée et isopièzes à chaque date, panache, son évolution et sa délimitation (où implanter les prochains ouvrages), terres par filière, gaz du sol, schéma conceptuel : on choisit ce qu’on affiche, on coupe, on compare deux dates.',
        points: ['Reprend Logs de forage, Suivi temporel, Résultats labo et le site du dossier', 'Krigeage et incertitude, relief IGN, BD TOPO, carte géologique BRGM'],
        route: '/modele-3d',
      },
      {
        titre: 'Cartographie des résultats',
        accroche: 'Carte 2D par point',
        description:
          'Une carte à plat, à l’échelle : sur chaque point, la courbe d’un paramètre dans le temps avec sa valeur de comparaison, ou un camembert de plusieurs paramètres. On choisit les campagnes, le fond, la limite de la parcelle et les couches publiques.',
        points: ['Fonds IGN, cadastre, géologie et BSS du BRGM, isopièzes', 'Nord, échelle et légende ; export PNG, SVG et PDF'],
        route: '/cartographie',
      },
    ],
  },
  {
    id: 'conformite',
    titre: 'Contrôle de conformité',
    etape: 'Vérifier',
    description: 'Vérifier les rejets des unités de traitement et la conformité des livrables avant diffusion.',
    outils: [
      {
        titre: 'Conformité des rejets',
        accroche: 'Arrêté du 2 février 1998',
        description:
          "Vérifiez les rejets d'une unité de traitement d'air ou d'eau (extraction des gaz du sol, pompage-traitement) au regard des valeurs limites de l'arrêté du 2 février 1998.",
        points: ['Article 27 (air), articles 31, 32 et 34 (eau)', 'Seuils de flux, sommes de COV, rapport Excel'],
        route: '/conformite-rejets',
      },
      {
        titre: 'Vérification de livrables SSP',
        accroche: 'ATTES, IOTA, NF X31-620, LNE',
        description:
          'Déposez un livrable — attestation ATTES, déclaration IOTA, rapport d’étude ou de travaux, offre : chaque exigence des textes, de la norme NF X31-620 et du référentiel LNE SSP est recherchée dans le document, avec sa source.',
        points: ['Arrêté du 9 février 2022, R. 214-32, NF X31-620-1 à 5', 'Où trouver l’information, comment corriger'],
        route: '/verification-livrables',
      },
    ],
  },
]

const COULEURS: Record<Categorie['id'], string> = {
  contexte: '#00756a',
  terrain: '#2f5f9e',
  labo: '#8a5a12',
  synthese: '#3a5a78',
  conformite: '#6b4c9a',
}

const sansAccents = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()

/** Open dossier: its name and campaigns, and the way in. */
function DossierOuvert() {
  const etat = useDossierReel()
  const inventaire = useInventaire()
  const points = usePointsDossier()
  if (etat.etat !== 'ouvert') return null
  const { fiche } = etat.dossier
  const jeux = inventaire.etat === 'pret' ? inventaire.jeux : []
  const r = ranger(jeux)
  return (
    <div className="dos-bloc" style={{ marginBottom: '1.25rem', borderColor: 'var(--color-accent)' }}>
      <span className="dos-note">Dossier ouvert dans cet onglet</span>
      <span className="accueil-recent__nom" style={{ fontSize: '1.15rem' }}>
        {[fiche.affaire, fiche.nom].filter(Boolean).join(' ')}
      </span>
      <span className="dos-note">
        {inventaire.etat === 'pret'
          ? `${jeux.length} fichier${jeux.length > 1 ? 's' : ''} · ${r.campagnes.length} campagne${r.campagnes.length > 1 ? 's' : ''} · modifié ${ilYa(fiche.modifie.le)}`
          : 'Lecture…'}
      </span>
      {inventaire.etat === 'pret' && <Parcours jeux={jeux} site={fiche.site} points={points.etat === 'pret' ? points.points.length : 0} />}
      <div className="accueil-actions" style={{ margin: '0.6rem 0 0' }}>
        <Link className="btn btn--petit" to="/dossier" onClick={quitterVolee}>
          Ouvrir le dossier
        </Link>
      </div>
    </div>
  )
}

/** One click to a fictitious dossier, kept in the browser: to discover the tool or to train. */
function Demonstration() {
  const navigate = useNavigate()
  const [etat, setEtat] = useState<string | null>(null)
  const [erreur, setErreur] = useState<string | null>(null)
  if (!demonstrationDisponible()) return null
  async function ouvrir() {
    setErreur(null)
    try {
      await creerDemonstration(setEtat)
      navigate('/dossier')
    } catch (e) {
      setErreur(`Démonstration impossible : ${(e as Error).message}`)
      setEtat(null)
    }
  }
  return (
    <div className="dos-bloc dos-bloc--gris" style={{ marginBottom: '1.25rem' }}>
      <span className="dos-bloc__titre">Découvrir avec un dossier de démonstration</span>
      <span className="dos-note">
        Un site fictif : logs, sols, six campagnes d’eaux souterraines, gaz du sol, points. Gardé dans le navigateur (rien sur le disque, rien de partagé) ;
        le rouvrir le remet à neuf.
      </span>
      <div className="accueil-actions" style={{ margin: '0.5rem 0 0' }}>
        <button type="button" className="btn btn--petit btn--ghost" disabled={!!etat} onClick={() => void ouvrir()}>
          {etat ?? 'Ouvrir la démonstration'}
        </button>
      </div>
      {erreur && <p className="alerte">{erreur}</p>}
    </div>
  )
}

export default function Accueil() {
  const etat = useDossierReel()
  const navigate = useNavigate()
  const [recents, setRecents] = useState<Recent[]>([])
  const [erreur, setErreur] = useState<string | null>(null)
  const [recherche, setRecherche] = useState('')
  useEffect(() => {
    if (etat.etat === 'indisponible' || etat.etat === 'demarrage') return
    listerRecents()
      .then(setRecents)
      .catch(() => setRecents([]))
  }, [etat.etat])

  async function ouvrir(r: Recent) {
    setErreur(null)
    try {
      if (etat.etat !== 'ouvert' || etat.dossier.fiche.id !== r.id) await ouvrirRecent(r.id)
      quitterVolee()
      navigate('/dossier')
    } catch (e) {
      setErreur((e as Error).message)
    }
  }

  const q = sansAccents(recherche.trim())
  const categories = CATEGORIES.map((c) => ({
    ...c,
    outils: c.outils.filter((o) => !q || sansAccents(`${o.titre} ${o.accroche} ${o.description} ${o.points.join(' ')}`).includes(q)),
  })).filter((c) => c.outils.length)
  const ouvertId = etat.etat === 'ouvert' ? etat.dossier.fiche.id : null
  const autres = recents.filter((r) => r.id !== ouvertId).slice(0, 5)

  return (
    <section className="section">
      <div className="container">
        <p className="eyebrow">ERM — boîte à outils</p>
        <h1 style={{ maxWidth: '22ch' }}>
          Par où <em>commencez-vous</em> ?
        </h1>
        <p className="lede">Travaillez dans un dossier pour garder et croiser les données d’un site, ou utilisez un outil ponctuellement, sans rien enregistrer.</p>

        <div className="accueil-entrees">
          <section className="accueil-entree accueil-entree--dossier" aria-labelledby="titre-entree-dossier">
            <div className="accueil-entree__tete">
              <span className="accueil-entree__icone" aria-hidden="true">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
                </svg>
              </span>
              <h2 id="titre-entree-dossier" className="accueil-entree__titre">
                Travailler dans un dossier
              </h2>
            </div>
            <p className="accueil-entree__texte">
              Toutes les données d’un site au même endroit : déposées une fois, rangées par campagne (un mois, toutes matrices confondues), reprises par les analyses,
              les exports et le modèle 3D. Enregistré sur le disque — dans OneDrive pour le partager avec les collègues.
            </p>
            {etat.etat === 'indisponible' ? (
              <p className="alerte">Les dossiers s’enregistrent sur le disque : ouvrez SIR Toolbox dans Edge ou Chrome.</p>
            ) : (
              <>
                <DossierOuvert />
                <div className="accueil-actions">
                  <button type="button" className="btn" onClick={ouvrirMenuDossier}>
                    {etat.etat === 'ouvert' ? 'Changer de dossier' : etat.etat === 'a-autoriser' ? `Reprendre « ${etat.nom} »` : 'Nouveau ou ouvrir un dossier'}
                  </button>
                </div>
                {erreur && <p className="alerte">{erreur}</p>}
                <Demonstration />
                {autres.length > 0 && (
                  <>
                    <h3 className="accueil-sous-titre">Dossiers récents sur ce poste</h3>
                    <ul className="accueil-recents">
                      {autres.map((r) => (
                        <li key={r.id}>
                          <button type="button" className="accueil-recent" onClick={() => void ouvrir(r)}>
                            <span className="accueil-recent__nom">{[r.affaire, r.nom].filter(Boolean).join(' ')}</span>
                            <span className="dos-note">ouvert {quand(r.ouvert)}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </>
            )}
          </section>

          <section className="accueil-entree accueil-entree--volee" aria-labelledby="titre-entree-volee">
            <div className="accueil-entree__tete">
              <span className="accueil-entree__icone" aria-hidden="true">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M13 2 4 14h7l-1 8 9-12h-7z" />
                </svg>
              </span>
              <h2 id="titre-entree-volee" className="accueil-entree__titre">
                Outil à la volée
              </h2>
            </div>
            <p className="accueil-entree__texte">Un fichier, un résultat : rien n’est enregistré. Un résultat utile peut ensuite être ajouté à un dossier.</p>
            <label htmlFor="recherche-outil" className="accueil-sous-titre" style={{ display: 'block' }}>
              Rechercher un outil
            </label>
            <input id="recherche-outil" type="search" className="accueil-recherche" placeholder="PFAS, chromatogramme, rejets…" value={recherche} onChange={(e) => setRecherche(e.target.value)} />
            <div className="accueil-outils">
              {categories.map((c) => (
                <div key={c.id}>
                  <p className="accueil-outils__categorie" style={{ color: COULEURS[c.id] }}>
                    {c.etape}
                  </p>
                  <ul className="accueil-outils__liste">
                    {c.outils.map((o) => {
                      const contenu = (
                        <>
                          <span className="accueil-outil__nom">{o.titre}</span>
                          <span className="accueil-outil__texte">{o.accroche}</span>
                        </>
                      )
                      return (
                        <li key={o.titre}>
                          {o.route ? (
                            <Link className="accueil-outil" to={o.route} onClick={passerEnVolee} title={o.description}>
                              {contenu}
                            </Link>
                          ) : (
                            <a className="accueil-outil" href={`${import.meta.env.BASE_URL}${o.page}`} onClick={passerEnVolee} title={o.description}>
                              {contenu}
                            </a>
                          )}
                        </li>
                      )
                    })}
                  </ul>
                </div>
              ))}
              {!categories.length && <p className="dos-note">Aucun outil ne correspond à « {recherche} ».</p>}
            </div>
          </section>
        </div>
      </div>
    </section>
  )
}
