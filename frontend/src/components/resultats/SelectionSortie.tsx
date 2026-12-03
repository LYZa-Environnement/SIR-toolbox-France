import { useMemo, useState } from 'react'
import { LIBELLES_POSITION, type Position } from '../../lib/resultats/expert/amontAval'
import { FILTRES_VIDES, filtrer, filtresActifs, parOuvrage, type EchantillonSortie, type Filtres } from '../../lib/resultats/selection'

const fr = (v: number) => v.toLocaleString('fr-FR', { maximumFractionDigits: 2 })
const dateFr = (d: string) => (d ? d.split('-').reverse().join('/') : 'sans date')
const pluriel = (n: number, mot: string) => `${n} ${mot}${n > 1 ? 's' : ''}`

/**
 * The wells and samples to put in the exported tables: ticked by well or by
 * sample, with filters to find them (name, kind of well, depth, date,
 * controls, exceedances, position) and actions on what the filters show.
 */
export default function SelectionSortie({
  echantillons,
  horsSortie,
  onHorsSortie,
  avecPositions,
  avecDepassements,
}: {
  echantillons: EchantillonSortie[]
  horsSortie: Record<string, boolean>
  onHorsSortie: (h: Record<string, boolean>) => void
  avecPositions: boolean
  avecDepassements: boolean
}) {
  const [f, setF] = useState<Filtres>(FILTRES_VIDES)
  const regler = <K extends keyof Filtres>(k: K, v: Filtres[K]) => setF((x) => ({ ...x, [k]: v }))
  const basculerDans = <T,>(liste: T[], v: T) => (liste.includes(v) ? liste.filter((x) => x !== v) : [...liste, v])

  const types = useMemo(() => [...new Set(echantillons.map((e) => e.type).filter(Boolean))].sort(), [echantillons])
  const dates = useMemo(() => [...new Set(echantillons.map((e) => e.date))].sort(), [echantillons])
  const positions = useMemo(() => [...new Set(echantillons.map((e) => e.position).filter((p): p is Position => !!p))], [echantillons])
  const aDesProfondeurs = echantillons.some((e) => e.profondeur)
  const aDesControles = echantillons.some((e) => e.controle)

  const visibles = useMemo(() => filtrer(echantillons, f), [echantillons, f])
  const groupes = useMemo(() => parOuvrage(visibles), [visibles])
  const nSortis = echantillons.filter((e) => !horsSortie[e.cle]).length
  const nOuvragesSortis = new Set(echantillons.filter((e) => !horsSortie[e.cle]).map((e) => e.ouvrage)).size
  const nOuvrages = new Set(echantillons.map((e) => e.ouvrage)).size

  const mettre = (noms: string[], dedans: boolean) => {
    const suite = { ...horsSortie }
    for (const n of noms) {
      if (dedans) delete suite[n]
      else suite[n] = true
    }
    onHorsSortie(suite)
  }
  const nomsVisibles = visibles.map((e) => e.cle)
  const garderVisibles = () => {
    const garder = new Set(nomsVisibles)
    onHorsSortie(Object.fromEntries(echantillons.filter((e) => !garder.has(e.cle)).map((e) => [e.cle, true])))
  }

  return (
    <div className="card selection-sortie">
      <div className="selection-sortie__entete">
        <strong>Ouvrages et échantillons à sortir</strong>
        <span className={`badge ${nSortis < echantillons.length ? 'badge--moderee' : 'badge--faible'}`}>
          {pluriel(nSortis, 'échantillon')} sur {echantillons.length} · {pluriel(nOuvragesSortis, 'ouvrage')} sur {nOuvrages}
        </span>
      </div>
      <p className="selection-sortie__aide">Cochez ce qui va dans les tableaux exportés (tableau des résultats et export expert). Les filtres aident à trouver les échantillons ; les boutons agissent sur ceux qu’ils affichent.</p>

      <div className="selection-sortie__filtres">
        <label className="champ">
          Rechercher
          <input type="search" value={f.texte} placeholder="Nom d’ouvrage ou d’échantillon" onChange={(e) => regler('texte', e.target.value)} />
        </label>
        {aDesProfondeurs && (
          <fieldset className="selection-sortie__plage">
            <legend>Profondeur de prélèvement (m)</legend>
            <input
              inputMode="decimal"
              aria-label="Profondeur minimale"
              placeholder="de"
              value={f.profMin ?? ''}
              onChange={(e) => regler('profMin', e.target.value.trim() === '' ? null : Number(e.target.value.replace(',', '.')) || 0)}
            />
            <input
              inputMode="decimal"
              aria-label="Profondeur maximale"
              placeholder="à"
              value={f.profMax ?? ''}
              onChange={(e) => regler('profMax', e.target.value.trim() === '' ? null : Number(e.target.value.replace(',', '.')) || 0)}
            />
            <label className="st-coche">
              <input type="checkbox" checked={f.sansProfondeur} onChange={(e) => regler('sansProfondeur', e.target.checked)} /> garder ceux sans profondeur
            </label>
          </fieldset>
        )}
      </div>

      {dates.length > 1 && (
        <div className="selection-sortie__segment" role="group" aria-label="Dates de prélèvement">
          <span>Date</span>
          {dates.map((d) => (
            <button key={d || 'sans'} type="button" className={`st-puce${f.dates.includes(d) ? ' st-puce--actif' : ''}`} aria-pressed={f.dates.includes(d)} onClick={() => regler('dates', basculerDans(f.dates, d))}>
              {dateFr(d)} <small>({echantillons.filter((e) => e.date === d).length})</small>
            </button>
          ))}
        </div>
      )}
      {types.length > 1 && (
        <div className="selection-sortie__segment" role="group" aria-label="Types d’ouvrages">
          <span>Ouvrages</span>
          {types.map((t) => (
            <button key={t} type="button" className={`st-puce${f.types.includes(t) ? ' st-puce--actif' : ''}`} aria-pressed={f.types.includes(t)} onClick={() => regler('types', basculerDans(f.types, t))}>
              {t} <small>({new Set(echantillons.filter((e) => e.type === t).map((e) => e.ouvrage)).size})</small>
            </button>
          ))}
        </div>
      )}
      {avecPositions && positions.length > 0 && (
        <div className="selection-sortie__segment" role="group" aria-label="Positions hydrauliques">
          <span>Position</span>
          {positions.map((p) => (
            <button key={p} type="button" className={`st-puce${f.positions.includes(p) ? ' st-puce--actif' : ''}`} aria-pressed={f.positions.includes(p)} onClick={() => regler('positions', basculerDans(f.positions, p))}>
              {LIBELLES_POSITION[p]}
            </button>
          ))}
        </div>
      )}
      <div className="selection-sortie__segment">
        {aDesControles && (
          <label className="st-coche">
            <input type="checkbox" checked={f.controles} onChange={(e) => regler('controles', e.target.checked)} /> afficher les blancs et doublons
          </label>
        )}
        {avecDepassements && (
          <label className="st-coche">
            <input type="checkbox" checked={f.depassement} onChange={(e) => regler('depassement', e.target.checked)} /> seulement avec un dépassement
          </label>
        )}
        {filtresActifs(f) && (
          <button type="button" className="btn btn--petit btn--ghost" onClick={() => setF(FILTRES_VIDES)}>
            Effacer les filtres
          </button>
        )}
      </div>

      <div className="selection-sortie__actions">
        <span>
          {pluriel(visibles.length, 'échantillon')} affiché{visibles.length > 1 ? 's' : ''} :
        </span>
        <button type="button" className="btn btn--petit" disabled={!visibles.length} onClick={() => mettre(nomsVisibles, true)}>
          Les cocher
        </button>
        <button type="button" className="btn btn--petit btn--ghost" disabled={!visibles.length} onClick={() => mettre(nomsVisibles, false)}>
          Les décocher
        </button>
        <button type="button" className="btn btn--petit btn--ghost" disabled={!visibles.length || !filtresActifs(f)} onClick={garderVisibles}>
          Ne sortir que ceux-là
        </button>
        {nSortis < echantillons.length && (
          <button type="button" className="btn btn--petit btn--ghost" onClick={() => onHorsSortie({})}>
            Tout sortir
          </button>
        )}
      </div>

      <div className="tableau-defilant">
        <table className="tableau selection-sortie__table">
          <thead>
            <tr>
              <th style={{ width: '2rem' }} />
              <th>Ouvrage / échantillon</th>
              <th>Profondeur</th>
              <th>Date</th>
              <th>Remarque</th>
            </tr>
          </thead>
          <tbody>
            {groupes.map((g) => {
              const noms = g.echantillons.map((e) => e.cle)
              const n = noms.filter((x) => !horsSortie[x]).length
              return [
                <tr key={`o:${g.ouvrage}`} className="selection-sortie__ouvrage">
                  <td>
                    <input
                      type="checkbox"
                      aria-label={`Sortir l’ouvrage ${g.ouvrage}`}
                      checked={n === noms.length}
                      ref={(el) => {
                        if (el) el.indeterminate = n > 0 && n < noms.length
                      }}
                      onChange={(e) => mettre(noms, e.target.checked)}
                    />
                  </td>
                  <td colSpan={4}>
                    <strong>{g.ouvrage}</strong> <small>{noms.length > 1 ? `${n} / ${noms.length} échantillons` : ''}</small>
                  </td>
                </tr>,
                ...(g.echantillons.length > 1 || g.echantillons[0].nom !== g.ouvrage
                  ? g.echantillons.map((e) => <Ligne key={e.cle} e={e} dehors={!!horsSortie[e.cle]} onChange={(dedans) => mettre([e.cle], dedans)} />)
                  : []),
              ]
            })}
            {!groupes.length && (
              <tr>
                <td colSpan={5} className="st-note">
                  Aucun échantillon ne répond à ces filtres.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  )
}

function Ligne({ e, dehors, onChange }: { e: EchantillonSortie; dehors: boolean; onChange: (dedans: boolean) => void }) {
  const remarques = [e.campagne ? (/^campagne/i.test(e.campagne) ? e.campagne : `campagne du ${e.campagne}`) : null, e.controle, e.depassements ? `${e.depassements} dépassement${e.depassements > 1 ? 's' : ''}` : null, e.position ? LIBELLES_POSITION[e.position].toLowerCase() : null].filter(Boolean)
  return (
    <tr className={dehors ? 'tableau__exclu' : ''}>
      <td>
        <input type="checkbox" aria-label={`Sortir l’échantillon ${e.nom}`} checked={!dehors} onChange={(ev) => onChange(ev.target.checked)} />
      </td>
      <td className="selection-sortie__echantillon">{e.nom}</td>
      <td title={e.origineProfondeur && e.origineProfondeur !== 'nom' ? e.origineProfondeur : undefined}>
        {e.profondeur ? (e.profondeur.haut === e.profondeur.bas ? `${fr(e.profondeur.haut)} m` : `${fr(e.profondeur.haut)} – ${fr(e.profondeur.bas)} m`) : '—'}
        {e.origineProfondeur && e.origineProfondeur !== 'nom' && <small> (fiche)</small>}
      </td>
      <td>{dateFr(e.date)}</td>
      <td>{remarques.join(' · ')}</td>
    </tr>
  )
}
