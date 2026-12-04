import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import AddressSearch from '../components/AddressSearch'
import FicheOuvrage from '../components/dossier/FicheOuvrage'
import JeuDonnees, { PastilleMatrice } from '../components/dossier/JeuDonnees'
import Journal from '../components/dossier/Journal'
import Reglages from '../components/dossier/Reglages'
import { ouvrirMenuDossier } from '../components/dossier/bandeau'
import '../components/dossier/dossier.css'
import ZoneDepot from '../components/ZoneDepot'
import { formatSurface } from '../lib/cadastre'
import {
  campagneDe,
  campagnesProposees,
  LIBELLES_MATRICE,
  MATRICES,
  periode,
  ranger,
  SITE,
  type Campagne,
  type JeuDonnees as Jeu,
  type Matrice,
} from '../lib/dossier/donnees'
import ChoixPoint from '../components/dossier/ChoixPoint'
import { Contexte, useContexteDossier } from '../components/dossier/contexte'
import { libelleProfondeur, profondeurDe, referentiel } from '../lib/dossier/association'
import { cleOuvrage, controler, type Controle } from '../lib/dossier/controles'
import { ilYa, quand, type Recette, type ReglagesDossier } from '../lib/dossier/format'
import { ouvragesDuDossier, pointDuJeu, pointsDesJeux } from '../lib/dossier/ouvrage'
import type { PointDossier } from '../lib/dossier/points'
import { ajouterAuDossier, fichierDuJeu, fichierExport, modifierJeu, rafraichirInventaire, type FichierExport } from '../lib/dossier/inventaire'
import { enregistrerSite, lireFichiersVolee, modifierFiche, quitterVolee, signature } from '../lib/dossier/session'
import { LIBELLES_GROUPE, preparer, SORTIES, type GroupeSortie, type IdSortie, type Sortie } from '../lib/dossier/sorties'
import { recevoir, transmettre } from '../lib/dossier/transmission'
import { useDossierReel, useInventaire, usePointsDossier, useVolee } from '../lib/dossier/useSynchroDossier'

type Vue = 'ensemble' | 'ouvrages' | 'analyser' | 'journal' | 'reglages'
const VUES: { id: Vue; titre: string }[] = [
  { id: 'ensemble', titre: "Vue d'ensemble" },
  { id: 'ouvrages', titre: 'Ouvrages' },
  { id: 'analyser', titre: 'Analyser et exporter' },
  { id: 'journal', titre: 'Journal' },
  { id: 'reglages', titre: 'Réglages' },
]
const AUCUN_REGLAGE: ReglagesDossier = {}

const pluriel = (n: number, mot: string) => `${n} ${mot}${n > 1 ? 's' : ''}`
const AUCUN_JEU: Jeu[] = []
const AUCUN_EXPORT: FichierExport[] = []
const AUCUN_POINT: PointDossier[] = []

// ---- Selection (Analyser et exporter) -----------------------------------------------------------

export interface Selection {
  campagnes: string[] | null
  matrices: Matrice[]
  site: boolean
  exclus: string[]
}

const SELECTION_DEFAUT: Selection = { campagnes: null, matrices: MATRICES, site: true, exclus: [] }

function dansSelection(j: Jeu, place: Map<string, string | null>, s: Selection, toutes: string[]): boolean {
  const c = place.get(j.id) ?? null
  const campagnes = s.campagnes ?? [...toutes, '']
  if (c === SITE ? !s.site : !campagnes.includes(c ?? '')) return false
  if (j.matrice && c !== SITE && !s.matrices.includes(j.matrice)) return false
  return true
}

// ---- Page ------------------------------------------------------------------------------------

