import { useState } from 'react'
import {
  LIBELLES_MATRICE,
  LIBELLES_ORIGINE_DATE,
  LIBELLES_TYPE,
  libelleCampagne,
  MATRICES,
  moisDe,
  SITE,
  type JeuDonnees,
  type Matrice,
  type TypeJeu,
} from '../../lib/dossier/donnees'
import { quand } from '../../lib/dossier/format'
import { modifierJeu, retirerJeu } from '../../lib/dossier/inventaire'
import { aDesEchantillons, associer, libelleProfondeur, profondeurDe } from '../../lib/dossier/association'
import ChoixPoint from './ChoixPoint'
import { useContexteDossier } from './contexte'

const formatDate = (iso: string) => (iso ? new Date(`${iso}T12:00:00Z`).toLocaleDateString('fr-FR', { timeZone: 'UTC' }) : '')

const CLASSE_MATRICE: Record<Matrice, string> = { eau: 'eau', sol: 'sol', gaz: 'gaz', air: 'air', rejet: 'rejet' }

export function PastilleMatrice({ jeu }: { jeu: Pick<JeuDonnees, 'matrice' | 'type'> }) {
  if (!jeu.matrice || jeu.type === 'logs' || jeu.type === 'points') return <span className="dos-pastille dos-pastille--site">{LIBELLES_TYPE[jeu.type]}</span>
  return <span className={`dos-pastille dos-pastille--${CLASSE_MATRICE[jeu.matrice]}`}>{LIBELLES_MATRICE[jeu.matrice]}</span>
}

const TYPES: TypeJeu[] = ['labo', 'fiches', 'historique', 'logs', 'points', 'chromato', 'livrable', 'autre']

/**
 * One dataset of the dossier: what it was recognised as, its date and its
 * campaign, what to check — each correctable in place, saved at once.
 */
