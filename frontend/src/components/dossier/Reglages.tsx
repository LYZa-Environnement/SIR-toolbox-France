import { useState } from 'react'
import type { ReglagesDossier } from '../../lib/dossier/format'
import { modifierFiche } from '../../lib/dossier/session'

/** Settings chosen once for the dossier, taken up by every output. */
export default function Reglages({ reglages, ouvrages }: { reglages: ReglagesDossier; ouvrages: string[] }) {
  const [erreur, setErreur] = useState<string | null>(null)
  const [enregistre, setEnregistre] = useState(false)
  const changer = (m: Partial<ReglagesDossier>) => {
    setErreur(null)
    setEnregistre(false)
    modifierFiche((f) => ({ ...f, reglages: { ...f.reglages, ...m } }))
      .then(() => setEnregistre(true))
      .catch((e) => setErreur(`Enregistrement impossible : ${(e as Error).message}`))
  }
  const amont = new Set(reglages.amont ?? [])
  return (
    <div className="dos-reglages">
      <p className="dos-note">
        Réglés une fois pour le dossier, repris par les livrables de campagne, la fiche des ouvrages, Résultats labo et le modèle 3D ; un changement fait dans Résultats labo revient ici.
        {enregistre && <strong> Enregistré.</strong>}
      </p>
      <section className="dos-carte">
        <h3 className="dos-h3">Valeurs de comparaison</h3>
        <div className="dos-jeu__edition">
          <label className="champ">
            Métaux des sols comparés au fond
            <select value={reglages.metaux ?? 'sur site'} onChange={(e) => changer({ metaux: e.target.value as ReglagesDossier['metaux'] })}>
              <option value="sur site">Sur site</option>
              <option value="hors site">Hors site</option>
            </select>
          </label>
          <label className="champ">
            Air : valeurs repères
            <select value={reglages.repere ?? 'r1'} onChange={(e) => changer({ repere: e.target.value as ReglagesDossier['repere'] })}>
              <option value="r1">R1</option>
              <option value="r2">R2</option>
              <option value="r3">R3</option>
            </select>
          </label>
        </div>
      </section>
      <section className="dos-carte">
        <h3 className="dos-h3">Titres des tableaux</h3>
        <div className="dos-jeu__edition">
          <label className="champ">
            Début du titre
            <input type="text" defaultValue={reglages.prefixeTitre ?? ''} placeholder="Tableau X -" onBlur={(e) => e.target.value !== (reglages.prefixeTitre ?? '') && changer({ prefixeTitre: e.target.value })} />
          </label>
          <label className="champ" style={{ gridColumn: 'span 2' }}>
            Sous-titre (site, client)
            <input type="text" defaultValue={reglages.sousTitre ?? ''} placeholder="Site X — Client Y" onBlur={(e) => e.target.value !== (reglages.sousTitre ?? '') && changer({ sousTitre: e.target.value })} />
          </label>
        </div>
      </section>
      <section className="dos-carte">
        <h3 className="dos-h3">Ouvrages de référence amont</h3>
        <p className="dos-note">Pour les comparaisons amont / aval des eaux souterraines ; les autres positions sont proposées d'après les noms, sinon les niveaux d'eau.</p>
        {ouvrages.length ? (
          <div className="dos-puces">
            {ouvrages.map((o) => (
              <button
                key={o}
                type="button"
                className="dos-puce"
                aria-pressed={amont.has(o)}
                onClick={() => changer({ amont: amont.has(o) ? [...amont].filter((x) => x !== o) : [...amont, o] })}
              >
                {o}
              </button>
            ))}
          </div>
        ) : (
          <p className="dos-note">Aucun ouvrage dans le dossier pour l'instant.</p>
        )}
      </section>
      {erreur && <p className="alerte">{erreur}</p>}
    </div>
  )
}