export default function Dossier() {
  const etat = useDossierReel()
  const volee = useVolee()
  const inventaire = useInventaire()
  const points = usePointsDossier()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const vue: Vue = VUES.find((v) => v.id === params.get('vue'))?.id ?? 'ensemble'
  const ouvrage = params.get('ouvrage')
  const allerA = (v: Vue) => setParams(v === 'ensemble' ? {} : { vue: v })
  const voirOuvrage = (nom: string | null) => setParams(nom ? { vue: 'ouvrages', ouvrage: nom } : { vue: 'ouvrages' })

  // Working in the dossier: tools are no longer on the fly.
  useEffect(() => {
    if (volee && etat.etat === 'ouvert') quitterVolee()
  }, [volee, etat.etat])

  const jeux = inventaire.etat === 'pret' ? inventaire.jeux : AUCUN_JEU
  const exportsDossier = inventaire.etat === 'pret' ? inventaire.exports : AUCUN_EXPORT
  const rangement = useMemo(() => ranger(jeux), [jeux])
  const place = useMemo(() => campagneDe(jeux), [jeux])
  // Computed once per change of the data, not on every display: a dossier holds thousands of samples.
  const pointsDossier = useMemo(() => (points.etat === 'pret' ? points.points : AUCUN_POINT), [points])
  const ref = useMemo(() => referentiel(pointsDossier, jeux), [pointsDossier, jeux])
  const controles = useMemo(() => controler(jeux, ref, place), [jeux, ref, place])
  const ouvrages = useMemo(() => ouvragesDuDossier(jeux, ref), [jeux, ref])
  const contexte = useMemo(() => ({ ref, jeux }), [ref, jeux])
  const [selection, setSelection] = useState<Selection>(SELECTION_DEFAUT)

  // Files of tools used on the fly, handed over by "Ajouter au dossier".
  const [depot, setDepot] = useState<{ ids: string[]; enCours: number; total: number } | null>(null)
  const [erreurDepot, setErreurDepot] = useState<string | null>(null)
  async function deposer(fichiers: File[]) {
    if (!fichiers.length) return
    setErreurDepot(null)
    setDepot({ ids: [], enCours: 0, total: fichiers.length })
    try {
      const ajoutes = await ajouterAuDossier(
        fichiers.map((fichier) => ({ fichier })),
        (fait) => setDepot((d) => (d ? { ...d, enCours: fait } : d)),
      )
      setDepot({ ids: ajoutes.map((j) => j.id), enCours: fichiers.length, total: fichiers.length })
    } catch (e) {
      setErreurDepot(`Dépôt interrompu : ${(e as Error).message}`)
      setDepot(null)
    }
  }
  useEffect(() => {
    if (etat.etat !== 'ouvert') return
    let actif = true
    void recevoir<null>('dossier').then((t) => {
      if (actif && t?.fichiers.length) void deposer(t.fichiers)
    })
    return () => {
      actif = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [etat.etat])

  if (etat.etat === 'demarrage') return null
  if (etat.etat !== 'ouvert')
    return (
      <section className="section">
        <div className="container">
          <p className="eyebrow">Dossier d'étude</p>
          <h1 style={{ maxWidth: '22ch' }}>Aucun dossier ouvert</h1>
          {etat.etat === 'indisponible' ? (
            <p className="lede">Les dossiers d'étude s'enregistrent sur le disque (OneDrive) : ouvrez SIR Toolbox dans Edge ou Chrome.</p>
          ) : (
            <>
              <p className="lede">Ouvrez un dossier existant ou créez-en un : toutes les données du site y seront rangées par campagne.</p>
              <button type="button" className="btn" onClick={ouvrirMenuDossier}>
                {etat.etat === 'a-autoriser' ? `Reprendre « ${etat.nom} »` : 'Ouvrir ou créer un dossier'}
              </button>
            </>
          )}
          {lireFichiersVolee().length > 0 && (
            <p className="dos-note">
              {pluriel(lireFichiersVolee().length, 'fichier')} utilisé{lireFichiersVolee().length > 1 ? 's' : ''} à la volée seront ajoutés au dossier une fois ouvert.
            </p>
          )}
        </div>
      </section>
    )

  const { fiche } = etat.dossier
  const aVerifier = jeux.filter((j) => j.aVerifier.length).length
  const site = fiche.site
  const reglages = fiche.reglages ?? AUCUN_REGLAGE

  return (
    <>
      <div className="dos-bande">
        <div className="container">
          <div className="dos-bande__haut">
            <div>
              <p className="dos-bande__eyebrow">Dossier{fiche.affaire ? ` · ${fiche.affaire}` : ''}</p>
              <h1 className="dos-bande__nom">{fiche.nom}</h1>
              <p className="dos-bande__site">
                {site ? (
                  <>
                    {site.label}
                    {site.surfaceM2 ? ` · ${pluriel(site.parcelles?.length ?? 0, 'parcelle')} · ${formatSurface(site.surfaceM2)}` : ''}
                  </>
                ) : (
                  <>Site pas encore défini</>
                )}
              </p>
            </div>
            <div className="dos-bande__etat">
              <span>
                <span className="dos-point" aria-hidden="true" />
                {inventaire.etat === 'chargement' ? 'Lecture du dossier…' : `Modifié ${ilYa(fiche.modifie.le)}${fiche.modifie.par && fiche.modifie.par !== signature() ? ` par ${fiche.modifie.par}` : ''}`}
              </span>
              <span>Dossier « {etat.dossier.repertoire.name} »</span>
            </div>
          </div>
          <nav className="dos-onglets" aria-label="Dossier">
            {VUES.map((v) => (
              <button key={v.id} type="button" className="dos-onglet" aria-current={vue === v.id ? 'page' : undefined} onClick={() => allerA(v.id)}>
                {v.titre}
                {v.id === 'journal' && inventaire.etat === 'pret' && inventaire.corbeille.length ? ` (${inventaire.corbeille.length} à la corbeille)` : ''}
              </button>
            ))}
            <Link className="dos-onglet" to="/modele-3d">
              Modèle 3D
            </Link>
          </nav>
        </div>
      </div>

      <Contexte.Provider value={contexte}>
      <section className="section dos-page">
        <div className="container">
          {inventaire.etat === 'pret' && inventaire.erreurs.length > 0 && (
            <p className="alerte">
              Fichiers du dossier illisibles : {inventaire.erreurs.join(' ; ')}
            </p>
          )}
          {vue === 'ensemble' ? (
            <VueEnsemble
              jeux={jeux}
              rangement={rangement}
              place={place}
              aVerifier={aVerifier}
              depot={depot}
              erreurDepot={erreurDepot}
              deposer={(f) => void deposer(f)}
              fermerDepot={() => setDepot(null)}
              exportsDossier={exportsDossier}
              nbPoints={points.etat === 'pret' ? points.points.length : null}
              siteDefini={!!site}
              controles={controles}
              reglages={reglages}
              voirOuvrage={voirOuvrage}
              analyser={(campagne) => {
                setSelection({ ...SELECTION_DEFAUT, campagnes: [campagne], site: true })
                allerA('analyser')
              }}
            />
          ) : vue === 'ouvrages' ? (
            ouvrage ? (
              <FicheOuvrage nom={ouvrage} jeux={jeux} place={place} points={pointsDossier} reglages={reglages} refPoints={ref} fermer={() => voirOuvrage(null)} />
            ) : (
              <>
                <ListeOuvrages ouvrages={ouvrages} jeux={jeux} points={pointsDossier} controles={controles} voir={voirOuvrage} />
                {jeux.length > 0 && <ListeControles controles={controles} voirOuvrage={voirOuvrage} titre="Échantillons et ouvrages" />}
              </>
            )
          ) : vue === 'journal' ? (
            <Journal journal={inventaire.etat === 'pret' ? inventaire.journal : []} corbeille={inventaire.etat === 'pret' ? inventaire.corbeille : []} />
          ) : vue === 'reglages' ? (
            <Reglages reglages={reglages} ouvrages={ouvrages} />
          ) : (
            <Analyser
              jeux={jeux}
              rangement={rangement}
              place={place}
              selection={selection}
              setSelection={setSelection}
              navigate={navigate}
              exportsDossier={exportsDossier}
              recettes={reglages.recettes ?? []}
            />
          )}
        </div>
      </section>
      </Contexte.Provider>
    </>
  )
}

// ---- Overview ---------------------------------------------------------------------------------

function Frise({ campagnes, choisie, choisir }: { campagnes: Campagne[]; choisie: string | null; choisir: (id: string) => void }) {
  if (campagnes.length < 2) return null
  const mois = (id: string) => Number(id.slice(0, 4)) * 12 + Number(id.slice(5, 7)) - 1
  const ids = campagnes.map((c) => c.id)
  const min = Math.min(...ids.map(mois))
  const max = Math.max(...ids.map(mois))
  const etendue = Math.max(1, max - min)
  return (
    <div className="dos-frise" role="group" aria-label="Frise des campagnes">
      <div className="dos-frise__axe" aria-hidden="true" />
      {[...campagnes].reverse().map((c) => (
        <button
          key={c.id}
          type="button"
          className="dos-frise__repere"
          style={{ left: `${((mois(c.id) - min) / etendue) * 100}%` }}
          aria-pressed={choisie === c.id}
          onClick={() => choisir(c.id)}
          title={`${c.libelle} : ${periode(c.debut, c.fin)}`}
        >
          <span className="dos-frise__rond" />
          <span className="dos-frise__libelle">{c.libelle.replace(/^(\p{L}{4})\p{L}+/u, '$1.')}</span>
          <span className="dos-frise__matrices">
            {MATRICES.filter((m) => c.matrices[m]).map((m) => (
              <span key={m} className={`dos-carre dos-carre--${m}`} title={LIBELLES_MATRICE[m]} />
            ))}
          </span>
        </button>
      ))}
    </div>
  )
}

function VueEnsemble({
  jeux,
  rangement,
  place,
  aVerifier,
  depot,
  erreurDepot,
  deposer,
  fermerDepot,
  exportsDossier,
  nbPoints,
  siteDefini,
  controles,
  reglages,
  voirOuvrage,
  analyser,
}: {
  jeux: Jeu[]
  rangement: ReturnType<typeof ranger>
  place: Map<string, string | null>
  aVerifier: number
  depot: { ids: string[]; enCours: number; total: number } | null
  erreurDepot: string | null
  deposer: (f: File[]) => void
  fermerDepot: () => void
  exportsDossier: FichierExport[]
  nbPoints: number | null
  siteDefini: boolean
  controles: Controle[]
  reglages: ReglagesDossier
  voirOuvrage: (nom: string) => void
  analyser: (campagne: string) => void
}) {
  const [choisie, setChoisie] = useState<string | null>(null)
  const [voirAVerifier, setVoirAVerifier] = useState(false)
  const campagne = rangement.campagnes.find((c) => c.id === choisie) ?? rangement.campagnes[0] ?? null
  const listeCampagnes = (j: Jeu) => campagnesProposees(rangement, j.date)
  const ligne = (j: Jeu) => <JeuDonnees key={j.id} jeu={j} campagnes={listeCampagnes(j)} campagneCalculee={place.get(j.id) ?? null} />
  const deposes = depot ? jeux.filter((j) => depot.ids.includes(j.id)) : []
  const parType = (t: Jeu['type']) => rangement.site.filter((j) => j.type === t)
  const enCours = !!depot && depot.enCours < depot.total && !depot.ids.length

  const controlesDepot = depot ? controles.filter((c) => c.jeux.some((id) => depot.ids.includes(id))) : []
  return (
    <div className="dos-ensemble">
      {!siteDefini && <DefinirSite />}
      <div data-depot-dossier="">
        <ZoneDepot
          titre="Déposez tout ici"
          aide="Rapports du laboratoire, fiches de prélèvement, logs, points, chromatogrammes, rejets, documents à vérifier : chaque fichier est reconnu, daté et rangé dans sa campagne. Il est copié dans le dossier (sources/)."
          chargement={enCours}
          libelleChargement={depot ? `Lecture et rangement : ${depot.enCours} / ${depot.total}…` : undefined}
          accept=""
          multiple
          onFichiers={deposer}
        />
      </div>
      {erreurDepot && <p className="alerte">{erreurDepot}</p>}

      {depot && depot.ids.length > 0 && (
        <section className="dos-carte dos-carte--depot" aria-labelledby="titre-depot">
          <div className="dos-carte__entete">
            <h2 id="titre-depot" className="dos-h2">
              {deposes.length} fichier{deposes.length > 1 ? 's' : ''} déposé{deposes.length > 1 ? 's' : ''} et rangé{deposes.length > 1 ? 's' : ''}
            </h2>
            <button type="button" className="btn btn--petit" onClick={fermerDepot}>
              Terminé
            </button>
          </div>
          <p className="dos-note">Vérifiez ceux marqués « À vérifier » ; tout reste modifiable plus tard.</p>
          <ul className="dos-jeux">{deposes.map(ligne)}</ul>
          <ListeControles controles={controlesDepot} voirOuvrage={voirOuvrage} titre="Contrôles de ce dépôt" />
        </section>
      )}

      {aVerifier > 0 && !depot?.ids.length && (
        <div className="dos-bandeau-verif">
          <span>
            <strong>{pluriel(aVerifier, 'fichier')} à vérifier</strong> : date, campagne ou matrice incertaine.
          </span>
          <button type="button" className="btn btn--petit btn--ghost" aria-expanded={voirAVerifier} onClick={() => setVoirAVerifier((v) => !v)}>
            {voirAVerifier ? 'Masquer' : 'Voir'}
          </button>
        </div>
      )}
      {voirAVerifier && aVerifier > 0 && <ul className="dos-jeux">{jeux.filter((j) => j.aVerifier.length).map(ligne)}</ul>}
      {!depot?.ids.length && jeux.length > 0 && <ListeControles controles={controles} voirOuvrage={voirOuvrage} titre="Contrôles des données du dossier" replie />}

      <div className="dos-colonnes">
        <section className="dos-principal" aria-labelledby="titre-campagnes">
          <div className="dos-titre-ligne">
            <h2 id="titre-campagnes" className="dos-h2">
              Campagnes
            </h2>
            <span className="dos-note">Une campagne = un mois, toutes matrices confondues</span>
          </div>
          {!rangement.campagnes.length ? (
            <p className="dos-vide">Aucune campagne pour l'instant : déposez un rapport du laboratoire ou des fiches de prélèvement.</p>
          ) : (
            <>
              <Frise campagnes={rangement.campagnes} choisie={campagne?.id ?? null} choisir={setChoisie} />
              <div className="dos-table-boite">
                <table className="dos-table">
                  <thead>
                    <tr>
                      <th scope="col">Campagne</th>
                      {MATRICES.map((m) => (
                        <th key={m} scope="col">
                          <span className={`dos-carre dos-carre--${m}`} aria-hidden="true" /> {LIBELLES_MATRICE[m]}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {rangement.campagnes.map((c) => (
                      <tr key={c.id} className={c.id === campagne?.id ? 'dos-table__choisie' : undefined}>
                        <th scope="row">
                          <button type="button" className="dos-table__campagne" aria-pressed={c.id === campagne?.id} onClick={() => setChoisie(c.id)}>
                            <span className="dos-table__titre">{c.libelle}</span>
                            <span className="dos-note">{c.regime ? (c.regime === 'HE' ? 'Hautes eaux' : 'Basses eaux') : ''}{c.regimePropose && c.regime ? ' (proposé)' : ''}</span>
                          </button>
                        </th>
                        {MATRICES.map((m) => {
                          const liste = c.jeux.filter((j) => j.matrice === m)
                          const ouvrages = new Set(liste.flatMap((j) => j.ouvrages)).size
                          return (
                            <td key={m}>
                              {liste.length ? (
                                <span className={`dos-pastille dos-pastille--${m}`}>{ouvrages ? pluriel(ouvrages, m === 'sol' ? 'échantillon' : m === 'eau' ? 'ouvrage' : 'point de prélèvement') : pluriel(liste.length, 'fichier')}</span>
                              ) : (
                                <span className="dos-tiret">—</span>
                              )}
                            </td>
                          )
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {campagne && <DetailCampagne campagne={campagne} ligne={ligne} reglages={reglages} voirOuvrage={voirOuvrage} analyser={() => analyser(campagne.id)} />}
            </>
          )}
          {rangement.aDater.length > 0 && (
            <section className="dos-carte" aria-labelledby="titre-adater">
              <h3 id="titre-adater" className="dos-h3">
                Sans date ni campagne
              </h3>
              <p className="dos-note">Choisissez leur campagne (« Modifier ») : ils rejoindront les analyses de ce mois.</p>
              <ul className="dos-jeux">{rangement.aDater.map(ligne)}</ul>
            </section>
          )}
        </section>

        <aside className="dos-lateral" aria-labelledby="titre-site">
          <h2 id="titre-site" className="dos-h2">
            Données du site
          </h2>
          <p className="dos-note">Saisies une fois, valables pour toutes les campagnes.</p>
          <BlocSite titre="Site" resume={siteDefini ? 'Défini' : 'Pas encore défini'} lien={{ to: '/site-setting', texte: siteDefini ? 'Voir' : 'Le saisir' }} />
          <BlocSite
            titre="Points d'investigation"
            resume={nbPoints === null ? 'Lecture…' : nbPoints ? `${pluriel(nbPoints, 'ouvrage')} et points de prélèvement localisés` : 'Pas encore chargés'}
            detail={parType('points').length ? `${pluriel(parType('points').length, 'fichier')} déposé${parType('points').length > 1 ? 's' : ''} : ouvrez-les dans Points d'investigation pour les réunir.` : undefined}
            lien={{ to: '/points', texte: 'Voir' }}
            jeux={parType('points')}
            ligne={ligne}
          />
          <BlocSite
            titre="Logs de forage"
            resume={parType('logs').length ? parType('logs').map((j) => j.resume).join(' ; ') : 'Aucun classeur de logs'}
            jeux={parType('logs')}
            ligne={ligne}
          />
          {rangement.site.some((j) => j.type === 'historique') && (
            <BlocSite titre="Historique de surveillance" resume={parType('historique').map((j) => j.resume).join(' ; ')} jeux={parType('historique')} ligne={ligne} />
          )}
          {rangement.site.some((j) => j.type === 'livrable' || j.type === 'autre' || j.type === 'labo' || j.type === 'fiches' || j.type === 'chromato') && (
            <BlocSite
              titre="Documents"
              resume={pluriel(rangement.site.filter((j) => !['points', 'logs', 'historique'].includes(j.type)).length, 'document')}
              jeux={rangement.site.filter((j) => !['points', 'logs', 'historique'].includes(j.type))}
              ligne={ligne}
            />
          )}
          <Exports exportsDossier={exportsDossier.slice(0, 5)} total={exportsDossier.length} />
        </aside>
      </div>
    </div>
  )
}

function DetailCampagne({
  campagne,
  ligne,
  reglages,
  voirOuvrage,
  analyser,
}: {
  campagne: Campagne
  ligne: (j: Jeu) => ReactNode
  reglages: ReglagesDossier
  voirOuvrage: (nom: string) => void
  analyser: () => void
}) {
  const [erreur, setErreur] = useState<string | null>(null)
  const [livrables, setLivrables] = useState<{ enCours: boolean; texte: string | null }>({ enCours: false, texte: null })
  const { ref } = useContexteDossier()
  const ouvrages = pointsDesJeux(campagne.jeux, ref)
  async function preparer() {
    setLivrables({ enCours: true, texte: null })
    try {
      const { preparerLivrables } = await import('../lib/dossier/livrables')
      const r = await preparerLivrables(campagne, reglages, fichierDuJeu, ref)
      const texte = [
        r.fichiers.length ? `Rangés dans exports/ : ${r.fichiers.join(', ')}.` : 'Aucun tableau produit : pas de rapport du laboratoire lisible dans cette campagne.',
        ...r.ecartes,
        ...r.erreurs,
      ].join(' ')
      setLivrables({ enCours: false, texte })
      void rafraichirInventaire()
    } catch (e) {
      setLivrables({ enCours: false, texte: `Préparation impossible : ${(e as Error).message}` })
    }
  }
  async function regime(r: 'HE' | 'BE' | '') {
    setErreur(null)
    try {
      for (const j of campagne.jeux) await modifierJeu(j.id, { regime: r || null })
    } catch (e) {
      setErreur((e as Error).message)
    }
  }
  return (
    <section className="dos-carte dos-carte--campagne" aria-labelledby="titre-detail">
      <div className="dos-carte__entete">
        <div>
          <h3 id="titre-detail" className="dos-h3">
            {campagne.libelle}
          </h3>
          <p className="dos-note">
            Prélèvements {periode(campagne.debut, campagne.fin)} · {pluriel(campagne.jeux.length, 'fichier')}
          </p>
        </div>
        <div className="dos-actions">
          <label className="champ dos-champ-court">
            Régime
            <select value={campagne.regimePropose ? '' : (campagne.regime ?? '')} onChange={(e) => void regime(e.target.value as 'HE' | 'BE' | '')}>
              <option value="">{campagne.regime ? `Proposé : ${campagne.regime === 'HE' ? 'hautes eaux' : 'basses eaux'}` : 'Non précisé'}</option>
              <option value="HE">Hautes eaux</option>
              <option value="BE">Basses eaux</option>
            </select>
          </label>
          <button type="button" className="btn btn--petit" onClick={analyser}>
            Analyser cette campagne
          </button>
          <button type="button" className="btn btn--petit btn--ghost" disabled={livrables.enCours} onClick={() => void preparer()} title="Tableaux de résultats de chaque matrice, avec les réglages du dossier, rangés dans exports/">
            {livrables.enCours ? 'Préparation…' : `Préparer les livrables`}
          </button>
          <Link className="btn btn--petit btn--ghost" to="/modele-3d">
            Voir en 3D
          </Link>
        </div>
      </div>
      {livrables.texte && <p className="dos-note dos-note--encadre">{livrables.texte}</p>}
      {ouvrages.length > 0 && (
        <div className="dos-puces" aria-label="Ouvrages de la campagne">
          {ouvrages.map((o) => (
            <button key={o} type="button" className="dos-puce" onClick={() => voirOuvrage(o)}>
              {o}
            </button>
          ))}
        </div>
      )}
      {erreur && <p className="alerte">{erreur}</p>}
      <ul className="dos-jeux">{campagne.jeux.map(ligne)}</ul>
    </section>
  )
}

function BlocSite({
  titre,
  resume,
  detail,
  lien,
  jeux,
  ligne,
}: {
  titre: string
  resume: string
  detail?: string
  lien?: { to: string; texte: string }
  jeux?: Jeu[]
  ligne?: (j: Jeu) => ReactNode
}) {
  const [ouvert, setOuvert] = useState(false)
  return (
    <div className="dos-bloc">
      <div className="dos-bloc__entete">
        <span className="dos-bloc__titre">{titre}</span>
        {lien && <Link to={lien.to}>{lien.texte}</Link>}
      </div>
      <span className="dos-bloc__resume">{resume}</span>
      {detail && <span className="dos-note">{detail}</span>}
      {jeux && jeux.length > 0 && ligne && (
        <>
          <button type="button" className="dos-lien" aria-expanded={ouvert} onClick={() => setOuvert((o) => !o)}>
            {ouvert ? 'Masquer les fichiers' : `${pluriel(jeux.length, 'fichier')}`}
          </button>
          {ouvert && <ul className="dos-jeux">{jeux.map(ligne)}</ul>}
        </>
      )}
    </div>
  )
}

/** The site of a new dossier, from its address: taken up by every tool. */
function DefinirSite() {
  const [erreur, setErreur] = useState<string | null>(null)
  return (
    <section className="dos-carte dos-carte--depot" aria-labelledby="titre-site-nouveau">
      <h2 id="titre-site-nouveau" className="dos-h3">
        Pour commencer : l'adresse du site
      </h2>
      <p className="dos-note">
        Elle est reprise par tous les outils (réseaux, données publiques, maillage, modèle 3D). Les parcelles se choisissent ensuite dans l'
        <Link to="/site-setting">Assistant Site Setting</Link>, qui lit aussi l'environnement du site.
      </p>
      <AddressSearch onSelect={(site) => void enregistrerSite(site).catch((e) => setErreur((e as Error).message))} />
      {erreur && <p className="alerte">{erreur}</p>}
    </section>
  )
}

const LIBELLES_CONTROLE: Record<Controle['type'], string> = {
  inconnu: 'Échantillon sans ouvrage',
  suffixe: 'À confirmer',
  associe: 'Associé',
  'sans-ouvrage': 'Sans ouvrage',
  famille: "Type d'ouvrage",
  unites: 'Unités',
  doublon: 'Doublon',
}

/** One part of the checks, folded or not; its title says how many. */
function Partie({ titre, nombre, ouvert, basculer, children }: { titre: string; nombre: number; ouvert: boolean; basculer: () => void; children: ReactNode }) {
  return (
    <div className="dos-partie">
      <button type="button" className="dos-partie__tete" aria-expanded={ouvert} onClick={basculer}>
        <span>
          {titre} <span className="dos-partie__nombre">{nombre}</span>
        </span>
        <span aria-hidden="true">{ouvert ? '▾' : '▸'}</span>
      </button>
      {ouvert && <div className="dos-partie__corps">{children}</div>}
    </div>
  )
}

/**
 * The checks of the dossier's data, always within reach: what to look at
 * (lab samples matching no well or sampling point, a well of another kind
 * than the matrix, units, duplicates), every sample matched to a well — by
 * the tool or by hand — and the samples left without one; each can be
 * changed or set back to the automatic match.
 */
function ListeControles({ controles, voirOuvrage, titre, replie = false }: { controles: Controle[]; voirOuvrage: (nom: string) => void; titre: string; replie?: boolean }) {
  const { ref, jeux } = useContexteDossier()
  const alertes = controles.filter((c) => c.type === 'inconnu' || c.type === 'suffixe' || c.type === 'famille' || c.type === 'unites' || c.type === 'doublon')
  const associes = controles.filter((c) => c.type === 'associe')
  const sans = controles.filter((c) => c.type === 'sans-ouvrage')
  const [ouvert, setOuvert] = useState(!replie || alertes.length > 0)
  const [parties, setParties] = useState<Record<string, boolean>>({ alertes: true, associes: false, sans: false })
  const [filtre, setFiltre] = useState('')
  const [erreur, setErreur] = useState<string | null>(null)
  const basculer = (k: string) => setParties((p) => ({ ...p, [k]: !p[k] }))
  /** The sample goes to the well in every dataset where it was met. */
  async function attribuer(c: Controle, ouvrage: string) {
    setErreur(null)
    try {
      for (const j of jeux.filter((x) => c.jeux.includes(x.id))) await modifierJeu(j.id, { associations: { ...j.associations, [c.echantillon!]: ouvrage } })
    } catch (e) {
      setErreur((e as Error).message)
    }
  }
  const inconnus = alertes.filter((c) => c.type === 'inconnu' && c.suggestions?.length)
  async function toutAttribuer() {
    for (const c of inconnus) await attribuer(c, c.suggestions![0])
  }
  const q = filtre.trim().toLowerCase()
  const filtrer = (l: Controle[]) => (q ? l.filter((c) => `${c.echantillon} ${c.ouvrage ?? ''}`.toLowerCase().includes(q)) : l)
  const choix = (c: Controle, valeur?: string, invite?: string) => (
    <ChoixPoint echantillon={c.echantillon!} jeux={jeux.filter((j) => c.jeux.includes(j.id))} points={ref} matrice={c.matrice ?? null} suggestions={c.suggestions} valeur={valeur} invite={invite} compact />
  )
  const nbFichiers = (c: Controle) => `${c.jeux.length} fichier${c.jeux.length > 1 ? 's' : ''}`
  if (!controles.length && replie) return null

  return (
    <section className="dos-controles" aria-label={titre}>
      <div className="dos-titre-ligne">
        <span>
          <strong>{titre}</strong>
          <span className="dos-note">
            {' '}
            · {alertes.length ? `${alertes.length} à regarder` : 'rien à regarder'}
            {associes.length ? ` · ${pluriel(associes.length, 'échantillon')} associé${associes.length > 1 ? 's' : ''} à un ouvrage` : ''}
            {sans.length ? ` · ${sans.length} laissé${sans.length > 1 ? 's' : ''} sans ouvrage` : ''}
          </span>
        </span>
        <button type="button" className="dos-lien" aria-expanded={ouvert} onClick={() => setOuvert((o) => !o)}>
          {ouvert ? 'Masquer' : 'Voir et modifier'}
        </button>
      </div>
      {erreur && <p className="alerte">{erreur}</p>}
      {ouvert && (
        <>
          {(associes.length > 8 || sans.length > 8) && (
            <label className="champ dos-champ-court">
              Chercher un échantillon ou un ouvrage
              <input type="search" value={filtre} placeholder="PZ3, AP20bis…" onChange={(e) => setFiltre(e.target.value)} />
            </label>
          )}
          {alertes.length > 0 && (
            <Partie titre="À regarder" nombre={alertes.length} ouvert={parties.alertes} basculer={() => basculer('alertes')}>
              {inconnus.length > 1 && (
                <div className="dos-actions">
                  <button type="button" className="btn btn--petit btn--ghost" onClick={() => void toutAttribuer()}>
                    Associer les {inconnus.length} échantillons à l'ouvrage proposé
                  </button>
                  <span className="dos-note">({inconnus.map((c) => `${c.echantillon} → ${c.suggestions![0]}`).join(', ')})</span>
                </div>
              )}
              <ul className="dos-liste-controles">
                {filtrer(alertes).map((c, i) => (
                  <li key={i} className={`dos-controle dos-controle--${c.type}`}>
                    <span className="dos-controle__type">{LIBELLES_CONTROLE[c.type]}</span>
                    <span>{c.message}</span>
                    {(c.type === 'inconnu' || c.type === 'famille' || c.type === 'suffixe') && (
                      <span className="dos-actions dos-attribution">
                        {c.suggestions?.[0] && c.type !== 'suffixe' && (
                          <button type="button" className="btn btn--petit" onClick={() => void attribuer(c, c.suggestions![0])}>
                            Associer à {c.suggestions[0]}
                          </button>
                        )}
                        {(c.type === 'famille' || c.type === 'suffixe') && (
                          <button type="button" className={`btn btn--petit${c.type === 'suffixe' ? '' : ' btn--ghost'}`} onClick={() => void attribuer(c, c.ouvrage!)}>
                            Oui, {c.ouvrage}
                          </button>
                        )}
                        {choix(c)}
                        {c.type === 'inconnu' && (
                          <Link to="/points" title="Un nouvel ouvrage : ajoutez-le aux points d'investigation">
                            Nouvel ouvrage ?
                          </Link>
                        )}
                        {c.type === 'suffixe' && (
                          <Link to="/points" title={`Si ${c.ouvrage}${c.suffixe} est un ouvrage à part : ajoutez-le aux points d'investigation, l'échantillon s'y rattachera`}>
                            Un autre ouvrage ({c.ouvrage}
                            {c.suffixe}) ?
                          </Link>
                        )}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            </Partie>
          )}
          {associes.length > 0 && (
            <Partie titre="Échantillons associés à un ouvrage" nombre={associes.length} ouvert={parties.associes} basculer={() => basculer('associes')}>
              <p className="dos-note">Chaque échantillon du laboratoire et l'ouvrage ou le point de prélèvement auquel il est rattaché, automatiquement ou par vous : changez-le, ou revenez à l'association automatique.</p>
              <div className="dos-table-boite">
                <table className="dos-table dos-table--compacte">
                  <thead>
                    <tr>
                      <th scope="col">Échantillon (laboratoire)</th>
                      <th scope="col">Ouvrage / point de prélèvement</th>
                      <th scope="col">Profondeur</th>
                      <th scope="col">Association</th>
                      <th scope="col">Changer</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filtrer(associes).map((c) => (
                      <tr key={`${c.echantillon}→${c.ouvrage}`}>
                        <td>
                          {c.echantillon}
                          <span className="dos-note"> · {nbFichiers(c)}</span>
                        </td>
                        <td>
                          <button type="button" className="dos-lien" onClick={() => voirOuvrage(c.ouvrage!)}>
                            {c.ouvrage}
                          </button>
                        </td>
                        <td className="dos-note">{(() => {
                          const p = profondeurDe(c.echantillon!, c.ouvrage!)
                          return p ? libelleProfondeur(p) : '—'
                        })()}</td>
                        <td className="dos-note">{c.origine === 'choisi' ? 'choisie' : 'automatique'}</td>
                        <td>{choix(c, c.origine === 'choisi' ? c.ouvrage : undefined, 'Changer d’ouvrage…')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Partie>
          )}
          {sans.length > 0 && (
            <Partie titre="Échantillons laissés sans ouvrage" nombre={sans.length} ouvert={parties.sans} basculer={() => basculer('sans')}>
              <p className="dos-note">Blancs, doublons, contrôles : ils restent dans les tableaux, sans être rattachés à un ouvrage.</p>
              <ul className="dos-liste-controles">
                {filtrer(sans).map((c) => (
                  <li key={c.echantillon} className="dos-controle">
                    <span>
                      {c.echantillon} <span className="dos-note">· {nbFichiers(c)}</span>
                    </span>
                    {choix(c, '')}
                  </li>
                ))}
              </ul>
            </Partie>
          )}
          {!controles.length && <p className="dos-note">Rien à signaler : chaque échantillon porte le nom de son ouvrage.</p>}
        </>
      )}
    </section>
  )
}

function ListeOuvrages({ ouvrages, jeux, points, controles, voir }: { ouvrages: string[]; jeux: Jeu[]; points: { nom: string; famille: string }[]; controles: Controle[]; voir: (nom: string) => void }) {
  const [filtre, setFiltre] = useState('')
  const inconnus = new Set(controles.filter((c) => c.type === 'inconnu').map((c) => c.echantillon))
  const famille = (o: string) => points.find((p) => p.nom === o)?.famille ?? (inconnus.has(o) ? 'inconnu' : 'autre')
  const { ref } = useContexteDossier()
  // Files of each well, counted once.
  const parOuvrage = useMemo(() => {
    const n = new Map<string, number>()
    for (const j of jeux) {
      if (j.type === 'points') continue
      const cles = new Set(j.ouvrages.map((o) => pointDuJeu(j, o, ref)).filter((p): p is string => !!p).map(cleOuvrage))
      for (const c of cles) n.set(c, (n.get(c) ?? 0) + 1)
    }
    return n
  }, [jeux, ref])
  const nbFichiers = (o: string) => parOuvrage.get(cleOuvrage(o)) ?? 0
  const liste = ouvrages.filter((o) => o.toLowerCase().includes(filtre.trim().toLowerCase()))
  if (!ouvrages.length) return <p className="dos-vide">Aucun ouvrage pour l'instant : chargez les points d'investigation ou déposez des rapports du laboratoire.</p>
  return (
    <div className="dos-ouvrages">
      <div className="dos-titre-ligne">
        <h2 className="dos-h2">Ouvrages</h2>
        <label className="champ dos-champ-court">
          Chercher
          <input type="search" value={filtre} placeholder="PZ3, S12…" onChange={(e) => setFiltre(e.target.value)} />
        </label>
      </div>
      <p className="dos-note">
        Ouvrages et points de prélèvement (piézomètres, sondages, piézairs, points de prélèvement d'air…) : cliquez-en un pour ses coordonnées, son log, les résultats
        des échantillons de toutes les campagnes, ses niveaux d'eau et les fichiers où il apparaît.
      </p>
      <div className="dos-grille-ouvrages">
        {liste.map((o) => (
          <button key={o} type="button" className="dos-ouvrage" onClick={() => voir(o)}>
            <span className="dos-ouvrage__nom">{o}</span>
            <span className="dos-note">
              {famille(o) === 'inconnu' ? "absent des points d'investigation" : famille(o) === 'autre' ? '' : famille(o).replace('-', ' ')} {nbFichiers(o) ? `· ${pluriel(nbFichiers(o), 'fichier')}` : ''}
            </span>
          </button>
        ))}
      </div>
    </div>
  )
}

/** A standalone page (outside the React app). */
function allerVersPage(page: string) {
  window.location.assign(`${import.meta.env.BASE_URL}${page}`)
}

async function telechargerExport(nom: string) {
  const f = await fichierExport(nom)
  if (!f) return
  const url = URL.createObjectURL(f)
  const a = document.createElement('a')
  a.href = url
  a.download = nom
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

function Exports({ exportsDossier, total }: { exportsDossier: FichierExport[]; total: number }) {
  return (
    <div className="dos-bloc dos-bloc--gris">
      <div className="dos-bloc__entete">
        <span className="dos-bloc__titre">Exports récents</span>
        <span className="dos-note">{total ? pluriel(total, 'fichier') : ''}</span>
      </div>
      {exportsDossier.length ? (
        <ul className="dos-exports">
          {exportsDossier.map((e) => (
            <li key={e.nom}>
              <button type="button" className="dos-lien" onClick={() => void telechargerExport(e.nom)}>
                {e.nom}
              </button>
              <span className="dos-note">{quand(new Date(e.date).toISOString())}</span>
            </li>
          ))}
        </ul>
      ) : (
        <span className="dos-note">Les classeurs et figures produits par les outils s'y rangent (exports/).</span>
      )}
    </div>
  )
}

// ---- Analyse and export ------------------------------------------------------------------------

function Analyser({
  jeux,
  rangement,
  place,
  selection,
  setSelection,
  navigate,
  exportsDossier,
  recettes,
}: {
  jeux: Jeu[]
  rangement: ReturnType<typeof ranger>
  place: Map<string, string | null>
  selection: Selection
  setSelection: (s: Selection) => void
  navigate: ReturnType<typeof useNavigate>
  exportsDossier: FichierExport[]
  recettes: Recette[]
}) {
  const [sortie, setSortie] = useState<IdSortie>('resultats-labo')
  const [ouverture, setOuverture] = useState<{ enCours: boolean; erreur: string | null }>({ enCours: false, erreur: null })
  const toutes = rangement.campagnes.map((c) => c.id)
  const campagnes = selection.campagnes ?? [...toutes, '']
  const candidats = jeux.filter((j) => dansSelection(j, place, { ...selection, exclus: [] }, toutes))
  const choisis = candidats.filter((j) => !selection.exclus.includes(j.id))
  const basculer = <T,>(liste: T[], v: T) => (liste.includes(v) ? liste.filter((x) => x !== v) : [...liste, v])
  const preparations = new Map(SORTIES.map((s) => [s.id, preparer(s.id, choisis, place)]))
  const courante = SORTIES.find((s) => s.id === sortie)!
  const prep = preparations.get(sortie)!
  const groupes = (Object.keys(LIBELLES_GROUPE) as GroupeSortie[]).map((g) => ({ g, sorties: SORTIES.filter((s) => s.groupe === g) }))

  async function ouvrir(s: Sortie) {
    const p = preparations.get(s.id)!
    if (!p.possible) return
    setOuverture({ enCours: true, erreur: null })
    // Kept to make it again with the next campaign.
    const recette: Recette = {
      sortie: s.id,
      campagnes: selection.campagnes === null || toutes.every((c) => campagnes.includes(c)) ? null : selection.campagnes,
      matrices: selection.matrices,
      site: selection.site,
      le: new Date().toISOString(),
      par: signature(),
    }
    void modifierFiche((f) => ({ ...f, reglages: { ...f.reglages, recettes: [recette, ...(f.reglages?.recettes ?? []).filter((r) => r.sortie !== s.id)].slice(0, 12) } })).catch(() => undefined)
    try {
      if (s.id !== 'modele-3d') {
        const fichiers: File[] = []
        const manquants: string[] = []
        for (const j of p.jeux) {
          const f = await fichierDuJeu(j)
          if (f) fichiers.push(f)
          else manquants.push(j.fichier)
        }
        if (manquants.length) throw new Error(`fichier${manquants.length > 1 ? 's' : ''} introuvable${manquants.length > 1 ? 's' : ''} dans sources/ : ${manquants.join(', ')}`)
        await transmettre(s.outil, fichiers, p.options)
      }
      if (s.route) navigate(s.route)
      else allerVersPage(s.page!)
    } catch (e) {
      setOuverture({ enCours: false, erreur: `Ouverture impossible : ${(e as Error).message}` })
    }
  }

  if (!jeux.length)
    return <p className="dos-vide">Aucune donnée dans le dossier pour l'instant : déposez vos fichiers dans la vue d'ensemble.</p>

  const refaire = (r: Recette) => {
    setSelection({ campagnes: r.campagnes, matrices: r.matrices as Matrice[], site: r.site, exclus: [] })
    setSortie(r.sortie as IdSortie)
  }
  return (
    <div className="dos-analyse">
      {recettes.length > 0 && (
        <section className="dos-controles" aria-label="Refaire une sortie">
          <strong>Refaire avec les données d'aujourd'hui</strong>
          <div className="dos-puces">
            {recettes.map((r) => {
              const sortieR = SORTIES.find((x) => x.id === r.sortie)
              if (!sortieR) return null
              return (
                <button
                  key={r.sortie}
                  type="button"
                  className="dos-puce"
                  title={`Fait ${quand(r.le)} par ${r.par} — ${r.campagnes ? r.campagnes.map((c) => c).join(', ') : 'toutes les campagnes, nouvelles comprises'}`}
                  onClick={() => refaire(r)}
                >
                  {sortieR.titre} · {r.campagnes ? pluriel(r.campagnes.length, 'campagne') : 'toutes les campagnes'}
                </button>
              )
            })}
          </div>
        </section>
      )}
      <div className="dos-colonnes">
        <section className="dos-selection" aria-labelledby="titre-donnees">
          <p className="dos-etape">Étape 1</p>
          <h2 id="titre-donnees" className="dos-h2">
            Les données
          </h2>
          <fieldset className="dos-groupe">
            <legend>Campagnes</legend>
            {rangement.campagnes.map((c) => (
              <label key={c.id} className="dos-case">
                <input type="checkbox" checked={campagnes.includes(c.id)} onChange={() => setSelection({ ...selection, campagnes: basculer(campagnes, c.id) })} />
                <span className="dos-case__titre">{c.libelle}</span>
                <span className="dos-note">{c.regime ? (c.regime === 'HE' ? 'Hautes eaux' : 'Basses eaux') : ''}</span>
              </label>
            ))}
            {rangement.aDater.length > 0 && (
              <label className="dos-case">
                <input type="checkbox" checked={campagnes.includes('')} onChange={() => setSelection({ ...selection, campagnes: basculer(campagnes, '') })} />
                <span className="dos-case__titre">Sans date</span>
                <span className="dos-note">{pluriel(rangement.aDater.length, 'fichier')}</span>
              </label>
            )}
            <label className="dos-case">
              <input type="checkbox" checked={selection.site} onChange={() => setSelection({ ...selection, site: !selection.site })} />
              <span className="dos-case__titre">Données du site</span>
              <span className="dos-note">logs, ouvrages localisés, documents</span>
            </label>
            <div className="dos-mini-actions">
              <button type="button" className="dos-lien" onClick={() => setSelection({ ...selection, campagnes: null })}>
                Toutes
              </button>
              <button type="button" className="dos-lien" onClick={() => setSelection({ ...selection, campagnes: [] })}>
                Aucune
              </button>
            </div>
          </fieldset>
          <fieldset className="dos-groupe">
            <legend>Matrices</legend>
            {MATRICES.map((m) => (
              <label key={m} className="dos-case">
                <input type="checkbox" checked={selection.matrices.includes(m)} onChange={() => setSelection({ ...selection, matrices: basculer(selection.matrices, m) })} />
                <span className={`dos-carre dos-carre--${m}`} aria-hidden="true" />
                <span className="dos-case__titre">{LIBELLES_MATRICE[m]}</span>
                <span className="dos-note">{pluriel(rangement.campagnes.filter((c) => c.matrices[m]).length, 'campagne')}</span>
              </label>
            ))}
          </fieldset>
          <fieldset className="dos-groupe">
            <legend>
              Fichiers retenus ({choisis.length} / {candidats.length})
            </legend>
            {candidats.length ? (
              <ul className="dos-fichiers">
                {candidats.map((j) => (
                  <li key={j.id}>
                    <label className="dos-case dos-case--fichier">
                      <input type="checkbox" checked={!selection.exclus.includes(j.id)} onChange={() => setSelection({ ...selection, exclus: basculer(selection.exclus, j.id) })} />
                      <PastilleMatrice jeu={j} />
                      <span className="dos-case__fichier">{j.fichier}</span>
                    </label>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="dos-note">Aucun fichier ne correspond.</p>
            )}
          </fieldset>
        </section>

        <section className="dos-sorties" aria-labelledby="titre-sorties">
          <p className="dos-etape">Étape 2</p>
          <h2 id="titre-sorties" className="dos-h2">
            Ce que vous voulez en faire
          </h2>
          <p className="dos-note">Les sorties s'adaptent aux données choisies ; celles qui ne sont pas possibles disent ce qui manque. L'outil s'ouvre avec les fichiers déjà chargés.</p>
          {groupes.map(({ g, sorties }) => (
            <div key={g} className="dos-groupe-sorties">
              <p className={`dos-groupe-sorties__titre dos-groupe-sorties__titre--${g}`}>{LIBELLES_GROUPE[g]}</p>
              <div className="dos-grille-sorties">
                {sorties.map((s) => {
                  const p = preparations.get(s.id)!
                  return (
                    <button key={s.id} type="button" className={`dos-sortie${p.possible ? '' : ' dos-sortie--impossible'}`} aria-pressed={sortie === s.id} onClick={() => setSortie(s.id)}>
                      <span className="dos-sortie__titre">{s.titre}</span>
                      <span className="dos-sortie__texte">{s.description}</span>
                      <span className={`dos-sortie__etat${p.possible ? ' dos-sortie__etat--ok' : ''}`}>{p.possible ? `Disponible · ${s.produit}` : p.raison}</span>
                    </button>
                  )
                })}
              </div>
            </div>
          ))}
        </section>
      </div>

      <section className="dos-barre" aria-label="Sortie choisie">
        <div className="dos-barre__texte">
          <p className="dos-barre__eyebrow">Sortie choisie</p>
          <p className="dos-barre__titre">{courante.titre}</p>
          <p className="dos-barre__detail">{prep.possible ? prep.resume : `Pas encore possible : ${prep.raison}`}</p>
        </div>
        {prep.possible && (
          <button type="button" className="btn" disabled={ouverture.enCours} onClick={() => void ouvrir(courante)}>
            {ouverture.enCours ? 'Ouverture…' : courante.id === 'modele-3d' ? 'Ouvrir le modèle' : 'Ouvrir avec ces données'}
          </button>
        )}
      </section>
      {ouverture.erreur && <p className="alerte">{ouverture.erreur}</p>}
      <p className="dos-note">
        Les classeurs et figures produits par les outils sont rangés dans le dossier (exports/){exportsDossier.length ? ` : ${pluriel(exportsDossier.length, 'fichier')} à ce jour` : ''}.
      </p>
    </div>
  )
}
