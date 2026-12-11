import { useMemo, useState } from 'react'
import { accepterPropositions, confronter, ouvragesSansPoint, type Corrections, type OuvrageConnu, type PointACorriger, type Statut } from '../../lib/localisations/correspondance'
import { LIBELLES_FAMILLE } from '../../lib/dossier/association'
import { FAMILLES } from '../../lib/localisations/familles'
import { cleNom } from '../../lib/localisations/synthese'
import type { Couche, Famille } from '../../lib/localisations/types'

const pluriel = (n: number, mot: string, motPluriel = `${mot}s`) => `${n.toLocaleString('fr-FR')} ${n > 1 ? motPluriel : mot}`

const AUTRE = '\u0000autre'
const GARDER = ''

const STATUT: Record<Statut, { libelle: string; classe: string }> = {
  retrouve: { libelle: 'Retrouvé', classe: 'badge--faible' },
  propose: { libelle: 'À confirmer', classe: 'badge--moderee' },
  choisi: { libelle: 'Associé', classe: 'badge--faible' },
  absent: { libelle: 'Inconnu du dossier', classe: 'badge--indeterminee' },
}

const libelleOuvrage = (o: OuvrageConnu) => `${o.nom} — ${LIBELLES_FAMILLE[o.famille] ?? 'ouvrage'} (${o.sources.join(' ; ')})`

/** The name of one point: a known well, its own name, or another typed. */
function ChoixOuvrage({ ligne, connus, pris, onNom }: { ligne: PointACorriger; connus: OuvrageConnu[]; pris: Map<string, string>; onNom: (nom: string) => void }) {
  const connu = connus.find((o) => cleNom(o.nom) === cleNom(ligne.nom))
  const [saisie, setSaisie] = useState<string | null>(null)
  const renomme = ligne.statut === 'choisi' && cleNom(ligne.nom) !== cleNom(ligne.nomLu)
  const valeur = saisie !== null ? AUTRE : ligne.statut === 'retrouve' || renomme || ligne.statut === 'choisi' ? (connu?.nom ?? (renomme ? AUTRE : GARDER)) : GARDER
  return (
    <div className="loc__corresp-choix">
      <select
        value={valeur}
        aria-label={`Ouvrage du dossier pour ${ligne.nomLu}`}
        onChange={(e) => {
          const v = e.target.value
          if (v === AUTRE) {
            setSaisie(ligne.nom)
            return
          }
          setSaisie(null)
          onNom(v === GARDER ? ligne.nomLu : v)
        }}
      >
        <option value={GARDER}>Garder « {ligne.nomLu} »</option>
        <optgroup label="Ouvrages du dossier">
          {connus.map((o) => {
            const autre = pris.get(cleNom(o.nom))
            return (
              <option key={o.nom} value={o.nom}>
                {libelleOuvrage(o)}
                {!autre || cleNom(autre) === cleNom(ligne.nomLu) ? '' : cleNom(autre) === cleNom(o.nom) ? ' — déjà localisé' : ` — déjà associé à ${autre}`}
              </option>
            )
          })}
        </optgroup>
        <option value={AUTRE}>Autre nom…</option>
      </select>
      {(saisie !== null || valeur === AUTRE) && (
        <input
          type="text"
          key={ligne.nom}
          defaultValue={saisie ?? ligne.nom}
          aria-label={`Nouveau nom de ${ligne.nomLu}`}
          placeholder="Nom de l’ouvrage"
          onBlur={(e) => {
            const v = e.target.value.trim()
            if (v) onNom(v)
            setSaisie(null)
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
          }}
        />
      )}
    </div>
  )
}

/**
 * The points of the files against the wells the dossier already names
 * (logs, lab results, sampling sheets): each point gets a well's name, its
 * own, or another, and a kind. Saved with the files; the map, the exports
 * and the other tools read the corrected names.
 */
