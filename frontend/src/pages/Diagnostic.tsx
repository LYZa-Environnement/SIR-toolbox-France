import { useState } from 'react'
import { journalEnregistre, rapport, type Journal } from '../lib/diagnostic'

/** What the last opening of the 3D model did, step by step: to send after a freeze. */
export default function Diagnostic() {
  const [journal] = useState<Journal | null>(journalEnregistre)
  const [copie, setCopie] = useState(false)
  const texte = journal ? rapport(journal) : ''
  const derniere = journal?.entrees.filter((e) => e.type !== 'pouls').at(-1)
  const pouls = journal?.entrees.at(-1)
  const ouverts = journal ? enCoursALaFin(journal) : []
  const blocages = journal?.entrees.filter((e) => e.type === 'blocage') ?? []
  const pire = blocages.reduce<(typeof blocages)[number] | null>((m, e) => (!m || (e.duree ?? 0) > (m.duree ?? 0) ? e : m), null)

  async function copier() {
    try {
      await navigator.clipboard.writeText(texte)
      setCopie(true)
    } catch {
      setCopie(false)
    }
  }

  return (
    <section className="section">
      <div className="container">
        <p className="eyebrow">Diagnostic</p>
        <h1 style={{ maxWidth: '22ch' }}>Ce qu’a fait le modèle 3D</h1>
        <p className="lede">
          Le journal de la dernière ouverture du modèle 3D, enregistré au fur et à mesure : même si l’onglet s’est bloqué, il montre où. Copiez le rapport et envoyez-le.
        </p>
        {!journal ? (
          <p>Aucun journal : ouvrez le modèle 3D, puis revenez ici.</p>
        ) : (
          <>
            <ul>
              <li>
                Ouvert le {new Date(journal.debut).toLocaleString('fr-FR')}, dernier signe de vie à {((pouls?.t ?? 0) / 1000).toFixed(1)} s.
              </li>
              {ouverts.length > 0 && <li>Étape commencée et jamais terminée : <strong>{ouverts.join(' › ')}</strong>.</li>}
              {derniere && <li>Dernière étape notée : {derniere.nom}{derniere.duree !== undefined ? ` (${derniere.duree} ms)` : ''}.</li>}
              {pire && <li>Plus long blocage : {(pire.duree! / 1000).toFixed(1)} s pendant « {pire.nom} ».</li>}
            </ul>
            <p>
              <button type="button" className="btn" onClick={copier}>
                Copier le rapport
              </button>{' '}
              {copie && <span role="status">Copié.</span>}
            </p>
            <pre style={{ whiteSpace: 'pre-wrap', fontSize: '0.8rem', maxHeight: '60vh', overflow: 'auto', background: 'var(--color-section)', padding: '1rem' }}>{texte}</pre>
          </>
        )}
      </div>
    </section>
  )
}

/** Steps begun and not ended (where a freeze happened). */
function enCoursALaFin(j: Journal): string[] {
  const pile: string[] = []
  for (const e of j.entrees) {
    if (e.type === 'debut') pile.push(e.nom)
    else if (e.type === 'fin' || e.type === 'erreur') {
      const i = pile.lastIndexOf(e.nom)
      if (i >= 0) pile.splice(i, 1)
    }
  }
  return pile
}
