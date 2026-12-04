import { Link } from 'react-router-dom'
import { COULEURS_ETAT, LIBELLES_ZONAGE, PROCESSUS, type ModeZonage, type Recoupement, type ZonesNappe } from '../../lib/modele3d/conditions'
import { fr } from '../../lib/modele3d/format'
import { LIBELLES_ETAT } from '../../lib/nappe/synthese'
import type { ParamId, Valeur } from '../../lib/nappe/parametres'

const COLONNES: [ParamId, string, string][] = [
  ['od', 'O₂', 'mg/l'],
  ['orp', 'Redox', 'mV Ag/AgCl'],
  ['ph', 'pH', ''],
  ['ce', 'Conductivité', 'µS/cm'],
  ['nitrate', 'NO₃', 'mg/l'],
  ['mn', 'Mn', 'mg/l'],
  ['fe2', 'Fe', 'mg/l'],
  ['sulfate', 'SO₄', 'mg/l'],
  ['methane', 'CH₄', 'mg/l'],
]

const valeur = (v: Valeur | undefined) => (v ? `${v.inferieur ? '< ' : ''}${fr(v.valeur)}` : '–')
const m2 = (x: number) => `${Math.round(x).toLocaleString('fr-FR')} m²`

/**
 * Groundwater conditions of a campaign on the model: the zones on the water
 * table, the plume laid on them, the conditions of each well.
 */
export default function Conditions(p: {
  zones: ZonesNappe
  lecture: string[]
  recoupement: Recoupement | null
  /** Compound whose plume is laid on the zones. */
  compose: string | null
  date: string
  /** The campaign of analyses is not the date shown (water levels only). */
  autreDate: boolean
  colorer: boolean
  surColorer: (v: boolean) => void
  surMode: (m: ModeZonage) => void
}) {
  const z = p.zones
  const total = z.zones.reduce((s, x) => s + x.aire, 0)
  const sansGeochimie = !z.ouvrages.some((o) => o.geochimie)
  return (
    <div className="m3d-conditions">
      {p.autreDate && <p className="st-note">La date affichée n’a que des niveaux d’eau : conditions de la campagne d’analyses du {p.date}.</p>}
      <div className="m3d-conditions__choix" role="radiogroup" aria-label="Zonage">
        {(Object.keys(LIBELLES_ZONAGE) as ModeZonage[]).map((m) => (
          <label key={m} className="st-coche">
            <input type="radio" name="m3d-zonage" checked={z.mode === m} onChange={() => p.surMode(m)} /> {LIBELLES_ZONAGE[m]}
          </label>
        ))}
        <label className="st-coche">
          <input type="checkbox" checked={p.colorer} onChange={(e) => p.surColorer(e.target.checked)} /> Colorer la nappe selon ces zones
          {p.compose ? `, limite du panache de ${p.compose} en rouge` : ''}
        </label>
      </div>
      {z.mode === 'processus' && sansGeochimie && (
        <p className="st-note">
          Pas de nitrates, manganèse, fer ni sulfates à cette campagne : le processus redox n’est identifiable qu’avec eux. Le zonage par l’état physico-chimique
          (terrain seul) est plus parlant ici.
        </p>
      )}
      {p.lecture.length > 0 && (
        <ul className="m3d-conditions__lecture">
          {p.lecture.map((s, i) => (
            <li key={i}>{s}</li>
          ))}
        </ul>
      )}
      <table className="tableau">
        <thead>
          <tr>
            <th>Zone</th>
            <th>Surface</th>
            <th>Part</th>
            <th>Ouvrages</th>
            {p.recoupement && <th>Panache de {p.compose} au-dessus de la valeur</th>}
          </tr>
        </thead>
        <tbody>
          {z.zones.map((x, k) => (
            <tr key={x.id}>
              <th scope="row">
                <span className="m3d-pastille" style={{ background: x.couleur }} aria-hidden="true" />
                {x.libelle}
              </th>
              <td>{m2(x.aire)}</td>
              <td>{total ? `${Math.round((100 * x.aire) / total)} %` : '–'}</td>
              <td>{x.ouvrages.join(', ') || '–'}</td>
              {p.recoupement && <td>{p.recoupement.parZone[k] ? `${m2(p.recoupement.parZone[k])} (${Math.round((100 * p.recoupement.parZone[k]) / (p.recoupement.aire || 1))} %)` : '–'}</td>}
            </tr>
          ))}
        </tbody>
      </table>
      <div className="tableau-defile">
        <table className="tableau">
          <caption>Conditions de chaque ouvrage</caption>
          <thead>
            <tr>
              <th>Ouvrage</th>
              {COLONNES.map(([id, nom, unite]) => (
                <th key={id}>
                  {nom}
                  {unite && <small> ({unite})</small>}
                </th>
              ))}
              <th>État physico-chimique</th>
              <th>Processus redox (USGS)</th>
            </tr>
          </thead>
          <tbody>
            {z.ouvrages.map((o) => (
              <tr key={o.cle}>
                <th scope="row">{o.nom}</th>
                {COLONNES.map(([id]) => (
                  <td key={id} title={o.table[id]?.source}>
                    {valeur(o.table[id])}
                  </td>
                ))}
                <td title={o.motifEtat}>
                  <span className="m3d-pastille" style={{ background: COULEURS_ETAT[o.etat] }} aria-hidden="true" />
                  {LIBELLES_ETAT[o.etat]}
                </td>
                <td title={`${o.redox.detail}${o.redox.manquants.length ? ` · manque : ${o.redox.manquants.join(', ')}` : ''}`}>
                  <span className="m3d-pastille" style={{ background: PROCESSUS[o.processus].couleur }} aria-hidden="true" />
                  {o.redox.categorie} · {o.redox.processus}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {z.notes.length > 0 && (
        <ul className="st-note">
          {z.notes.map((n, i) => (
            <li key={i}>{n}</li>
          ))}
        </ul>
      )}
      <p className="st-note">
        Paramètres de terrain en fin de purge (fiches de prélèvement), indicateurs redox du laboratoire (fer : ferreux, sinon dissous, sinon total), lus comme dans{' '}
        <Link to="/resultats-labo">Conditions de la nappe</Link>. État physico-chimique : oxygène dissous et redox (contre Ag/AgCl) interpolés chacun entre les ouvrages
        ({'<'} 0,5 mg/l anoxique, {'<'} −100 mV réducteur, seuils USEPA 1998), puis classés en chaque point de la nappe (là où les deux valeurs interpolées se contredisent, l’état de l’ouvrage le plus proche). Processus redox dominant : McMahon et Chapelle
        (2008), classeur USGS de Jurgens et al. (2009) ; une catégorie ne s’interpole pas, chaque point prend celle de l’ouvrage le plus proche. Zones tracées entre les
        ouvrages et jusqu’à la portée de l’interpolation au-delà, comme le panache.
      </p>
    </div>
  )
}
