import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import FicheOuvrage from '../components/dossier/FicheOuvrage'
import Journal from '../components/dossier/Journal'
import Reglages from '../components/dossier/Reglages'
import { ouvrirMenuDossier } from '../components/dossier/bandeau'
import '../components/dossier/dossier.css'
import Analyser from '../components/dossier/Analyser'
import { SELECTION_DEFAUT, type Selection } from '../lib/dossier/selection'
import { SORTIES } from '../lib/dossier/sorties'
import { ListeControles, ListeOuvrages } from '../components/dossier/Controles'
import Harmonisation from '../components/dossier/Harmonisation'
import VueEnsemble from '../components/dossier/VueEnsemble'
import { formatSurface } from '../lib/cadastre'
import { campagneDe, MATRICES, ranger, type JeuDonnees as Jeu } from '../lib/dossier/donnees'
import { Contexte } from '../components/dossier/contexte'
import { referentiel } from '../lib/dossier/association'
import { controler } from '../lib/dossier/controles'
import { ilYa, type ReglagesDossier } from '../lib/dossier/format'
import { ouvragesDuDossier } from '../lib/dossier/ouvrage'
import type { PointDossier } from '../lib/dossier/points'
import { ajouterAuDossier, DepotPartiel, type FichierExport } from '../lib/dossier/inventaire'
import { messageErreur } from '../lib/dossier/acces'
import { lireFichiersVolee, quitterVolee, signature } from '../lib/dossier/session'
import { recevoir } from '../lib/dossier/transmission'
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
      if (e instanceof DepotPartiel) {
        // The other files were added: shown as such, the refused ones explained.
        setDepot({ ids: e.ajoutes.map((j) => j.id), enCours: fichiers.length, total: fichiers.length })
        setErreurDepot(e.message)
        return
      }
      setErreurDepot(`Dépôt interrompu : ${messageErreur(e)}`)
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
            <Link className="dos-onglet" to="/cartographie">
              Cartographie
            </Link>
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
                setSelection({ ...SELECTION_DEFAUT, campagnes: [campagne], matrices: MATRICES, site: true })
                allerA('analyser')
              }}
            />
          ) : vue === 'ouvrages' ? (
            ouvrage ? (
              <FicheOuvrage nom={ouvrage} jeux={jeux} place={place} points={pointsDossier} reglages={reglages} refPoints={ref} fermer={() => voirOuvrage(null)} />
            ) : (
              <>
                <Harmonisation />
                <ListeOuvrages ouvrages={ouvrages} jeux={jeux} points={ref} controles={controles} voir={voirOuvrage} />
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
              sortieInitiale={SORTIES.find((x) => x.id === params.get('sortie'))?.id}
            />
          )}
        </div>
      </section>
      </Contexte.Provider>
    </>
  )
}
