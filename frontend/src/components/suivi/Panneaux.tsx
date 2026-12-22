import { useMemo, useState } from 'react'
import { direction, FAITS_PAR_NIVEAU, faitsParFamille, faitsPrincipaux, fr, LIBELLES_PISTE, LIBELLES_STATUT_GRILLE, pTexte, reseauMinimal, type Analyse, type Fait, type NiveauFait, type StatutGrille } from '../../lib/suivi/analyse'
import { formatDate } from '../../lib/suivi/dates'
import { figureDegradation, figureEcoulement, figureNiveaux, type ModeNiveaux } from '../../lib/suivi/figures'
import { barresSvg } from '../../lib/suivi/graphique'
import { useTri } from '../../lib/tri'
import { EnTete } from '../Tri'
import { ChoixFamilles } from './Choix'
import { Figure } from './Figure'

const LIBELLES_NIVEAU: Record<NiveauFait, string> = { alerte: 'Alerte', vigilance: 'Vigilance', favorable: 'Favorable', info: 'À noter' }

/** The key facts of the families chosen, ten per level at most; a click opens the series. */
export function Faits({ analyse, familles, choix, onChoix, onChoisir, limite = 5 }: { analyse: Analyse; familles: string[]; choix: string[]; onChoix: (c: string[]) => void; onChoisir: (f: Fait) => void; limite?: number }) {
  const [tous, setTous] = useState(false)
  const [filtre, setFiltre] = useState<NiveauFait | null>(null)
  const complets = useMemo(() => faitsParFamille(analyse, choix.filter((f) => familles.includes(f))), [analyse, choix, familles])
  const faits = faitsPrincipaux(complets)
  const liste = faits.filter((f) => !filtre || f.niveau === filtre)
  // One level chosen: its ten facts at most, all shown.
  const vus = tous || filtre ? liste : liste.slice(0, limite)
  const compte = (n: NiveauFait) => faits.filter((f) => f.niveau === n).length
  const ecartes = complets.length - faits.length
  return (
    <div className="st-faits">
      <ChoixFamilles familles={familles} choix={choix} onChoix={onChoix} />
      <div className="st-filtres">
        {(['alerte', 'vigilance', 'favorable', 'info'] as NiveauFait[]).map((n) => (
          <button key={n} type="button" className={`st-filtre st-filtre--${n}${filtre === n ? ' st-filtre--actif' : ''}`} onClick={() => setFiltre(filtre === n ? null : n)} aria-pressed={filtre === n}>
            {LIBELLES_NIVEAU[n]} <strong>{compte(n)}</strong>
          </button>
        ))}
      </div>
      <ul className="st-faits__liste">
        {vus.map((f, i) => (
          <li key={i} className={`st-fait st-fait--${f.niveau}`}>
            <span className="st-fait__niveau">{LIBELLES_NIVEAU[f.niveau]}</span>
            <div className="st-fait__texte">
              {f.ouvrage && f.compose ? (
                <button type="button" className="st-fait__titre st-lien" onClick={() => onChoisir(f)}>
                  {f.titre}
                </button>
              ) : (
                <strong className="st-fait__titre">{f.titre}</strong>
              )}
              <span className="st-fait__detail">{f.detail}</span>
            </div>
          </li>
        ))}
      </ul>
      {!filtre && liste.length > limite && (
        <button type="button" className="btn btn--ghost btn--petit" onClick={() => setTous(!tous)}>
          {tous ? 'Réduire' : `Voir les ${liste.length} faits`}
        </button>
      )}
      {ecartes > 0 && (
        <p className="st-note">
          Les {FAITS_PAR_NIVEAU} plus importants de chaque niveau ; {ecartes} autre{ecartes > 1 ? 's' : ''} non affiché{ecartes > 1 ? 's' : ''} (le tableau des tendances donne toutes les séries).
        </p>
      )}
    </div>
  )
}

