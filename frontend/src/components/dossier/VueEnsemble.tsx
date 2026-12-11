import { useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import AddressSearch from '../AddressSearch'
import JeuDonnees from './JeuDonnees'
import ZoneDepot from '../ZoneDepot'
import { campagnesProposees, LIBELLES_MATRICE, MATRICES, periode, ranger, type Campagne, type JeuDonnees as Jeu } from '../../lib/dossier/donnees'
import { useContexteDossier } from './contexte'
import { type Controle } from '../../lib/dossier/controles'
import { quand, type ReglagesDossier } from '../../lib/dossier/format'
import { pointsDesJeux } from '../../lib/dossier/ouvrage'
import { fichierDuJeu, fichierExport, modifierJeu, rafraichirInventaire, type FichierExport } from '../../lib/dossier/inventaire'
import { enregistrerSite } from '../../lib/dossier/session'
import { ListeControles } from './Controles'
import Harmonisation from './Harmonisation'

const pluriel = (n: number, mot: string) => `${n} ${mot}${n > 1 ? 's' : ''}`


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

export default function VueEnsemble({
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
      {erreurDepot && <p className="alerte" style={{ whiteSpace: 'pre-line' }}>{erreurDepot}</p>}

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
          <Harmonisation cible={depot.ids} />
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
      const { preparerLivrables } = await import('../../lib/dossier/livrables')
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
