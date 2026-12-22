import { useState } from 'react'
import { filtreFamilles, fr, pTexte, type Analyse, type AnalyseSerie } from '../../lib/suivi/analyse'
import { figureInfluence } from '../../lib/suivi/figures'
import { FACTEUR_NOTABLE, influencees, lectureInfluence, MIN_AVEC_NIVEAU, MIN_PAR_REGIME, NOMS_SENS, type Influence, type Sens, type VerdictInfluence } from '../../lib/suivi/saison'
import { useTri } from '../../lib/tri'
import { EnTete } from '../Tri'
import { Figure } from './Figure'

const TEINTES: Record<VerdictInfluence, string> = { nette: 'vigilance', probable: 'neutre', contradictoire: 'neutre', aucune: 'ok', insuffisant: 'neutre' }
const ORDRE: VerdictInfluence[] = ['nette', 'probable', 'contradictoire', 'aucune', 'insuffisant']

/** Whether the concentrations follow high and low water: a sentence per finding, the series, the chart of one of them. */
export function Influences({ analyse, familles, onChoisir }: { analyse: Analyse; familles: string[]; onChoisir: (s: AnalyseSerie) => void }) {
  const [toutes, setToutes] = useState(false)
  const [cle, setCle] = useState<string | null>(null)
  const garde = filtreFamilles(analyse, familles)
  const liste = analyse.influences.series.filter((x) => garde(x.serie.compose))
  const testees = liste.filter((x) => x.verdict !== 'insuffisant' && !x.serie.compose.calcule)
  const vues = toutes ? liste : liste.filter((x) => x.verdict !== 'aucune' && x.verdict !== 'insuffisant')
  const { tries, tri, trier } = useTri(vues, {
    ouvrage: (x) => x.serie.ouvrage.nom,
    compose: (x) => x.serie.compose.nom,
    haut: (x) => x.regime?.medianeHaut ?? null,
    bas: (x) => x.regime?.medianeBas ?? null,
    facteur: (x) => x.regime?.facteur ?? null,
    niveau: (x) => x.niveau?.c.tau ?? null,
    lecture: (x) => `${ORDRE.indexOf(x.verdict)} ${x.sens ?? ''}`,
  })
  const choisie = vues.find((x) => x.serie.cle === cle)
  const nom = (x: Influence) => `${x.serie.compose.nom} sur ${x.serie.ouvrage.nom}`
  const plusFortes = (sens: Sens) => influencees(liste).filter((x) => x.sens === sens)
  const risques = liste.filter((x) => x.attendu !== null && !x.serie.compose.calcule)
  const aConfirmer = influencees(liste).filter((x) => x.tendance === 'a-confirmer')
  const { regimesDouteux, unSeulRegime } = analyse.influences

  return (
    <>
      <ul className="st-lecture">
        {(['haut', 'bas'] as const).map((sens) => {
          const l = plusFortes(sens)
          return (
            l.length > 0 && (
              <li key={sens}>
                <strong>Plus fort en {NOMS_SENS[sens]}</strong> : {l.map((x) => `${nom(x)}${x.verdict === 'probable' ? ' (à confirmer)' : ''}`).join(', ')}.
                {l.some((x) => x.verdict === 'nette') && ` Garder une campagne en ${NOMS_SENS[sens]} sur ${[...new Set(l.filter((x) => x.verdict === 'nette').map((x) => x.serie.ouvrage.nom))].join(', ')}.`}
              </li>
            )
          )
        })}
        {testees.length > 0 && !influencees(testees).length && <li>Aucune influence de la saison ni du niveau de la nappe détectée sur les {testees.length} séries testées.</li>}
        {!testees.length && (
          <li>
            Aucune série testable : il faut {MIN_PAR_REGIME} résultats en hautes eaux et {MIN_PAR_REGIME} en basses eaux, ou {MIN_AVEC_NIVEAU} campagnes avec un niveau mesuré, et au moins la moitié des résultats quantifiés.
          </li>
        )}
        {risques.map((x) => (
          <li key={x.serie.cle}>
            <strong>À vérifier</strong> : {nom(x)}, dernier résultat conforme ({fr(x.serie.derniere!.valeur)} {x.serie.compose.unite}) mais environ {fr(x.attendu!)} attendus en {NOMS_SENS[x.sens!]}, au-dessus de la valeur de référence ({fr(x.serie.reference!.valeur)}).
          </li>
        ))}
        {aConfirmer.length > 0 && <li>Tendance à confirmer, elle n’est plus significative quand chaque saison est comparée à elle-même : {aConfirmer.map(nom).join(', ')}.</li>}
      </ul>
      {regimesDouteux.length > 0 && (
        <p className="alerte">
          {regimesDouteux.map((x) => x.ouvrage.nom).join(', ')} : les campagnes « hautes eaux » n’ont pas les niveaux les plus hauts. Vérifiez le régime des campagnes à l’étape 2, ou fiez-vous au lien avec le niveau mesuré.
        </p>
      )}
      {unSeulRegime.length > 0 && <p className="st-note">Prélevés dans un seul régime, sans comparaison possible : {unSeulRegime.map((x) => `${x.ouvrage.nom} (${NOMS_SENS[x.regime]})`).join(', ')}.</p>}
      {vues.length > 0 && (
        <div className="tableau-defile">
          <table className="tableau st-tableau st-influence">
            <thead>
              <tr>
                <EnTete cle="ouvrage" tri={tri} onTrier={trier}>
                  Ouvrage
                </EnTete>
                <EnTete cle="compose" tri={tri} onTrier={trier}>
                  Composé
                </EnTete>
                <EnTete cle="haut" tri={tri} onTrier={trier}>
                  Hautes eaux
                </EnTete>
                <EnTete cle="bas" tri={tri} onTrier={trier}>
                  Basses eaux
                </EnTete>
                <EnTete cle="facteur" tri={tri} onTrier={trier}>
                  Facteur
                </EnTete>
                <EnTete cle="niveau" tri={tri} onTrier={trier}>
                  Lien niveau
                </EnTete>
                <EnTete cle="lecture" tri={tri} onTrier={trier}>
                  Lecture
                </EnTete>
                <th />
              </tr>
            </thead>
            <tbody>
              {tries.map((x) => (
                <tr key={x.serie.cle}>
                  <th scope="row">{x.serie.ouvrage.nom}</th>
                  <td>
                    <button type="button" className="lien-bouton" title="Ouvrir la chronique" onClick={() => onChoisir(x.serie)}>
                      {x.serie.compose.nom}
                    </button>
                  </td>
                  <td style={{ whiteSpace: 'nowrap' }}>{x.regime ? `${fr(x.regime.medianeHaut)} ${x.serie.compose.unite}` : '–'}</td>
                  <td style={{ whiteSpace: 'nowrap' }}>{x.regime ? `${fr(x.regime.medianeBas)} ${x.serie.compose.unite}` : '–'}</td>
                  <td>
                    {x.regime ? `×${fr(x.regime.facteur, 2)}` : '–'}
                    {x.regime && <span className="st-p">{pTexte(x.regime.p)}</span>}
                  </td>
                  <td>
                    {x.niveau ? `tau ${x.niveau.c.tau > 0 ? '+' : ''}${fr(x.niveau.c.tau, 2)}` : '–'}
                    {x.niveau && <span className="st-p">{pTexte(x.niveau.c.p)}</span>}
                  </td>
                  <td>
                    <span className={`st-bilan st-bilan--${TEINTES[x.verdict]}`}>{lectureInfluence(x)}</span>
                    {x.motif && <span className="st-note"> {x.motif}</span>}
                  </td>
                  <td>
                    {x.points.length > 0 && (
                      <button type="button" className="btn btn--ghost btn--petit" aria-expanded={x === choisie} onClick={() => setCle(x === choisie ? null : x.serie.cle)}>
                        {x === choisie ? 'Masquer' : 'Graphique'}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <label className="st-coche">
        <input type="checkbox" checked={toutes} onChange={(e) => setToutes(e.target.checked)} /> afficher aussi les séries sans influence détectée ou non testables ({liste.length - liste.filter((x) => x.verdict !== 'aucune' && x.verdict !== 'insuffisant').length})
      </label>
      {choisie && <Figure {...figureInfluence(choisie)} nom={`Hautes et basses eaux ${choisie.serie.ouvrage.nom} ${choisie.serie.compose.nom}`} />}
      <details className="st-explication">
        <summary>Comment lire cette vérification ?</summary>
        <p>Facteur : concentration typique en hautes eaux rapportée à celle en basses eaux ; p : risque de conclure à tort à un effet.</p>
        <p>
          Deux lectures : les campagnes de hautes eaux contre celles de basses eaux (test de Mann-Whitney), et la concentration selon le niveau mesuré le même jour (tau de Kendall, positif quand elle monte avec la nappe). La tendance de fond est
          retirée d’abord : sinon, une baisse des teneurs pendant une baisse de la nappe passerait pour un lien. Les concentrations du tableau sont donc des médianes sans cette tendance.
        </p>
        <p>
          Influence retenue si le risque d’erreur est de {fr(analyse.reglages.alpha * 100)} % au plus (à confirmer jusqu’à {fr(analyse.reglages.alpha * 200)} %) et l’écart d’un facteur {fr(FACTEUR_NOTABLE)} au moins. Sur {testees.length} séries testées, quelques-unes peuvent
          ressortir par hasard : un effet vu sur plusieurs composés d’un même ouvrage est plus solide. « Pas d’influence détectée » ne prouve pas son absence, surtout avec peu de campagnes.
        </p>
        <p>Plus fort en hautes eaux : remobilisation dans la zone de battement, lessivage de la zone non saturée. Plus fort en basses eaux : moindre dilution. Ce sont des pistes à confronter au modèle conceptuel.</p>
      </details>
    </>
  )
}