/** Families and wells the programme could do without, and why the others stay. */
export function Pistes({ analyse }: { analyse: Analyse }) {
  const minimum = reseauMinimal(analyse.ecoulement)
  const marge = Math.max(0, analyse.ouvrages.length - minimum)
  const retirables = analyse.pistes.filter((p) => p.portee === 'ouvrage' && p.verdict !== 'conserver').length
  return (
    <div className="st-pistes">
      <p className="st-note" style={{ maxWidth: '62rem' }}>
        Une famille de composés peut sortir du programme, sur tous les ouvrages ou sur une grande partie d'entre eux (deux tiers au moins, hors amont), là où elle n'est jamais quantifiée, ou
        stable ou en baisse et toujours sous la valeur de référence. Un ouvrage le peut quand tous ses composés sont stables ou en baisse et sous la valeur de référence ; un seul des deux :
        à confirmer. Recul demandé : 4 campagnes et 2 ans. À discuter au regard de l'arrêté préfectoral, de la source et des enjeux en aval.
      </p>
      {(['famille', 'ouvrage'] as const).map((portee) => (
        <section key={portee}>
          <h4 className="st-sous-titre">{portee === 'famille' ? 'Familles de composés' : 'Ouvrages'}</h4>
          <div className="tableau-defile">
            <table className="tableau st-tableau st-pistes__table">
              <thead>
                <tr>
                  <th>{portee === 'famille' ? 'Famille' : 'Ouvrage'}</th>
                  <th>Proposition</th>
                  <th>Pourquoi</th>
                </tr>
              </thead>
              <tbody>
                {analyse.pistes
                  .filter((p) => p.portee === portee)
                  .map((p) => (
                    <tr key={p.cle}>
                      <th scope="row">
                        {p.cible}
                        {p.sauf.length > 0 && <span className="st-pistes__sauf">sauf {p.sauf.join(', ')}</span>}
                      </th>
                      <td>
                        <Pastille {...LIBELLES_PISTE[p.verdict]} />
                      </td>
                      <td>{p.texte}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
          {portee === 'ouvrage' && retirables > 1 && (
            <p className="st-note">
              Chaque ouvrage est jugé seul : au plus {marge} suppression{marge > 1 ? 's' : ''} au total pour garder {minimum} ouvrages{minimum === 5 ? " (sens d'écoulement variable)" : ''}, dont l'amont et deux à l'aval.
            </p>
          )}
        </section>
      ))}
    </div>
  )
}

function Pastille({ libelle, couleur, fond }: { libelle: string; couleur: string; fond: string }) {
  return (
    <span className="st-classe" style={{ background: fond, color: couleur, borderColor: couleur }}>
      {libelle}
    </span>
  )
}

/** The reading grid of the BRGM/INERIS 2022 guide: what is not satisfied, the rest on demand. */
export function GrilleGuide({ analyse }: { analyse: Analyse }) {
  const [statuts, setStatuts] = useState<Set<StatutGrille>>(new Set(['non']))
  const basculer = (st: StatutGrille) => {
    const suite = new Set(statuts)
    if (suite.has(st)) suite.delete(st)
    else suite.add(st)
    setStatuts(suite)
  }
  const points = analyse.grille.filter((g) => statuts.has(g.statut))
  return (
    <div className="st-grille">
      <div className="st-filtres">
        {(['non', 'partiel', 'a-verifier', 'ok'] as const).map((st) => (
          <button key={st} type="button" className={`st-filtre${statuts.has(st) ? ' st-filtre--actif' : ''}`} aria-pressed={statuts.has(st)} onClick={() => basculer(st)}>
            <Pastille {...LIBELLES_STATUT_GRILLE[st]} /> {analyse.grille.filter((g) => g.statut === st).length}
          </button>
        ))}
      </div>
      {points.length ? (
        <ul className="st-grille__liste">
          {points.map((g) => (
            <li key={g.code} style={{ borderColor: LIBELLES_STATUT_GRILLE[g.statut].couleur }}>
              <strong>{g.intitule}</strong>
              {statuts.size > 1 && <Pastille {...LIBELLES_STATUT_GRILLE[g.statut]} />}
              <span>
                {g.constat} <span className="st-note">Guide, p. {g.page}</span>
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="st-note">{statuts.size ? 'Aucun point dans cette sélection.' : 'Choisissez au moins un statut.'}</p>
      )}
    </div>
  )
}

export function Indicateurs({ analyse }: { analyse: Analyse }) {
  const svg = barresSvg({
    titre: 'Résultats au-dessus de la valeur de référence, par campagne',
    unite: 'nombre',
    categories: analyse.indicateurs.map((x) => `${formatDate(x.campagne.date).slice(3)}${x.campagne.regime ? ` ${x.campagne.regime}` : ''}`),
    series: [
      { nom: 'résultats > valeur de référence', couleur: '#c0392b', valeurs: analyse.indicateurs.map((x) => x.depassements) },
      { nom: 'ouvrages concernés', couleur: '#e08e0b', valeurs: analyse.indicateurs.map((x) => x.ouvragesDepassement.length) },
    ],
  })
  return (
    <>
      <Figure svg={svg} largeur={820} hauteur={300} nom="Depassements par campagne" />
      <div className="tableau-defile">
        <table className="tableau st-tableau">
          <thead>
            <tr>
              <th>Campagne</th>
              <th>Régime</th>
              <th>Ouvrages prélevés</th>
              <th>Résultats quantifiés</th>
              <th>Au-dessus de la référence</th>
              <th>Ouvrages concernés</th>
            </tr>
          </thead>
          <tbody>
            {analyse.indicateurs.map((x) => (
              <tr key={x.campagne.id}>
                <th scope="row">{formatDate(x.campagne.date)}</th>
                <td>{x.campagne.regime ?? '–'}</td>
                <td>{x.prelevements}</td>
                <td>{x.quantifies}</td>
                <td className={x.depassements ? 'st-depasse' : ''}>{x.depassements}</td>
                <td>{x.ouvragesDepassement.map((k) => analyse.ouvrages.find((o) => o.cle === k)?.nom ?? k).join(', ') || '–'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  )
}

/** Molar shares as one stacked bar. */
function BarreParts({ especes, parts }: { especes: { code: string; couleur: string }[]; parts: number[] }) {
  const texte = especes.map((e, i) => ({ ...e, part: parts[i] })).filter((e) => e.part > 0)
  const lu = texte.map((e) => `${e.code} ${Math.round(e.part * 100)} %`).join(', ')
  return (
    <div className="st-parts" role="img" aria-label={lu} title={lu}>
      {texte.map((e) => (
        <span key={e.code} style={{ flexGrow: e.part, background: e.couleur }} />
      ))}
    </div>
  )
}

/** Every well at once — where the mixture started, where it stands — then the detail of one. */
export function Degradation({ analyse }: { analyse: Analyse }) {
  const [cle, setCle] = useState<string | null>(null)
  const liste = analyse.degradation
  // The mixtures sort by their mean chlorine number (4 = PCE alone), the chlorine column by its change.
  const { tries, tri, trier } = useTri(liste, {
    ouvrage: (x) => x.ouvrage.nom,
    debut: (x) => x.debut.chlores,
    fin: (x) => x.fin.chlores,
    chlores: (x) => x.fin.chlores - x.debut.chlores,
    total: (x) => x.fin.total,
    // The most worrying first, the same readings together.
    bilan: (x) => `${['alerte', 'vigilance', 'neutre', 'ok'].indexOf(x.bilan.niveau)} ${x.bilan.texte}`,
  })
  if (!liste.length) return <p className="st-note">Pas assez de chloroéthènes quantifiés (au moins deux espèces sur trois campagnes) pour suivre la déchloration.</p>
  const i = cle === null ? -1 : liste.findIndex((x) => x.ouvrage.cle === cle)
  const d = liste[i]
  const presentes = liste[0].especes.map((e, k) => ({ ...e, k })).filter((e) => liste.some((x) => x.campagnes.some((c) => c.moles[e.k] > 0)))
  const bilans = [...new Set(liste.map((x) => x.bilan.texte))].map((t) => ({ t, ouvrages: liste.filter((x) => x.bilan.texte === t).map((x) => x.ouvrage.nom) }))
  const fleche = (mk: typeof liste[number]['tendanceTotal']) => (mk && mk.pBilateral <= analyse.reglages.alpha ? (mk.S > 0 ? '↗' : '↘') : '→')
  return (
    <>
      <ul className="st-lecture">
        {bilans.map((b) => (
          <li key={b.t}>
            <strong>{b.t}</strong> : {b.ouvrages.join(', ')}
          </li>
        ))}
      </ul>
      <div className="st-legende">
        {presentes.map((e) => (
          <span key={e.code} className="st-legende__item">
            <span className="st-parts__cle" style={{ background: e.couleur }} /> {e.code}
          </span>
        ))}
      </div>
      <div className="tableau-defile">
        <table className="tableau st-tableau st-degradation">
          <thead>
            <tr>
              <EnTete cle="ouvrage" tri={tri} onTrier={trier}>
                Ouvrage
              </EnTete>
              <EnTete cle="debut" tri={tri} onTrier={trier}>
                Premières campagnes
              </EnTete>
              <EnTete cle="fin" tri={tri} onTrier={trier}>
                Dernières campagnes
              </EnTete>
              <EnTete cle="chlores" tri={tri} onTrier={trier}>
                Chlore moyen
              </EnTete>
              <EnTete cle="total" tri={tri} onTrier={trier}>
                Total (µmol/l)
              </EnTete>
              <EnTete cle="bilan" tri={tri} onTrier={trier}>
                Lecture
              </EnTete>
              <th />
            </tr>
          </thead>
          <tbody>
            {tries.map((x) => (
              <tr key={x.ouvrage.cle}>
                <th scope="row">{x.ouvrage.nom}</th>
                <td>
                  <BarreParts especes={x.especes} parts={x.debut.parts} />
                </td>
                <td>
                  <BarreParts especes={x.especes} parts={x.fin.parts} />
                </td>
                <td style={{ whiteSpace: 'nowrap' }}>
                  {fr(x.debut.chlores, 2)} {fleche(x.tendanceChlores)} {fr(x.fin.chlores, 2)}
                </td>
                <td style={{ whiteSpace: 'nowrap' }}>
                  {fr(x.debut.total, 2)} {fleche(x.tendanceTotal)} {fr(x.fin.total, 2)}
                </td>
                <td>
                  <span className={`st-bilan st-bilan--${x.bilan.niveau}`}>{x.bilan.texte}</span>
                </td>
                <td>
                  <button type="button" className="btn btn--ghost btn--petit" aria-expanded={x === d} onClick={() => setCle(x === d ? null : x.ouvrage.cle)}>
                    {x === d ? 'Masquer' : 'Graphique'}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="st-note">
        Parts molaires, moyenne des premières et des dernières campagnes où des chloroéthènes sont quantifiés (3 au plus) ; ↗ ↘ : tendance significative sur toute la période, → : pas de tendance. Tri : premières et dernières campagnes selon leur
        nombre moyen d'atomes de chlore, chlore moyen selon son évolution, total selon les dernières campagnes, lecture de la plus préoccupante à la plus favorable.
      </p>
      {d && (
        <>
          <h4 className="st-sous-titre">{d.ouvrage.nom}, campagne par campagne</h4>
          <ul className="st-lecture">
            {d.lecture.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
          <Figure svg={figureDegradation(analyse, i)!} largeur={820} hauteur={340} nom={`Dechloration ${d.ouvrage.nom}`} />
        </>
      )}
      <details className="st-explication">
        <summary>Que dit le nombre moyen d'atomes de chlore ?</summary>
        <p>
          La déchloration réductrice retire un atome de chlore à chaque étape : PCE (4 Cl) → TCE (3) → DCE (2) → chlorure de vinyle (1) → éthène (0). Le nombre moyen d'atomes de chlore
          par molécule, pondéré par les concentrations molaires (µmol/l), résume en un chiffre où en est le mélange : 4 pour un PCE pur, 2 pour un mélange dominé par le DCE, sous 1
          quand l'éthène apparaît. Sa baisse dans le temps signe une déchloration en cours (USEPA, 1998, EPA/600/R-98/128).
        </p>
        <p>
          Il se lit avec le total des chloroéthènes en moles : chlore en baisse et total stable, c'est une transformation ; total en baisse et composition inchangée, c'est plutôt une
          dilution, une dispersion ou l'épuisement de la source ; un chlore moyen qui stagne autour de 2 avec beaucoup de DCE signale un blocage possible au stade DCE ; une part
          croissante de chlorure de vinyle sans éthène, une dernière étape qui ne se fait pas. Ce n'est qu'un indicateur : il suppose des espèces de mobilité comparable et une
          même source, et se confirme par les conditions redox (O2, nitrates, fer II, sulfates, méthane) et, au besoin, l'analyse de l'éthène, de l'éthane et des micro-organismes
          déchlorants.
        </p>
      </details>
    </>
  )
}

export function Piezometrie({ analyse }: { analyse: Analyse }) {
  const enCharge = analyse.piezo.length > 0 && analyse.piezo.every((p) => p.enCharge)
  const profondeursSeules = analyse.piezo.filter((p) => !p.enCharge)
  const [mode, setMode] = useState<ModeNiveaux | null>(null)
  const modeEffectif: ModeNiveaux = mode ?? (enCharge || profondeursSeules.length === analyse.piezo.length ? 'niveau' : 'ecart')
  const r = figureNiveaux(analyse, { mode: modeEffectif })
  if (!r) return <p className="st-note">Aucun niveau d'eau : chargez les fiches de prélèvement ou un tableau historique avec un onglet « Niveaux ».</p>
  const profondeur = (v: number, p: { enCharge: boolean }) => (p.enCharge ? v : -v)
  return (
    <>
      {profondeursSeules.length > 0 && (
        <p className="st-note" style={{ maxWidth: '62rem' }}>
          {profondeursSeules.length === analyse.piezo.length ? "Aucun ouvrage n'a de cote NGF du repère" : `${profondeursSeules.map((p) => p.ouvrage.nom).join(', ')} : pas de cote NGF du repère`}{' '}
          — seule la profondeur de l'eau sous le repère est connue. Chaque ouvrage se lit donc seul (battement, tendance, lien avec les concentrations, régime hautes / basses eaux), mais les
          ouvrages ne se comparent pas entre eux : pas de sens d'écoulement ni de position amont / aval déduits des niveaux. La vue « écart au niveau médian » met néanmoins leurs
          battements côte à côte. Pour aller plus loin, la cote du repère (nivellement) se saisit à l'étape 3.
        </p>
      )}
      <div className="st-onglets" role="radiogroup" aria-label="Représentation des niveaux" style={{ marginBottom: '0.6rem' }}>
        <button type="button" role="radio" aria-checked={modeEffectif === 'niveau'} className={`st-onglet${modeEffectif === 'niveau' ? ' st-onglet--actif' : ''}`} onClick={() => setMode('niveau')}>
          {enCharge ? 'Cote de la nappe (m NGF)' : profondeursSeules.length === analyse.piezo.length ? "Profondeur de l'eau sous le repère" : 'Niveaux mesurés'}
        </button>
        <button type="button" role="radio" aria-checked={modeEffectif === 'ecart'} className={`st-onglet${modeEffectif === 'ecart' ? ' st-onglet--actif' : ''}`} onClick={() => setMode('ecart')}>
          Écart au niveau médian de chaque ouvrage
        </button>
      </div>
      <Figure svg={r.svg} largeur={r.largeur} hauteur={r.hauteur} cibles={r.cibles} nom={modeEffectif === 'ecart' ? 'Battement de la nappe' : 'Niveaux de la nappe'} />
      <div className="tableau-defile">
        <table className="tableau st-tableau">
          <thead>
            <tr>
              <th>Ouvrage</th>
              <th>Relevés</th>
              <th>Niveau mesuré</th>
              <th>Min – max</th>
              <th>Battement</th>
              <th>Évolution de la nappe</th>
              <th>Liens concentration – niveau (tau de Kendall)</th>
            </tr>
          </thead>
          <tbody>
            {analyse.piezo.map((p) => {
              const vs = p.serie.map((x) => profondeur(x.v, p))
              const sens = p.mk && p.mk.pBilateral <= analyse.reglages.alpha ? (p.mk.S > 0 ? 'nappe en hausse' : 'nappe en baisse') : 'pas de tendance'
              return (
                <tr key={p.ouvrage.cle}>
                  <th scope="row">{p.ouvrage.nom}</th>
                  <td>{p.serie.length}</td>
                  <td style={{ fontSize: '0.8rem' }}>{p.enCharge ? 'cote NGF' : 'profondeur / repère'}</td>
                  <td>
                    {fr(Math.min(...vs), 4)} – {fr(Math.max(...vs), 4)} {p.enCharge ? 'm NGF' : 'm'}
                  </td>
                  <td>{fr(p.amplitude, 2)} m</td>
                  <td>
                    {p.mk ? `${sens} (${pTexte(p.mk.pBilateral)}${p.sen ? `, ${p.sen.pente > 0 ? '+' : ''}${fr(p.sen.pente, 2)} m/an` : ''})` : '–'}
                  </td>
                  <td style={{ fontSize: '0.82rem' }}>
                    {p.correlations
                      .filter((c) => c.c.p <= 0.1)
                      .map((c) => `${c.compose.nom} ${c.c.tau > 0 ? '+' : ''}${fr(c.c.tau, 2)} (${pTexte(c.c.p)})`)
                      .join(' ; ') || 'aucun lien net'}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <Ecoulement analyse={analyse} />
      <p className="st-note">
        Évolution et liens se calculent sur le niveau de la nappe (une profondeur qui diminue est une nappe qui monte), ouvrage par ouvrage : ils restent valables avec les seules
        profondeurs. Un tau positif : concentrations plus fortes quand la nappe est haute (remobilisation dans la zone de battement, lessivage de la zone non saturée) ; négatif : plus
        fortes en basses eaux (moindre dilution). Liens affichés pour p ≤ 0,10, sur au moins 6 campagnes appariées.
      </p>
    </>
  )
}

function Ecoulement({ analyse }: { analyse: Analyse }) {
  const e = analyse.ecoulement
  if (!e)
    return (
      <p className="st-note">
        Sens d'écoulement non calculé : il faut comparer les niveaux entre ouvrages, donc des cotes NGF (cote du repère nivelée, saisie à l'étape 3, ou niveaux en m NGF) et les
        coordonnées X / Y (en mètres) d'au moins trois ouvrages non alignés. Avec les seules profondeurs sous repère, la position amont / aval des ouvrages vient de la carte
        piézométrique de l'étude et se renseigne à l'étape 3.
      </p>
    )
  const r = figureEcoulement(analyse)
  return (
    <>
      <h4 className="st-sous-titre">Sens d'écoulement et gradient, campagne par campagne</h4>
      <p className="st-note">
        Plan ajusté par moindres carrés sur les cotes de la nappe (h = a·x + b·y + c) des ouvrages dont les coordonnées sont connues ; l'eau s'écoule selon la plus forte pente.
        Direction moyenne vers le {direction(e.azimutMoyen)}, écart circulaire {Math.round(e.dispersion)}°, gradient médian {fr(e.gradientMedian * 1000, 2)} ‰. Le long de cet axe, de
        l'amont vers l'aval : {e.ordre.map((x) => x.ouvrage.nom).join(' → ')}.
      </p>
      {e.incoherences.map((x) => (
        <p key={x.ouvrage.cle} className="alerte">
          {x.ouvrage.nom} est déclaré {x.declaree === 'amont' ? 'en amont' : 'en aval'} mais se trouve {x.attendue === 'amont' ? 'en amont' : 'en aval'} le long de l'écoulement : sa
          position est à vérifier (étape 3).
        </p>
      ))}
      <div className="st-cote-a-cote">
        {r && <Figure svg={r.svg} largeur={620} hauteur={460} nom="Ecoulement de la nappe" />}
        <div className="tableau-defile">
          <table className="tableau st-tableau">
            <thead>
              <tr>
                <th>Campagne</th>
                <th>Régime</th>
                <th>Ouvrages</th>
                <th>Direction</th>
                <th>Gradient (‰)</th>
                <th>R²</th>
              </tr>
            </thead>
            <tbody>
              {e.campagnes.map((c) => (
                <tr key={c.campagne.id}>
                  <th scope="row">{formatDate(c.campagne.date)}</th>
                  <td>{c.campagne.regime ?? '–'}</td>
                  <td>{c.n}</td>
                  <td>{direction(c.azimut)}</td>
                  <td>{fr(c.gradient * 1000, 2)}</td>
                  <td>{fr(c.r2, 2)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  )
}

