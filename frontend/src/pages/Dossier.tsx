import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import JeuDonnees, { PastilleMatrice } from '../components/dossier/JeuDonnees'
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
import { ilYa, quand } from '../lib/dossier/format'
import { ajouterAuDossier, fichierDuJeu, fichierExport, modifierJeu, type FichierExport } from '../lib/dossier/inventaire'
import { lireFichiersVolee, quitterVolee, signature } from '../lib/dossier/session'
import { LIBELLES_GROUPE, preparer, SORTIES, type GroupeSortie, type IdSortie, type Sortie } from '../lib/dossier/sorties'
import { recevoir, transmettre } from '../lib/dossier/transmission'
import { useDossierReel, useInventaire, usePointsDossier, useVolee } from '../lib/dossier/useSynchroDossier'

type Vue = 'ensemble' | 'analyser'

const pluriel = (n: number, mot: string) => `${n} ${mot}${n > 1 ? 's' : ''}`
const AUCUN_JEU: Jeu[] = []
const AUCUN_EXPORT: FichierExport[] = []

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
  const vue: Vue = params.get('vue') === 'analyser' ? 'analyser' : 'ensemble'
  const allerA = (v: Vue) => setParams(v === 'ensemble' ? {} : { vue: v })

  // Working in the dossier: tools are no longer on the fly.
  useEffect(() => {
    if (volee && etat.etat === 'ouvert') quitterVolee()
  }, [volee, etat.etat])

  const jeux = inventaire.etat === 'pret' ? inventaire.jeux : AUCUN_JEU
  const exportsDossier = inventaire.etat === 'pret' ? inventaire.exports : AUCUN_EXPORT
  const rangement = useMemo(() => ranger(jeux), [jeux])
  const place = useMemo(() => campagneDe(jeux), [jeux])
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
            <button type="button" className="dos-onglet" aria-current={vue === 'ensemble' ? 'page' : undefined} onClick={() => allerA('ensemble')}>
              Vue d'ensemble
            </button>
            <button type="button" className="dos-onglet" aria-current={vue === 'analyser' ? 'page' : undefined} onClick={() => allerA('analyser')}>
              Analyser et exporter
            </button>
            <Link className="dos-onglet" to="/modele-3d">
              Modèle 3D
            </Link>
          </nav>
        </div>
      </div>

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
              analyser={(campagne) => {
                setSelection({ ...SELECTION_DEFAUT, campagnes: [campagne], site: true })
                allerA('analyser')
              }}
            />
          ) : (
            <Analyser jeux={jeux} rangement={rangement} place={place} selection={selection} setSelection={setSelection} navigate={navigate} exportsDossier={exportsDossier} />
          )}
        </div>
      </section>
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

  return (
    <div className="dos-ensemble">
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
                                <span className={`dos-pastille dos-pastille--${m}`}>{ouvrages ? pluriel(ouvrages, m === 'sol' ? 'échantillon' : m === 'eau' ? 'ouvrage' : 'point') : pluriel(liste.length, 'fichier')}</span>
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
              {campagne && <DetailCampagne campagne={campagne} ligne={ligne} analyser={() => analyser(campagne.id)} />}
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
            resume={nbPoints === null ? 'Lecture…' : nbPoints ? pluriel(nbPoints, 'point') : 'Pas encore chargés'}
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

function DetailCampagne({ campagne, ligne, analyser }: { campagne: Campagne; ligne: (j: Jeu) => ReactNode; analyser: () => void }) {
  const [erreur, setErreur] = useState<string | null>(null)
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
          <Link className="btn btn--petit btn--ghost" to="/modele-3d">
            Voir en 3D
          </Link>
        </div>
      </div>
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
}: {
  jeux: Jeu[]
  rangement: ReturnType<typeof ranger>
  place: Map<string, string | null>
  selection: Selection
  setSelection: (s: Selection) => void
  navigate: ReturnType<typeof useNavigate>
  exportsDossier: FichierExport[]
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

  return (
    <div className="dos-analyse">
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
              <span className="dos-note">logs, points, documents</span>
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
