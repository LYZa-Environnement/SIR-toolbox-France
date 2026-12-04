import { useState } from "react";
import type { Palier } from "../../lib/modele3d/couleurs";
import { fr } from "../../lib/modele3d/format";
import {
  MAX_PALIERS,
  paliersDepuisDonnees,
  paliersDepuisValeur,
} from "../../lib/modele3d/panache3d";

/** A number typed in French ("0,5", "1 000"), or null. */
function lireNombre(t: string): number | null {
  const v = Number(t.replace(/\s/g, "").replace(",", "."));
  return t.trim() && Number.isFinite(v) ? v : null;
}

/** A lower bound typed freely, kept on leaving the field (the steps are then put back in order). */
function Borne({
  valeur,
  surValide,
}: {
  valeur: number;
  surValide: (v: number) => void;
}) {
  const [texte, setTexte] = useState<string | null>(null);
  const valider = () => {
    const v = texte === null ? null : lireNombre(texte);
    if (v !== null && v > 0) surValide(v);
    setTexte(null);
  };
  return (
    <input
      type="text"
      inputMode="decimal"
      size={8}
      value={texte ?? fr(valeur)}
      aria-label="Borne basse du palier"
      onChange={(e) => setTexte(e.target.value)}
      onBlur={valider}
      onKeyDown={(e) =>
        e.key === "Enter" && (e.target as HTMLInputElement).blur()
      }
    />
  );
}

/**
 * The colour scale of a compound in the groundwater, set by hand: steps (from a concentration up, a
 * colour), started from the comparison value or from the results measured. The same steps colour the
 * water table, the wells and the plume in depth.
 */
export default function EchelleCouleurs(p: {
  paliers: Palier[] | null;
  surChange: (paliers: Palier[] | null) => void;
  /** Comparison value of the compound, or null. */
  valeur: number | null;
  /** Potential source of the plume in depth, for the last step. */
  source: number | null;
  /** Range of the quantified results. */
  min: number;
  max: number;
  unite: string;
}) {
  const depart = () =>
    p.valeur
      ? paliersDepuisValeur(p.valeur, p.source)
      : paliersDepuisDonnees(p.min, p.max);
  const ranger = (x: Palier[]) =>
    p.surChange([...x].sort((a, b) => a.min - b.min));
  const paliers = p.paliers;
  return (
    <div className="m3d-paliers">
      <label className="st-coche">
        <input
          type="checkbox"
          checked={!!paliers}
          onChange={(e) => p.surChange(e.target.checked ? depart() : null)}
        />{" "}
        Régler l’échelle de couleurs à la main
      </label>
      {!paliers ? (
        <p className="st-note">
          {p.valeur
            ? `Échelle automatique, d’après la valeur de comparaison (${fr(p.valeur)} ${p.unite}).`
            : "Échelle automatique, d’après les concentrations mesurées."}
        </p>
      ) : (
        <>
          <div className="m3d-paliers__defile">
            <table className="tableau m3d-paliers__table">
              <thead>
                <tr>
                  <th>Couleur</th>
                  <th>Dès ({p.unite})</th>
                  {p.valeur ? <th>× valeur</th> : null}
                  <th />
                </tr>
              </thead>
              <tbody>
                {paliers.map((x, i) => (
                  <tr key={i}>
                    <td>
                      <input
                        type="color"
                        value={x.couleur}
                        aria-label={`Couleur du palier ${i + 1}`}
                        onChange={(e) =>
                          p.surChange(
                            paliers.map((y, j) =>
                              j === i ? { ...y, couleur: e.target.value } : y,
                            ),
                          )
                        }
                      />
                    </td>
                    <td>
                      <Borne
                        valeur={x.min}
                        surValide={(v) =>
                          ranger(
                            paliers.map((y, j) =>
                              j === i ? { ...y, min: v } : y,
                            ),
                          )
                        }
                      />
                    </td>
                    {p.valeur ? (
                      <td className="st-note">× {fr(x.min / p.valeur)}</td>
                    ) : null}
                    <td>
                      {paliers.length > 1 && (
                        <button
                          type="button"
                          className="btn btn--petit btn--ghost"
                          aria-label={`Retirer le palier ${i + 1}`}
                          onClick={() =>
                            p.surChange(paliers.filter((_, j) => j !== i))
                          }
                        >
                          ✕
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p>
            {paliers.length < MAX_PALIERS && (
              <button
                type="button"
                className="btn btn--petit btn--ghost"
                onClick={() =>
                  ranger([
                    ...paliers,
                    {
                      min: Number(
                        (paliers[paliers.length - 1].min * 10).toPrecision(2),
                      ),
                      couleur: "#3b1029",
                    },
                  ])
                }
              >
                Ajouter un palier
              </button>
            )}{" "}
            <button
              type="button"
              className="btn btn--petit btn--ghost"
              onClick={() => p.surChange(depart())}
            >
              {p.valeur
                ? "Repartir de la valeur de comparaison"
                : "Repartir des concentrations mesurées"}
            </button>
          </p>
          <p className="st-note">
            Jusqu’à {MAX_PALIERS} paliers : chacun colore ce qui est au-dessus
            de sa borne, jusqu’au suivant ; en dessous du premier, gris clair.
            L’échelle colore la nappe, les ouvrages et le panache en volume de
            ce composé, et s’enregistre dans le dossier. Le volume « au-dessus
            de la valeur » reste compté sur la valeur de comparaison.
          </p>
        </>
      )}
    </div>
  );
}