export default function Correspondance({
  couches,
  connus,
  corrections,
  onChange,
}: {
  couches: Couche[]
  connus: OuvrageConnu[]
  corrections: Corrections
  onChange: (c: Corrections) => void
}) {
  const [tout, setTout] = useState(false)
  const lus = useMemo(() => couches.filter((c) => !c.masquee).flatMap((c) => c.points.map((p) => ({ nom: p.nom, famille: p.famille, source: c.nom }))), [couches])
  const lignes = useMemo(() => confronter(lus, connus, corrections, cleNom), [lus, connus, corrections])
  const sansPoint = useMemo(() => ouvragesSansPoint(lignes, connus), [lignes, connus])
  if (!lignes.length) return null

  const compte = (s: Statut) => lignes.filter((l) => l.statut === s).length
  const proposes = compte('propose')
  const retrouves = compte('retrouve')
  const affichees = tout ? lignes : lignes.filter((l) => l.statut !== 'retrouve')
  // The known wells already taken, and by which point of the files.
  const pris = new Map<string, string>()
  for (const l of lignes) if (l.statut !== 'propose' && l.ouvrage) pris.set(cleNom(l.ouvrage.nom), l.nomLu)

  // Keeping its own name is a choice too: the proposal is then no longer offered.
  const corriger = (l: PointACorriger, c: { nom?: string; famille?: Famille }) => onChange({ ...corrections, [cleNom(l.nomLu)]: { ...corrections[cleNom(l.nomLu)], ...c } })
  const annuler = (l: PointACorriger) => {
    const suite = { ...corrections }
    delete suite[cleNom(l.nomLu)]
    onChange(suite)
  }

  return (
    <div className="loc__corresp">
      <h2 className="loc__titre">Correspondance avec les ouvrages du dossier</h2>
      <p className="loc__raison" style={{ maxWidth: '62rem' }}>
        {connus.length
          ? `${pluriel(connus.length, 'ouvrage est nommé', 'ouvrages sont nommés')} dans les données du dossier (logs, résultats d’analyses, fiches de prélèvement). `
          : 'Aucun ouvrage n’est encore nommé dans les données du dossier (logs, résultats d’analyses) : vous pouvez tout de même renommer les points. '}
        Associez chaque point des fichiers à l’ouvrage qu’il désigne : il prend son nom, et les outils (résultats, suivi, modèle 3D) y rattachent ses coordonnées. Le
        fichier déposé n’est pas modifié.
      </p>
      <div className="loc__corresp-entete">
        <span>
          {pluriel(lignes.length, 'point')} : {pluriel(retrouves, 'retrouvé')}, {pluriel(compte('choisi'), 'associé')} à la main, {pluriel(proposes, 'à confirmer', 'à confirmer')},{' '}
          {pluriel(compte('absent'), 'inconnu', 'inconnus')} du dossier.
        </span>
        {proposes > 0 && (
          <button type="button" className="btn btn--petit" onClick={() => onChange(accepterPropositions(lignes, corrections, cleNom))}>
            {proposes > 1 ? `Accepter les ${proposes} propositions` : 'Accepter la proposition'}
          </button>
        )}
        {retrouves > 0 && (
          <label className="loc__case">
            <input type="checkbox" checked={tout} onChange={() => setTout(!tout)} /> Afficher les points retrouvés
          </label>
        )}
      </div>
      {affichees.length > 0 && (
        <div className="tableau-defile">
          <table className="tableau loc__tableau loc__corresp-tableau">
            <thead>
              <tr>
                <th>Point dans le fichier</th>
                <th>Ouvrage du dossier</th>
                <th>Type</th>
                <th>État</th>
              </tr>
            </thead>
            <tbody>
              {affichees.map((l) => (
                <tr key={l.nomLu}>
                  <th>
                    {l.nomLu}
                    <span className="loc__corresp-source">{l.sources.join(' ; ')}</span>
                  </th>
                  <td>
                    <ChoixOuvrage ligne={l} connus={connus} pris={pris} onNom={(nom) => corriger(l, { nom })} />
                    {l.statut === 'propose' && l.ouvrage && (
                      <p className="loc__corresp-proposition">
                        Proposé : <strong>{l.ouvrage.nom}</strong> ({l.raison}){' '}
                        <button type="button" className="btn btn--petit btn--ghost" onClick={() => corriger(l, { nom: l.ouvrage!.nom })}>
                          Accepter
                        </button>
                      </p>
                    )}
                  </td>
                  <td>
                    <select value={l.famille} aria-label={`Type de ${l.nomLu}`} onChange={(e) => corriger(l, { famille: e.target.value as Famille })}>
                      {FAMILLES.map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.libelle}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td>
                    <span className={`badge ${STATUT[l.statut].classe}`}>{STATUT[l.statut].libelle}</span>
                    {l.statut === 'choisi' && (
                      <button type="button" className="btn btn--petit btn--ghost loc__corresp-annuler" onClick={() => annuler(l)} title="Revenir au nom et au type du fichier">
                        Annuler
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {sansPoint.length > 0 && (
        <details className="loc__details">
          <summary>{pluriel(sansPoint.length, 'ouvrage du dossier', 'ouvrages du dossier')} sans point dans les fichiers</summary>
          <p>
            {sansPoint.map((o) => `${o.nom} (${o.sources.join(' ; ')})`).join(', ')}. Associez-les ci-dessus à un point mal nommé, ou déposez un fichier qui les
            localise.
          </p>
        </details>
      )}
    </div>
  )
}
