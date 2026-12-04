import { useState } from 'react'
import { CLASSES_PANACHE3D, LIBELLES_CAUSE_3D, type CauseDiagnostic3D, type DiagnosticPoint3D, type Panache3D } from '../../lib/modele3d/panache3d'
import { fr } from '../../lib/modele3d/format'

const STATUT_BLOC = { classe: 'classe', 'au-dessus-nappe': 'au-dessus de la nappe', 'sous-base': 'sous la base', 'sous-dixieme': 'sous le dixième' } as const

/** Causes that are expected (nothing to fix), listed apart from the ones to look into. */
const NORMALES: CauseDiagnostic3D[] = ['represente', 'non-quantifie', 'sous-seuil']

const classe = (n: number) => (n ? `${n} · ${CLASSES_PANACHE3D.find((c) => c.niveau === n)?.nom ?? ''}` : 'aucune')

/**
 * Each sample of the plume in depth against the blocks of its column: whether the plume shows it
 * at its own class, and the first reason it does not (outside the grid or the site, above the
 * water table, below the model's base, smoothed by the interpolation).
 */
export default function DiagnosticPanache3D({ p, unite }: { p: Panache3D; unite: string }) {
  const diag = p.diagnostic ?? []
  const [copie, setCopie] = useState(false)
  const [tous, setTous] = useState(false)
  if (!diag.length) return null
  const aVoir = diag.filter((d) => !NORMALES.includes(d.cause))
  const parCause = new Map<CauseDiagnostic3D, number>()
  for (const d of diag) parCause.set(d.cause, (parCause.get(d.cause) ?? 0) + 1)
  const lignes = tous ? diag : aVoir
  const profondeur = (d: DiagnosticPoint3D) => (Math.abs(d.profHaut - d.profBas) < 0.01 ? `${fr(d.profHaut)} m` : `${fr(d.profHaut)}–${fr(d.profBas)} m`)
  const texte = [
    `Diagnostic du panache en volume — valeur ${fr(p.seuil)} ${unite}`,
    ['Prélèvement', 'Profondeur (m)', 'Mesure', 'Classe mesurée', 'Classe des blocs', 'Estimation des blocs', 'Nappe (m)', 'Base (m)', 'Fond de la grille (m)', 'Verdict', 'Explication'].join('\t'),
    ...diag.map((d) =>
      [d.nom, profondeur(d), `${d.inferieur ? '< ' : ''}${fr(d.valeur)}`, d.classeMesure, d.classeBlocs, fr(d.estimation), fr(d.nappe), fr(d.fond), fr(d.fondGrille), LIBELLES_CAUSE_3D[d.cause], d.explication].join('\t'),
    ),
  ].join('\n')
  return (
    <details className="sous-volet" open={aVoir.length > 0}>
      <summary>
        Diagnostic : chaque prélèvement dans les blocs du panache ({aVoir.length ? `${aVoir.length} non représenté${aVoir.length > 1 ? 's' : ''} à sa classe` : 'tous représentés'})
      </summary>
      <p className="st-note">
        Pour chaque prélèvement, les blocs de sa colonne sur l’intervalle prélevé, passés aux mêmes tests que le panache : grille et emprise du modèle, zone saturée (nappe
        interpolée de la campagne, base du modèle), dixième de la valeur, puis la classe estimée comparée à la classe mesurée.
      </p>
      <p className="st-note">{[...parCause.entries()].map(([c, n]) => `${n} ${LIBELLES_CAUSE_3D[c]}`).join(' · ')}</p>
      <label className="st-coche">
        <input type="checkbox" checked={tous} onChange={(e) => setTous(e.target.checked)} /> Afficher aussi les prélèvements représentés, non quantifiés ou sous le dixième de la valeur
      </label>
      {lignes.length ? (
        <table className="tableau">
          <thead>
            <tr>
              <th>Prélèvement</th>
              <th>Profondeur</th>
              <th>Mesure ({unite})</th>
              <th>Classe mesurée / des blocs</th>
              <th>Au droit de l’ouvrage (m sous le sol)</th>
              <th>Verdict</th>
            </tr>
          </thead>
          <tbody>
            {lignes.map((d) => (
              <tr key={d.index}>
                <td>{d.nom}</td>
                <td>{profondeur(d)}</td>
                <td>
                  {d.inferieur ? '< ' : ''}
                  {fr(d.valeur)}
                  {d.estimation !== null && <small> (estimé : {fr(d.estimation)})</small>}
                </td>
                <td>
                  {classe(d.classeMesure)} / {classe(d.classeBlocs)}
                </td>
                <td>
                  nappe {fr(d.nappe)} · base {fr(d.fond)} · fond de la grille {fr(d.fondGrille)}
                  {d.blocs.length > 0 && (
                    <details>
                      <summary>{d.blocs.length} bloc{d.blocs.length > 1 ? 's' : ''}</summary>
                      <ul>
                        {d.blocs.map((b) => (
                          <li key={b.k}>
                            à {fr(b.prof)} m : {STATUT_BLOC[b.statut]}
                            {b.statut === 'classe' ? ` ${b.classe}` : ''}
                            {b.estimation !== null ? ` (estimé ${fr(b.estimation)} ${unite})` : ''}
                          </li>
                        ))}
                      </ul>
                    </details>
                  )}
                </td>
                <td>
                  <strong className={NORMALES.includes(d.cause) ? undefined : 'm3d-alerte'}>{LIBELLES_CAUSE_3D[d.cause]}</strong> : {d.explication}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="st-note">Chaque prélèvement au-dessus du dixième de la valeur est représenté dans les blocs à sa profondeur, à sa classe.</p>
      )}
      <p className="st-note">
        Le haut de la nappe est la surface interpolée des niveaux d’eau de la campagne ; la base du modèle suit les forages les plus profonds ; la grille de blocs descend
        jusqu’au fond du forage ou du prélèvement le plus profond, et la zone saturée au moins jusqu’aux prélèvements voisins. Un bloc est estimé en son centre, pas au point prélevé : une mesure isolée entre des ouvrages plus faibles y est
        atténuée.
      </p>
      <p>
        <button
          type="button"
          className="btn btn--petit btn--ghost"
          onClick={() =>
            navigator.clipboard.writeText(texte).then(
              () => setCopie(true),
              () => setCopie(false),
            )
          }
        >
          Copier le diagnostic
        </button>{' '}
        {copie && <span role="status">Copié.</span>}
      </p>
    </details>
  )
}
