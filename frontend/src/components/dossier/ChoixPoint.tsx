import { useState } from 'react'
import { FAMILLES_ATTENDUES, LIBELLES_FAMILLE, type PointRef } from '../../lib/dossier/association'
import type { JeuDonnees, Matrice } from '../../lib/dossier/donnees'
import { modifierJeu } from '../../lib/dossier/inventaire'

const AUTO = '\u0000auto'

/**
 * Which point a lab sample belongs to, chosen in a list: the suggestions
 * first, then the points of the kind the matrix calls for, then the others;
 * or "no point" (blank, duplicate). Saved on every dataset holding the sample.
 */
export default function ChoixPoint({
  echantillon,
  jeux,
  points: ref,
  matrice,
  suggestions = [],
  valeur,
  compact = false,
}: {
  echantillon: string
  jeux: JeuDonnees[]
  points: PointRef[]
  matrice: Matrice | null
  suggestions?: string[]
  /** Current choice: a point, '' for none, undefined when automatic. */
  valeur?: string
  compact?: boolean
}) {
  const [erreur, setErreur] = useState<string | null>(null)
  const attendues = matrice ? FAMILLES_ATTENDUES[matrice] : []
  const tri = (a: PointRef, b: PointRef) => a.nom.localeCompare(b.nom, 'fr', { numeric: true })
  const bons = ref.filter((p) => attendues.includes(p.famille) && !suggestions.includes(p.nom)).sort(tri)
  const autres = ref.filter((p) => !attendues.includes(p.famille) && !suggestions.includes(p.nom)).sort(tri)
  async function choisir(v: string) {
    setErreur(null)
    try {
      for (const j of jeux) {
        const associations = { ...j.associations }
        if (v === AUTO) delete associations[echantillon]
        else associations[echantillon] = v
        await modifierJeu(j.id, { associations })
      }
    } catch (e) {
      setErreur((e as Error).message)
    }
  }
  const libelle = (p: PointRef) => `${p.nom} — ${LIBELLES_FAMILLE[p.famille] ?? 'point'}`
  return (
    <span className={`dos-choix-point${compact ? ' dos-choix-point--compact' : ''}`}>
      <select aria-label={`Point de l'échantillon ${echantillon}`} value={valeur === undefined ? AUTO : valeur} onChange={(e) => void choisir(e.target.value)}>
        <option value={AUTO}>{valeur === undefined ? 'Associer à…' : 'Association automatique'}</option>
        {suggestions.length > 0 && (
          <optgroup label="Suggestions">
            {suggestions.map((n) => {
              const p = ref.find((x) => x.nom === n)
              return (
                <option key={n} value={n}>
                  {p ? libelle(p) : n}
                </option>
              )
            })}
          </optgroup>
        )}
        {bons.length > 0 && (
          <optgroup label={matrice ? 'Points de ce type' : 'Points'}>
            {bons.map((p) => (
              <option key={p.nom} value={p.nom}>
                {libelle(p)}
              </option>
            ))}
          </optgroup>
        )}
        {autres.length > 0 && (
          <optgroup label="Autres points">
            {autres.map((p) => (
              <option key={p.nom} value={p.nom}>
                {libelle(p)}
              </option>
            ))}
          </optgroup>
        )}
        <option value="">Aucun point (blanc, doublon, contrôle)</option>
      </select>
      {erreur && <span className="dos-erreur"> {erreur}</span>}
    </span>
  )
}
