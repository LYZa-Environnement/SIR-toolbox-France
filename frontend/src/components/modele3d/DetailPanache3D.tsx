import { useState } from 'react'
import DiagnosticPanache3D from './DiagnosticPanache3D'
import type { Base } from '../../lib/suivi/modele'
import { EXTRAPOLE, LIBELLES_ORIGINE_PROFONDEUR, MARGE_VERTICALE, LIBELLES_STATUT_3D, type LigneBilan3D, type Panache3D } from '../../lib/modele3d/panache3d'
import { fr } from '../../lib/modele3d/format'

/** The plume in depth of a compound at a campaign: volume, sampling depths used, samples and diagnostics. */
export default function DetailPanache3D({
  p: panache3d,
  compose,
  base,
  campagne: campagnePanache3d,
}: {
  p: Panache3D
  compose: { nom: string; unite: string }
  base: Base | null
  campagne: string | null
}) {
  return (
    <>
      <p className="st-note">
        {panache3d.blocs
          ? <>
              Volume d’aquifère au-dessus de {fr(panache3d.seuil)} {compose.unite} : <strong>{fr(panache3d.volume)} m³</strong>.{' '}
              {panache3d.bornes ? (
                <>Couleurs des {panache3d.bornes.length} paliers réglés à la main. </>
              ) : (
                <>
                  Couleurs du dixième de la valeur (étendue élargie, très clair) à cent fois la valeur, puis la source potentielle en foncé
                  {panache3d.source ? ` (au moins ${fr(panache3d.source.seuil)} ${compose.unite}, autour du maximum mesuré : ${fr(panache3d.source.max)} ${compose.unite} à ${panache3d.source.ouvrage}, ${panache3d.source.profondeur})` : ''}.{' '}
                </>
              )}
            </>
          : `Aucun bloc au-dessus de ${panache3d.seuil ? `${fr(panache3d.seuil)} ${compose.unite}` : 'la valeur de comparaison'} entre les profondeurs prélevées à cette date. `}
        {(panache3d.volumes?.[EXTRAPOLE] ?? 0) > 0 && (
          <>
            Au-delà des profondeurs prélevées, {fr(panache3d.volumes![EXTRAPOLE])} m³ encore au-dessus de la valeur : extrapolé, en violet pâle, aucune mesure ne le contraint.{' '}
          </>
        )}
        {panache3d.profondeurs && `Prélèvements de ${fr(panache3d.profondeurs.de)} à ${fr(panache3d.profondeurs.a)} m sous le sol ; nappe estimée jusqu’à ${fr(panache3d.profondeurs.fond)} m (base du modèle). `}
        {panache3d.methode === 'krigeage' ? 'Krigeage ordinaire en 3D' : 'Inverse distance en 3D'} du logarithme des concentrations sur toute l’épaisseur de la zone saturée, interpolé à {MARGE_VERTICALE} m au plus
        des profondeurs prélevées des ouvrages voisins : un ordre de grandeur pour orienter les investigations, pas une cubature.
      </p>
      <details className="sous-volet">
        <summary>Profondeur de prélèvement retenue pour chaque échantillon ({panache3d.points.length})</summary>
        <table className="tableau">
          <thead>
            <tr>
              <th>Ouvrage / échantillon</th>
              <th>Profondeur (m)</th>
              <th>D’après</th>
              <th>Résultat</th>
            </tr>
          </thead>
          <tbody>
            {panache3d.points.map((p, i) => (
              <tr key={i}>
                <td>{p.nom}</td>
                <td>
                  {fr(p.profHaut)} – {fr(p.profBas)}
                </td>
                <td>{LIBELLES_ORIGINE_PROFONDEUR[p.origine]}</td>
                <td>
                  {p.inferieur ? '<' : ''}
                  {fr(p.valeur)} {compose.unite}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {panache3d.ignores.length > 0 && <p className="st-note">Sans profondeur connue (ni nom, ni fiche, ni crépine, ni niveau d’eau), non placés : {panache3d.ignores.join(', ')}.</p>}
        <p className="st-note">
          Profondeur lue dans le nom de l’échantillon (« MW1 (5-9 m) »), sinon la profondeur de prélèvement de la fiche de prélèvement de la
          campagne, sinon la crépine notée sur la fiche, sinon la crépine du log, sous la nappe.
        </p>
      </details>
      {base && <BilanPanache3D p={panache3d} compose={compose} base={base} campagne={campagnePanache3d} />}
      <DiagnosticPanache3D p={panache3d} unite={compose.unite} />
    </>
  )
}

/**
 * Every sample of the compound at the campaign, used for the plume in depth or not, and why: where a
 * sample is lost on its way (set aside, a well the model does not know, no coordinates, no depth).
 */
function BilanPanache3D({ p, compose, base, campagne }: { p: Panache3D; compose: { nom: string; unite: string }; base: Base; campagne: string | null }) {
  const bilan = p.bilan ?? []
  const libelle = (id: string) => base.campagnes.find((c) => c.id === id)?.libelle ?? id
  const nUtilises = bilan.filter((l) => l.statut === 'utilise').length
  const nAlertes = bilan.filter((l) => l.alerte).length
  const parStatut = new Map<LigneBilan3D['statut'], number>()
  for (const l of bilan) parStatut.set(l.statut, (parStatut.get(l.statut) ?? 0) + 1)
  const autres = (p.campagnesAnalysees ?? []).filter((c) => c !== campagne)
  const [copie, setCopie] = useState(false)
  const texte = [
    `Panache en volume — ${compose.nom} — campagne ${campagne ? libelle(campagne) : '?'}`,
    `${nUtilises} échantillon(s) utilisé(s) sur ${bilan.length}`,
    ...bilan.map((l) => [l.echantillon, l.ouvrage ?? '—', l.valeur ?? '—', LIBELLES_STATUT_3D[l.statut], l.detail, l.fiche ?? '', l.alerte ? `À vérifier : ${l.alerte}` : '', l.fichier].join('\t')),
  ].join('\n')
  return (
    <details className="sous-volet" open={nUtilises < 3 || nAlertes > 0}>
      <summary>
        Bilan des échantillons : {nUtilises} utilisé{nUtilises > 1 ? 's' : ''} sur {bilan.length}
        {nUtilises < 3 ? ' (il en faut au moins 3 pour le krigeage)' : ''}
      </summary>
      {!bilan.length ? (
        <p className="st-note">
          Aucun résultat de {compose.nom} à cette campagne.
          {autres.length ? ` Analysé aux campagnes : ${autres.map(libelle).join(', ')} — choisissez l’une d’elles dans la frise.` : ' Composé analysé à aucune campagne.'}
        </p>
      ) : (
        <>
          <p className="st-note">
            {[...parStatut.entries()].map(([s, n]) => `${n} ${LIBELLES_STATUT_3D[s]}`).join(' · ')}
            {nAlertes > 0 && ` · ${nAlertes} à vérifier`}
          </p>
          <table className="tableau">
            <thead>
              <tr>
                <th>Échantillon</th>
                <th>Ouvrage</th>
                <th>Résultat</th>
                <th>Prise en compte</th>
                <th>Fiche de prélèvement</th>
              </tr>
            </thead>
            <tbody>
              {bilan.map((l, i) => (
                <tr key={i} title={l.fichier}>
                  <td>{l.echantillon}</td>
                  <td>{l.ouvrage ?? '—'}</td>
                  <td>{l.valeur !== null ? `${l.valeur} ${compose.unite}` : '—'}</td>
                  <td>
                    <strong>{LIBELLES_STATUT_3D[l.statut]}</strong>
                    {l.detail ? ` : ${l.detail}` : ''}
                    {l.alerte && <span className="m3d-alerte"> ⚠ À vérifier : {l.alerte}</span>}
                  </td>
                  <td>{l.fiche ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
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
          Copier le bilan
        </button>{' '}
        {copie && <span role="status">Copié.</span>}
      </p>
    </details>
  )
}
