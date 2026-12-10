import type { TeinteVolet } from './Volet'

/** One Excel file of the export section. */
export default function FichierExport({
  teinte,
  titre,
  nom,
  description,
  enCours,
  desactive,
  onTelecharger,
}: {
  teinte: TeinteVolet
  titre: string
  nom: string
  description: string
  enCours: boolean
  desactive: boolean
  onTelecharger: () => void
}) {
  return (
    <div className={`fichier-export volet--${teinte}`}>
      <strong>{titre}</strong>
      <span className="fichier-export__nom">{nom}</span>
      <p>{description}</p>
      <button type="button" className="btn btn--petit" onClick={onTelecharger} disabled={desactive}>
        {enCours ? 'Préparation…' : 'Télécharger'}
      </button>
    </div>
  )
}
