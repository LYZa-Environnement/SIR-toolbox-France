import type { Modele } from '../../lib/modele3d/modele'
import { suggererRattachement, type Candidat, type LienEau } from '../../lib/modele3d/rattachements'
import type { Base } from '../../lib/suivi/modele'

interface Props {
  modele: Modele
  base: Base | null
  liens: LienEau[]
  candidats: Candidat[]
  surLier: (l: LienEau) => void
  surDelier: (de: string) => void
}

/**
 * The wells of the groundwater monitoring and the point each is drawn at:
 * a water sample named otherwise than the log or the investigation point
 * of its well is attached to it here, and takes its coordinates.
 */
export default function Rattachements({ modele: m, base, liens, candidats, surLier, surDelier }: Props) {
  const ouvrages = (base?.ouvrages ?? [])
    .filter((w) => !w.exclu)
    .map((w) => {
      const p = m.points.find((x) => x.cle === w.cle)
      return { w, place: !!p?.place, suggestion: p?.place ? null : suggererRattachement(w.cle, candidats) }
    })
    .sort((a, b) => Number(a.place) - Number(b.place) || a.w.nom.localeCompare(b.w.nom, 'fr', { numeric: true }))
  const sansCoordonnees = ouvrages.filter((o) => !o.place).length
  const nomDe = (cle: string) => candidats.find((c) => c.cle === cle)?.nom ?? m.points.find((p) => p.cle === cle)?.nom ?? cle
  return (
    <div className="m3d-rattachements">
      <p className="st-note">
        Un échantillon d’eau nommé autrement que le log ou le point d’investigation de son ouvrage (« PZ1 bis », « Pz-01 juin ») est rattaché ici à un ouvrage qui a
        des coordonnées : ses résultats et ses niveaux d’eau le suivent, il prend ses coordonnées, ses cotes et son log. Deux échantillons d’une même campagne rattachés
        au même ouvrage : le résultat le plus élevé est retenu. Les rattachements de Suivi temporel sont repris ; ceux-ci sont propres au modèle.
      </p>
      {liens.length > 0 && (
        <ul className="m3d-rattachements__liens">
          {liens.map((l) => (
            <li key={l.de}>
              <strong>{l.nom}</strong> → {nomDe(l.vers)}{' '}
              <button type="button" className="btn btn--ghost btn--petit" onClick={() => surDelier(l.de)}>
                Annuler
              </button>
            </li>
          ))}
        </ul>
      )}
      {!ouvrages.length ? (
        <p className="st-note">Pas d’ouvrage d’eaux souterraines dans les données.</p>
      ) : (
        <>
          {sansCoordonnees > 0 && (
            <p className="alerte">
              {sansCoordonnees} ouvrage{sansCoordonnees > 1 ? 's' : ''} d’eau sans coordonnées, placé{sansCoordonnees > 1 ? 's' : ''} hors modèle : rattachez-les à un ouvrage
              existant, ou saisissez leurs coordonnées dans « Points, coordonnées et cotes ».
            </p>
          )}
          <div className="tableau-defile">
            <table className="tableau">
              <thead>
                <tr>
                  <th>Ouvrage du suivi</th>
                  <th>Échantillons</th>
                  <th>Coordonnées</th>
                  <th>Rattacher à</th>
                </tr>
              </thead>
              <tbody>
                {ouvrages.map(({ w, place, suggestion }) => (
                  <tr key={w.cle} className={place ? undefined : 'st-ligne-alerte'}>
                    <th scope="row">{w.nom}</th>
                    <td style={{ fontSize: '0.8rem' }}>{w.noms.join(', ')}</td>
                    <td>{place ? 'oui' : 'non'}</td>
                    <td>
                      <select
                        value=""
                        aria-label={`Rattacher ${w.nom} à un ouvrage`}
                        onChange={(e) => e.target.value && surLier({ de: w.cle, nom: w.noms.length ? w.noms.join(', ') : w.nom, vers: e.target.value })}
                      >
                        <option value="">{place ? '— garder ses coordonnées' : '— choisir un ouvrage'}</option>
                        {(['modele', 'dossier'] as const).map((o) => {
                          const cs = candidats.filter((c) => c.origine === o && c.cle !== w.cle)
                          return cs.length ? (
                            <optgroup key={o} label={o === 'modele' ? 'Ouvrages et forages du modèle' : 'Points d’investigation du dossier'}>
                              {cs.map((c) => (
                                <option key={c.cle} value={c.cle}>
                                  {c.nom} ({c.detail})
                                </option>
                              ))}
                            </optgroup>
                          ) : null
                        })}
                      </select>
                      {suggestion && (
                        <button type="button" className="btn btn--ghost btn--petit" onClick={() => surLier({ de: w.cle, nom: w.noms.length ? w.noms.join(', ') : w.nom, vers: suggestion.cle })}>
                          Rattacher à {suggestion.nom} (proposé)
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  )
}
