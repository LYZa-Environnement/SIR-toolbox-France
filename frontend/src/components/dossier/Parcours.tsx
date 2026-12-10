import { Link } from 'react-router-dom'
import type { JeuDonnees } from '../../lib/dossier/donnees'
import { parcours, type EtatEtape } from '../../lib/dossier/parcours'
import { quitterVolee } from '../../lib/dossier/session'

const MARQUES: Record<EtatEtape, { signe: string; libelle: string }> = {
  fait: { signe: '✓', libelle: 'fait' },
  'en-cours': { signe: '•', libelle: 'en cours' },
  'a-faire': { signe: '', libelle: 'à faire' },
  facultatif: { signe: '', libelle: 'au besoin' },
}

/** Where the study of the open dossier stands, step by step, with the tool that takes each step further. */
export default function Parcours({ jeux, site, points }: { jeux: JeuDonnees[]; site: { label: string } | null; points: number }) {
  const p = parcours(jeux, site, points)
  return (
    <div className="parcours">
      <ol className="parcours__etapes">
        {p.etapes.map((e) => (
          <li key={e.id} className={`parcours__etape parcours__etape--${e.etat} categorie--${e.id}`}>
            <span className="parcours__marque" aria-hidden="true">
              {MARQUES[e.etat].signe}
            </span>
            <span className="parcours__corps">
              <span className="parcours__titre">
                {e.titre} <span className="parcours__etat">{MARQUES[e.etat].libelle}</span>
              </span>
              <span className="parcours__detail">{e.detail}</span>
              {e.actions.length > 0 && (
                <span className="parcours__actions">
                  {e.actions.map((a) => (
                    <Link key={a.libelle} to={a.route} onClick={quitterVolee} className="dos-lien">
                      {a.libelle} →
                    </Link>
                  ))}
                </span>
              )}
            </span>
          </li>
        ))}
      </ol>
      {(p.aVerifier > 0 || p.aDater > 0) && (
        <p className="parcours__alerte">
          <Link to="/dossier" onClick={quitterVolee} className="dos-lien">
            {[p.aVerifier ? `${p.aVerifier} fichier${p.aVerifier > 1 ? 's' : ''} à vérifier` : '', p.aDater ? `${p.aDater} à dater` : ''].filter(Boolean).join(' · ')}
          </Link>{' '}
          : à reprendre dans le dossier avant d’analyser.
        </p>
      )}
    </div>
  )
}
