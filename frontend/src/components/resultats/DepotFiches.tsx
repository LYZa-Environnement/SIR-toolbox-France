import { useRef, useState } from 'react'
import type { Matrice } from '../../lib/resultats/guides'

/** Drop zone for the sampling sheets of the campaign (soil gas or groundwater). */
export default function DepotFiches({
  matrice,
  chargement,
  noms,
  resume,
  erreur,
  onFichiers,
  onRetirer,
}: {
  matrice: Matrice
  chargement: boolean
  noms: string[]
  resume: string | null | undefined
  erreur: string | null
  onFichiers: (f: File[]) => void
  onRetirer: () => void
}) {
  const input = useRef<HTMLInputElement>(null)
  const [survol, setSurvol] = useState(false)
  return (
    <div
      className={`depot depot--fiches${survol ? ' depot--survol' : ''}`}
      onDragOver={(e) => {
        e.preventDefault()
        setSurvol(true)
      }}
      onDragLeave={() => setSurvol(false)}
      onDrop={(e) => {
        e.preventDefault()
        setSurvol(false)
        onFichiers([...e.dataTransfer.files])
      }}
    >
      <input
        ref={input}
        type="file"
        multiple
        accept=".xlsx,.xlsm,.xls"
        style={{ display: 'none' }}
        onChange={(e) => {
          onFichiers([...(e.target.files ?? [])])
          e.target.value = ''
        }}
      />
      <p style={{ margin: 0, fontWeight: 600 }}>{chargement ? 'Lecture des fiches…' : 'Fiches de prélèvement (facultatif)'}</p>
      <p style={{ margin: '0.25rem 0 0.75rem', fontSize: '0.88rem', color: 'var(--color-muted)' }}>
        {matrice === 'air'
          ? 'Le classeur des fiches de gaz du sol (une fiche par onglet) : durées et débits de prélèvement, et qualité du gaz capté (O₂, CO₂, H₂S, LIE, PID).'
          : 'Le classeur des fiches de prélèvement (une fiche par onglet) : conditions physico-chimiques de la nappe, qualité des purges, atténuation naturelle.'}
      </p>
      {noms.length > 0 && (
        <p style={{ margin: '0 0 0.75rem', fontSize: '0.88rem' }}>
          <strong>{noms.join(', ')}</strong>
          {resume ? ` — ${resume}` : ''}
        </p>
      )}
      <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
        <button type="button" className="btn btn--petit" onClick={() => input.current?.click()} disabled={chargement}>
          {noms.length ? 'Ajouter des fiches' : 'Choisir les fiches'}
        </button>
        {noms.length > 0 && (
          <button type="button" className="btn btn--petit btn--ghost" onClick={onRetirer}>
            Retirer les fiches
          </button>
        )}
      </div>
      {erreur && (
        <p role="alert" className="alerte">
          {erreur}
        </p>
      )}
    </div>
  )
}
