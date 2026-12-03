import { fr } from '../../lib/modele3d/format'
import { LIBELLES_ORIGINE_PROFONDEUR, MARGE, type Panache3D } from '../../lib/modele3d/panache3d'

/**
 * The plume in volume, in the Eaux tab: the switch, the vertical
 * anisotropy, the volumes, the depth profile (what lies above the value
 * slice by slice below ground, and where the samples stop) and the depth
 * retained for each sample.
 */
export default function PanacheVolume(p: {
  actif: boolean
  surActif: (v: boolean) => void
  anisotropie: number
  surAnisotropie: (v: number) => void
  panache: Panache3D | null
  enCours: boolean
  erreur: string | null
  unite: string
  calqueMasque: boolean
}) {
  const x = p.panache
  const lignes = x?.profil.filter((t) => t.estime > 0) ?? []
  const maxVolume = Math.max(1e-9, ...lignes.map((t) => t.volume + t.extrapole))
  return (
    <div className="m3d-panache3d">
      <label className="st-coche">
        <input type="checkbox" checked={p.actif} onChange={(e) => p.surActif(e.target.checked)} /> Panache en volume, sur toute l’épaisseur de la nappe
      </label>
      {!p.actif && <p className="st-note">Désactivé : le panache n’est dessiné que sur la surface de la nappe. Activé, chaque résultat à sa profondeur de prélèvement, krigé en trois dimensions de la nappe jusqu’à la base du modèle.</p>}
      {p.actif && (
        <>
          <label className="champ">
            <span>Anisotropie verticale (un mètre vertical compte pour…)</span>
            <select value={p.anisotropie} onChange={(e) => p.surAnisotropie(Number(e.target.value))}>
              {[1, 5, 10, 20, 50].map((a) => (
                <option key={a} value={a}>
                  {a} m horizonta{a > 1 ? 'ux' : 'l'}
                  {a === 10 ? ' (nappe stratifiée, par défaut)' : a === 1 ? ' (isotrope)' : ''}
                </option>
              ))}
            </select>
          </label>
          {p.erreur ? (
            <p className="st-note">Calcul du panache en volume impossible : {p.erreur}</p>
          ) : p.enCours || !x ? (
            <p className="st-note">Calcul du panache en volume…</p>
          ) : (
            <>
              {p.calqueMasque && <p className="st-note">Calque « Panache en volume » masqué (onglet Calques).</p>}
              <p className="st-note">
                {x.blocs ? (
                  <>
                    Aquifère au-dessus de {fr(x.seuil)} {p.unite} : <strong>{fr(x.volume)} m³</strong> entre les profondeurs prélevées
                    {x.volumeExtrapole > 0 ? <>, et {fr(x.volumeExtrapole)} m³ au-delà (extrapolé, en violet pâle)</> : null}.{' '}
                  </>
                ) : (
                  `Aucun bloc au-dessus de ${x.seuil ? `${fr(x.seuil)} ${p.unite}` : 'la valeur de comparaison'} à cette date. `
                )}
                {x.prelevements && x.fond !== null
                  ? `Prélèvements de ${fr(x.prelevements.de)} à ${fr(x.prelevements.a)} m sous le sol ; nappe estimée jusqu’à ${fr(x.fond)} m (base du modèle). `
                  : ''}
                {x.methode === 'krigeage' ? 'Krigeage ordinaire en 3D' : 'Inverse distance en 3D'} du logarithme des concentrations : un ordre de grandeur pour orienter les investigations, pas une
                cubature.
              </p>
              {lignes.length > 0 && (
                <details className="sous-volet" open>
                  <summary>Panache selon la profondeur</summary>
                  <table className="tableau">
                    <thead>
                      <tr>
                        <th>Profondeur sous le sol (m)</th>
                        <th>≥ valeur (m³)</th>
                        <th>dont ≥ 10 × (m³)</th>
                        <th>Extrapolé (m³)</th>
                        <th>Part de la tranche</th>
                        <th>Prélèvements</th>
                      </tr>
                    </thead>
                    <tbody>
                      {lignes.map((t) => (
                        <tr key={t.de}>
                          <td>
                            {fr(t.de)} – {fr(t.a)}
                          </td>
                          <td>{t.volume ? fr(t.volume) : '-'}</td>
                          <td>{t.volume10 ? fr(t.volume10) : '-'}</td>
                          <td>{t.extrapole ? fr(t.extrapole) : '-'}</td>
                          <td>
                            <span
                              className="m3d-barre"
                              aria-hidden="true"
                              style={{
                                display: 'inline-block',
                                height: '0.6rem',
                                width: `${Math.round((60 * (t.volume + t.extrapole)) / maxVolume)}px`,
                                background: t.volume >= t.extrapole ? '#f6a46c' : '#b9a7c9',
                                verticalAlign: 'middle',
                                marginRight: '0.3rem',
                              }}
                            />
                            {Math.round((100 * (t.volume + t.extrapole)) / t.estime)} %
                          </td>
                          <td>{t.prelevements || '-'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <p className="st-note">
                    Volume d’aquifère estimé tranche par tranche, de la nappe de la date à la base du modèle. Entre la plus haute et la plus basse profondeur prélevée des ouvrages voisins (à {MARGE} m
                    près), la concentration est interpolée ; au-dessus et au-dessous, aucune mesure ne la contraint : extrapolé. Une couche peu perméable entre deux niveaux n’est pas prise en
                    compte par l’interpolation.
                  </p>
                </details>
              )}
              <details className="sous-volet">
                <summary>Profondeur de prélèvement retenue pour chaque échantillon ({x.points.length})</summary>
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
                    {x.points.map((pt, i) => (
                      <tr key={i}>
                        <td>{pt.nom}</td>
                        <td>
                          {fr(pt.profHaut)} – {fr(pt.profBas)}
                        </td>
                        <td>{LIBELLES_ORIGINE_PROFONDEUR[pt.origine]}</td>
                        <td>
                          {pt.inferieur ? '<' : ''}
                          {fr(pt.valeur)} {p.unite}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {x.ignores.length > 0 && <p className="st-note">Sans profondeur connue (ni nom, ni fiche, ni crépine, ni niveau d’eau), non placés : {x.ignores.join(', ')}.</p>}
                <p className="st-note">
                  Profondeur lue dans le nom de l’échantillon (« MW1 (5-9 m) »), sinon la profondeur de pompage de la fiche de prélèvement, sinon la crépine de l’ouvrage sous la nappe.
                </p>
              </details>
            </>
          )}
        </>
      )}
    </div>
  )
}