export default function LigneJeu({ jeu, campagnes, campagneCalculee }: { jeu: JeuDonnees; campagnes: string[]; campagneCalculee: string | null }) {
  const [ouvert, setOuvert] = useState(false)
  const [erreur, setErreur] = useState<string | null>(null)
  const changer = (m: Partial<JeuDonnees>) => {
    setErreur(null)
    modifierJeu(jeu.id, m).catch((e) => setErreur(`Enregistrement impossible : ${(e as Error).message}`))
  }
  const valeurCampagne = jeu.campagne ?? ''
  const options = [...new Set([...campagnes, ...(jeu.campagne && jeu.campagne !== SITE ? [jeu.campagne] : [])])].sort((a, b) => b.localeCompare(a))
  const aVerifier = jeu.aVerifier.length > 0
  const { ref } = useContexteDossier()
  const associations = aDesEchantillons(jeu) && ref.length ? jeu.ouvrages.map((e) => ({ echantillon: e, auto: associer(e, jeu.matrice, ref), choisi: jeu.associations?.[e] })) : []
  const sansPoint = associations.filter((a) => (a.choisi === undefined ? !a.auto : false)).length
  const resumeAssociations = associations.length
    ? `${associations.length - sansPoint} échantillon${associations.length - sansPoint > 1 ? 's' : ''} associé${associations.length - sansPoint > 1 ? 's' : ''} à un ouvrage${sansPoint ? `, ${sansPoint} sans ouvrage` : ''}`
    : ''
  return (
    <li className={`dos-jeu${aVerifier ? ' dos-jeu--averifier' : ''}`}>
      <div className="dos-jeu__ligne">
        <PastilleMatrice jeu={jeu} />
        <div className="dos-jeu__texte">
          <span className="dos-jeu__nom">{jeu.fichier}</span>
          <span className="dos-jeu__detail">
            {LIBELLES_TYPE[jeu.type]}
            {jeu.resume ? ` · ${jeu.resume}` : ''}
            {jeu.date ? ` · ${formatDate(jeu.date)}${jeu.dateFin && jeu.dateFin !== jeu.date ? ` → ${formatDate(jeu.dateFin)}` : ''} (${LIBELLES_ORIGINE_DATE[jeu.origineDate]})` : ''}
          </span>
          {resumeAssociations && <span className={`dos-jeu__detail${sansPoint ? ' dos-jeu__detail--alerte' : ''}`}>{resumeAssociations}</span>}
        </div>
        <button type="button" className="dos-lien" aria-expanded={ouvert} onClick={() => setOuvert((o) => !o)}>
          {ouvert ? 'Fermer' : 'Modifier'}
        </button>
      </div>
      {aVerifier && (
        <div className="dos-averifier">
          <ul>
            {jeu.aVerifier.map((a) => (
              <li key={a}>{a}</li>
            ))}
          </ul>
          <button type="button" className="btn btn--petit btn--ghost" onClick={() => changer({ aVerifier: [] })}>
            C'est vérifié
          </button>
        </div>
      )}
      {ouvert && (
        <div className="dos-jeu__edition">
          <label className="champ">
            Type
            <select value={jeu.type} onChange={(e) => changer({ type: e.target.value as TypeJeu })}>
              {TYPES.map((t) => (
                <option key={t} value={t}>
                  {LIBELLES_TYPE[t]}
                </option>
              ))}
            </select>
          </label>
          <label className="champ">
            Matrice
            <select value={jeu.matrice ?? ''} onChange={(e) => changer({ matrice: (e.target.value || null) as Matrice | null })}>
              <option value="">—</option>
              {MATRICES.map((m) => (
                <option key={m} value={m}>
                  {LIBELLES_MATRICE[m]}
                </option>
              ))}
            </select>
          </label>
          <label className="champ">
            Date de prélèvement
            <input type="date" value={jeu.date} onChange={(e) => changer({ date: e.target.value, dateFin: e.target.value, origineDate: e.target.value ? 'saisie' : '' })} />
          </label>
          <label className="champ">
            Rangé dans
            <select value={valeurCampagne} onChange={(e) => changer({ campagne: e.target.value || null })}>
              <option value="">
                Selon la date{campagneCalculee && !jeu.campagne ? ` (${libelleCampagne(campagneCalculee)})` : ''}
              </option>
              {options.map((c) => (
                <option key={c} value={c}>
                  {libelleCampagne(c)}
                </option>
              ))}
              <option value={SITE}>Données du site (sans campagne)</option>
            </select>
          </label>
          <label className="champ">
            Autre mois
            <input type="month" value={jeu.campagne && jeu.campagne !== SITE ? jeu.campagne : jeu.date ? moisDe(jeu.date) : ''} onChange={(e) => e.target.value && changer({ campagne: e.target.value })} />
          </label>
          {associations.length > 0 && (
            <div className="dos-associations">
              <span className="dos-associations__titre">Échantillons du laboratoire et ouvrages</span>
              <ul>
                {associations.map((a) => {
                  const point = a.choisi !== undefined ? a.choisi || null : (a.auto?.point ?? null)
                  const prof = point ? profondeurDe(a.echantillon, point) : null
                  return (
                    <li key={a.echantillon}>
                      <span className="dos-associations__ech">{a.echantillon}</span>
                      <span aria-hidden="true">→</span>
                      <strong className={point ? undefined : 'dos-erreur'}>{point ?? 'aucun ouvrage'}</strong>
                      {prof && <span className="dos-pastille dos-pastille--site">à {libelleProfondeur(prof)}</span>}
                      <span className="dos-note">{a.choisi !== undefined ? 'choisi' : a.auto ? (a.auto.sur ? 'automatique' : 'automatique, à vérifier') : ''}</span>
                      <ChoixPoint echantillon={a.echantillon} jeux={[jeu]} points={ref} matrice={jeu.matrice} valeur={a.choisi} invite={(a.auto ? 'Changer d’ouvrage…' : 'Associer à…')} compact />
                    </li>
                  )
                })}
              </ul>
            </div>
          )}
          <div className="dos-jeu__pied">
            <span>
              Ajouté {quand(jeu.ajoute.le)} par {jeu.ajoute.par || '?'}
              {jeu.modifie.le !== jeu.ajoute.le ? `, modifié ${quand(jeu.modifie.le)} par ${jeu.modifie.par || '?'}` : ''}
            </span>
            <button
              type="button"
              className="dos-lien dos-lien--danger"
              onClick={() => {
                retirerJeu(jeu).catch((e) => setErreur((e as Error).message))
              }}
            >
              Mettre à la corbeille
            </button>
          </div>
        </div>
      )}
      {erreur && <p className="alerte">{erreur}</p>}
    </li>
  )
}
