import { useState } from 'react'
import { quand } from '../../lib/dossier/format'
import { restaurerJeu, supprimerDefinitivement, type Evenement, type JeuRetire, type QuoiEvenement } from '../../lib/dossier/inventaire'
import { signature } from '../../lib/dossier/session'
import { PastilleMatrice } from './JeuDonnees'

const LIBELLES: Record<QuoiEvenement, string> = {
  depot: 'Déposé',
  modification: 'Modifié',
  retrait: 'Mis à la corbeille',
  restauration: 'Restauré',
  export: 'Exporté',
}

const qui = (par: string) => (par === signature() ? 'vous' : par || '?')

/** Who did what in the dossier, and what was set aside (to put back). */
export default function Journal({ journal, corbeille }: { journal: Evenement[]; corbeille: JeuRetire[] }) {
  const [erreur, setErreur] = useState<string | null>(null)
  const [filtre, setFiltre] = useState<QuoiEvenement | ''>('')
  const liste = filtre ? journal.filter((e) => e.quoi === filtre) : journal
  const agir = (p: Promise<void>) => p.catch((e) => setErreur((e as Error).message))
  return (
    <div className="dos-colonnes">
      <section className="dos-principal" aria-labelledby="titre-journal">
        <div className="dos-titre-ligne">
          <h2 id="titre-journal" className="dos-h2">
            Journal du dossier
          </h2>
          <label className="champ dos-champ-court">
            Afficher
            <select value={filtre} onChange={(e) => setFiltre(e.target.value as QuoiEvenement | '')}>
              <option value="">Tout</option>
              {(Object.keys(LIBELLES) as QuoiEvenement[]).map((q) => (
                <option key={q} value={q}>
                  {LIBELLES[q]}
                </option>
              ))}
            </select>
          </label>
        </div>
        {liste.length ? (
          <ol className="dos-journal">
            {liste.slice(0, 200).map((e, i) => (
              <li key={`${e.le}-${i}`}>
                <span className={`dos-journal__quoi dos-journal__quoi--${e.quoi}`}>{LIBELLES[e.quoi] ?? e.quoi}</span>
                <span className="dos-journal__texte">
                  <strong>{e.fichier}</strong>
                  {e.detail ? <span className="dos-note"> · {e.detail}</span> : null}
                </span>
                <span className="dos-note">
                  {quand(e.le)} par {qui(e.par)}
                </span>
              </li>
            ))}
          </ol>
        ) : (
          <p className="dos-vide">Rien encore : les dépôts, modifications, exports et retraits s'inscriront ici.</p>
        )}
      </section>
      <aside className="dos-lateral" aria-labelledby="titre-corbeille">
        <h2 id="titre-corbeille" className="dos-h2">
          Corbeille
        </h2>
        <p className="dos-note">Les fichiers retirés quittent les analyses ; ils se remettent d'un clic. Le fichier lui-même reste dans sources/.</p>
        {erreur && <p className="alerte">{erreur}</p>}
        {corbeille.length ? (
          <ul className="dos-jeux">
            {corbeille.map((j) => (
              <li key={j.id} className="dos-jeu">
                <div className="dos-jeu__ligne">
                  <PastilleMatrice jeu={j} />
                  <div className="dos-jeu__texte">
                    <span className="dos-jeu__nom">{j.fichier}</span>
                    <span className="dos-jeu__detail">
                      retiré {quand(j.retire.le)} par {qui(j.retire.par)}
                    </span>
                  </div>
                </div>
                <div className="dos-actions" style={{ marginTop: '0.5rem' }}>
                  <button type="button" className="btn btn--petit" onClick={() => void agir(restaurerJeu(j))}>
                    Remettre
                  </button>
                  <button
                    type="button"
                    className="dos-lien dos-lien--danger"
                    onClick={() => {
                      if (window.confirm(`Supprimer définitivement « ${j.fichier} » des données du dossier ? Le fichier reste dans sources/.`)) void agir(supprimerDefinitivement(j))
                    }}
                  >
                    Supprimer définitivement
                  </button>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="dos-note">La corbeille est vide.</p>
        )}
      </aside>
    </div>
  )
}
