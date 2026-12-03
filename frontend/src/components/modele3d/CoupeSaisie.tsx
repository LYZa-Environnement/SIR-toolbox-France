import { CLASSES_LITHO } from '../../lib/modele3d/lithologie'
import { couchesDuTexte, nombreSaisi as nombre, type CoucheTexte } from '../../lib/modele3d/modele'

const NATURES = Object.values(CLASSES_LITHO)
  .filter((c) => c.id !== 'autre')
  .map((c) => c.libelle)

/**
 * The site's geological section, typed in a few rows: nature, top and
 * bottom below ground. Given to every point without a log, from its own
 * ground level.
 */
export default function CoupeSaisie(p: { couches: CoucheTexte[]; surCouches: (c: CoucheTexte[]) => void; appliquee: number; logs: number }) {
  const changer = (i: number, champ: keyof CoucheTexte, v: string) => p.surCouches(p.couches.map((c, k) => (k === i ? { ...c, [champ]: v } : c)))
  const ajouter = () => {
    // The new layer starts where the last one ends.
    const fin = p.couches.length ? p.couches[p.couches.length - 1].a : '0'
    p.surCouches([...p.couches, { nature: '', de: fin, a: '' }])
  }
  const invalides = p.couches.filter((c) => {
    const de = nombre(c.de)
    const a = nombre(c.a)
    return (c.nature.trim() || c.de || c.a) && !(c.nature.trim() && de >= 0 && a > de)
  }).length
  return (
    <details className="sous-volet m3d-coupe" open={p.couches.length > 0 || p.logs === 0}>
      <summary>Couches géologiques saisies ({couchesDuTexte(p.couches).length})</summary>
      <p className="st-note">
        Coupe simple du site, profondeurs sous le sol. Elle est donnée aux points sans log ({p.couches.length && p.appliquee ? `${p.appliquee} point${p.appliquee > 1 ? 's' : ''}` : p.couches.length ? 'aucun ici, tous ont un log' : 'aucun pour l’instant'}) ; un
        forage avec son log garde le sien.
      </p>
      {p.couches.length > 0 && (
        <table className="tableau m3d-coupe__table">
          <thead>
            <tr>
              <th>Nature</th>
              <th>De (m)</th>
              <th>À (m)</th>
              <th aria-label="Retirer" />
            </tr>
          </thead>
          <tbody>
            {p.couches.map((c, i) => (
              <tr key={i}>
                <td>
                  <input value={c.nature} onChange={(e) => changer(i, 'nature', e.target.value)} list="m3d-natures" placeholder="ex. Sable" aria-label={`Nature de la couche ${i + 1}`} style={{ width: '100%', minWidth: '7rem' }} />
                </td>
                <td>
                  <input value={c.de} onChange={(e) => changer(i, 'de', e.target.value)} inputMode="decimal" aria-label={`Toit de la couche ${i + 1} (m)`} style={{ width: '4rem' }} />
                </td>
                <td>
                  <input value={c.a} onChange={(e) => changer(i, 'a', e.target.value)} inputMode="decimal" aria-label={`Base de la couche ${i + 1} (m)`} style={{ width: '4rem' }} />
                </td>
                <td>
                  <button type="button" className="btn btn--petit btn--ghost" onClick={() => p.surCouches(p.couches.filter((_, k) => k !== i))} aria-label={`Retirer la couche ${i + 1}`}>
                    ×
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <datalist id="m3d-natures">
        {NATURES.map((n) => (
          <option key={n} value={n} />
        ))}
      </datalist>
      <button type="button" className="btn btn--petit" onClick={ajouter} style={{ marginTop: '0.4rem' }}>
        Ajouter une couche
      </button>
      {invalides > 0 && <p className="st-note">{invalides} couche{invalides > 1 ? 's' : ''} incomplète{invalides > 1 ? 's' : ''} (nature, et base plus profonde que le toit) : non prise{invalides > 1 ? 's' : ''} en compte.</p>}
      {p.couches.length > 0 && (
        <p className="st-note">
          La nature est lue comme dans les logs : « Argile sableuse » est une argile (couleur et perméabilité). Sans aucun log, chaque couche saisie est une formation ; avec des logs, les
          couches sont regroupées avec eux par nature.
</p>
      )}
    </details>
  )
}
