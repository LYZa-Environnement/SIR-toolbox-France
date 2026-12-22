import { Fragment, useMemo, useState } from 'react'
import { CLASSES, fr, frAnnee, frPente, ORDRE_CLASSES, pTexte, type Analyse, type AnalyseSerie, type Classe } from '../../lib/suivi/analyse'
import { sparkline } from '../../lib/suivi/graphique'
import { infoSerie } from '../../lib/suivi/ui'
import type { Compose } from '../../lib/suivi/modele'
import { LIBELLES_POSITION } from '../../lib/resultats/expert/amontAval'
import { useTri } from '../../lib/tri'
import { EnTete } from '../Tri'
import { ChoixMultiple } from './Choix'

export function BadgeClasse({ classe, court = false }: { classe: Classe; court?: boolean }) {
  const k = CLASSES[classe]
  return (
    <span className="st-classe" style={{ background: k.fond, color: k.texte, borderColor: k.couleur }} title={k.libelle}>
      <span aria-hidden="true">{k.symbole}</span> {court ? k.court : k.libelle}
    </span>
  )
}

const ratioCourt = (r: number | null) => (r === null || r === 0 ? '' : r >= 100 ? `×${Math.round(r)}` : `×${fr(r, 2)}`)

/** The matrix tells four things only: rising, falling, neither, never quantified. */
const SENS = {
  hausse: { symbole: '▲', libelle: 'hausse', classe: 'st-mx--hausse' },
  baisse: { symbole: '▼', libelle: 'baisse', classe: 'st-mx--baisse' },
  neutre: { symbole: '•', libelle: 'stable ou sans tendance', classe: 'st-mx--neutre' },
  rien: { symbole: '', libelle: 'jamais quantifié ou non analysé', classe: 'st-mx--rien' },
} as const
type Sens = keyof typeof SENS

function sensDe(s: AnalyseSerie | undefined): Sens {
  if (!s || !s.nQ) return 'rien'
  if (s.classe === 'hausse' || s.classe === 'hausse-probable') return 'hausse'
  if (s.classe === 'baisse' || s.classe === 'baisse-probable') return 'baisse'
  return 'neutre'
}
const depasseRef = (s: AnalyseSerie | undefined) => (s?.ratioDernier ?? 0) > 1

/**
 * Wells in columns, families in rows: how many compounds rise or fall, and
 * where the reference value is exceeded. A family opens on its compounds —
 * those that rise, fall or exceed, unless `complete`.
 */
export function MatriceTendances({ analyse, familles, complete, onChoisir }: { analyse: Analyse; familles: string[]; complete: boolean; onChoisir: (s: AnalyseSerie) => void }) {
  const [depliees, setDepliees] = useState<Set<string>>(new Set())
  const seule = familles.length === 1
  const basculer = (f: string) => {
    const suite = new Set(depliees)
    if (suite.has(f)) suite.delete(f)
    else suite.add(f)
    setDepliees(suite)
  }
  const serie = (o: { cle: string }, c: Compose) => analyse.parCle.get(`${o.cle}|${c.cle}`)
  const quantifies = analyse.composesQuantifies.filter((c) => !c.terrain && !c.calcule)
  const lignes = familles.map((f) => {
    const composes = quantifies.filter((c) => c.famille === f)
    const marquants = composes.filter((c) => analyse.ouvrages.some((o) => depasseRef(serie(o, c)) || ['hausse', 'baisse'].includes(sensDe(serie(o, c)))))
    return { famille: f, composes, visibles: complete ? composes : marquants }
  })
  return (
    <div className="tableau-defile st-mx__cadre">
      <table className="st-mx">
        <thead>
          <tr>
            <th scope="col">Famille, composé</th>
            {analyse.ouvrages.map((o) => (
              <th key={o.cle} scope="col">
                {o.nom}
                <span className="st-mx__sous">{o.position === 'autre' ? '' : LIBELLES_POSITION[o.position]}</span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {lignes.map(({ famille, composes, visibles }) => {
            const ouverte = seule || depliees.has(famille)
            return (
              <Fragment key={famille || '—'}>
                <tr className="st-mx__famille">
                  <th scope="row">
                    <button type="button" aria-expanded={ouverte} disabled={seule || !visibles.length} onClick={() => basculer(famille)}>
                      <span aria-hidden="true">{visibles.length ? (ouverte ? '▾' : '▸') : ''}</span> {famille || 'Sans famille'}
                    </button>
                    <span className="st-mx__sous">
                      {composes.length ? `${composes.length} composé${composes.length > 1 ? 's' : ''} quantifié${composes.length > 1 ? 's' : ''}` : 'jamais quantifiée'}
                      {ouverte && visibles.length < composes.length ? `, ${visibles.length} affiché${visibles.length > 1 ? 's' : ''}` : ''}
                    </span>
                  </th>
                  {analyse.ouvrages.map((o) => {
                    const ss = composes.map((c) => serie(o, c)).filter((s): s is AnalyseSerie => !!s && s.nQ > 0)
                    const n = (k: Sens) => ss.filter((s) => sensDe(s) === k).length
                    const [h, b] = [n('hausse'), n('baisse')]
                    const k: Sens = h ? 'hausse' : b ? 'baisse' : ss.length ? 'neutre' : 'rien'
                    const dep = ss.filter(depasseRef)
                    return (
                      <td
                        key={o.cle}
                        className={SENS[k].classe}
                        title={ss.length ? `${o.nom} · ${famille}\n${h} en hausse, ${b} en baisse, ${ss.length - h - b} sans tendance${dep.length ? `\nAu-dessus de la référence : ${dep.map((s) => s.compose.nom).join(', ')}` : ''}` : `${o.nom} · ${famille} : ${SENS.rien.libelle}`}
                      >
                        {h > 0 && <span className="st-mx__hausse">▲ {h}</span>}
                        {b > 0 && <span className="st-mx__baisse">▼ {b}</span>}
                        {k === 'neutre' && SENS.neutre.symbole}
                        {dep.length > 0 && <span className="st-mx__depasse">{dep.length} &gt; réf.</span>}
                      </td>
                    )
                  })}
                </tr>
                {ouverte &&
                  visibles.map((c) => {
                    const ref = analyse.references.get(c.cle)
                    return (
                      <tr key={c.cle}>
                        <th scope="row" title={ref ? `Valeur de référence : ${fr(ref.valeur)} ${c.unite}` : 'Sans valeur de référence'}>
                          {c.nom}
                        </th>
                        {analyse.ouvrages.map((o) => {
                          const s = serie(o, c)
                          const k = sensDe(s)
                          if (!s || k === 'rien') return <td key={o.cle} className={SENS.rien.classe} title={`${o.nom} · ${c.nom} : ${s?.n ? 'jamais quantifié' : 'non analysé'}`} />
                          return (
                            <td key={o.cle} className={SENS[k].classe}>
                              <button type="button" onClick={() => onChoisir(s)} title={infoSerie(s)} aria-label={`${o.nom}, ${c.nom} : ${SENS[k].libelle}`}>
                                {SENS[k].symbole}
                                {depasseRef(s) && <span className="st-mx__depasse">{ratioCourt(s.ratioDernier)}</span>}
                              </button>
                            </td>
                          )
                        })}
                      </tr>
                    )
                  })}
              </Fragment>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

export function LegendeMatrice() {
  return (
    <div className="st-legende">
      {(['hausse', 'baisse', 'neutre', 'rien'] as Sens[]).map((k) => (
        <span key={k} className="st-legende__item">
          <span className={`st-mx__exemple ${SENS[k].classe}`}>{SENS[k].symbole}</span> {SENS[k].libelle}
        </span>
      ))}
      <span className="st-legende__item">
        <span className="st-mx__depasse">×3</span> dernier résultat : 3 fois la valeur de référence
      </span>
    </div>
  )
}

/** One card per well: its quantified compounds, their line and trend. */
export function FichesOuvrages({ analyse, composes, onChoisir }: { analyse: Analyse; composes: Compose[]; onChoisir: (s: AnalyseSerie) => void }) {
  const tMin = analyse.campagnes[0]?.t
  const tMax = analyse.campagnes[analyse.campagnes.length - 1]?.t
  return (
    <div className="st-fiches">
      {analyse.ouvrages.map((o) => {
        const ss = composes.map((c) => analyse.parCle.get(`${o.cle}|${c.cle}`)).filter((s): s is AnalyseSerie => !!s && s.nQ > 0)
        const prelevees = new Set(analyse.series.filter((s) => s.ouvrage === o).flatMap((s) => s.retenus.map((p) => p.resultat.campagne))).size
        const hausses = ss.filter((s) => s.classe === 'hausse' || s.classe === 'hausse-probable').length
        const depasse = ss.filter((s) => (s.ratioDernier ?? 0) > 1).length
        return (
          <article key={o.cle} className="st-fiche card">
            <header className="st-fiche__tete">
              <strong>{o.nom}</strong>
              <span className="st-fiche__pos">{LIBELLES_POSITION[o.position]}</span>
              <span className="st-fiche__meta">
                {prelevees}/{analyse.campagnes.length} campagnes · {ss.length} composé{ss.length > 1 ? 's' : ''} quantifié{ss.length > 1 ? 's' : ''}
                {hausses > 0 && <span className="st-pastille st-pastille--alerte">{hausses} en hausse</span>}
                {depasse > 0 && <span className="st-pastille st-pastille--vigilance">{depasse} &gt; réf.</span>}
              </span>
            </header>
            {ss.length === 0 ? (
              <p className="st-fiche__vide">Aucun composé quantifié sur la période.</p>
            ) : (
              <table className="st-fiche__table">
                <tbody>
                  {ss.map((s) => (
                    <tr key={s.cle} onClick={() => onChoisir(s)} title={infoSerie(s)}>
                      <td className="st-fiche__nom">{s.compose.nom}</td>
                      <td
                        className="st-fiche__spark"
                        dangerouslySetInnerHTML={{
                          __html: sparkline(
                            s.points.filter((p) => p.dansFenetre).map((p) => ({ t: p.t, valeur: p.valeur, inferieur: p.inferieur, exclu: p.exclu })),
                            { couleur: CLASSES[s.classe].couleur, reference: s.reference?.valeur ?? null, tMin, tMax, largeur: 110, hauteur: 26 },
                          ),
                        }}
                      />
                      <td>
                        <BadgeClasse classe={s.classe} court />
                      </td>
                      <td className="st-fiche__val">
                        {s.derniere ? `${s.derniere.inferieur ? '<' : ''}${fr(s.derniere.valeur)}` : '–'}
                        <span className={`st-fiche__ratio${(s.ratioDernier ?? 0) > 1 ? ' st-fiche__ratio--depasse' : ''}`}>{ratioCourt(s.ratioDernier)}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </article>
        )
      })}
    </div>
  )
}

/** Every series with its statistics, sortable, filtered by class. */
export function TableauTendances({
  analyse,
  composes,
  ouvrages,
  onComposes,
  onOuvrages,
  onChoisir,
}: {
  analyse: Analyse
  /** Compounds and wells chosen (empty: all). */
  composes: string[]
  ouvrages: string[]
  onComposes: (c: string[]) => void
  onOuvrages: (o: string[]) => void
  onChoisir: (s: AnalyseSerie) => void
}) {
  const [classes, setClasses] = useState<Set<Classe>>(new Set(ORDRE_CLASSES.filter((c) => c !== 'non-quantifie' && c !== 'insuffisant')))
  const [terrain, setTerrain] = useState(false)
  const optionsComposes = useMemo(
    () => analyse.base.composes.filter((c) => (terrain || !c.terrain) && analyse.series.some((s) => s.compose === c && s.n > 0)).map((c) => ({ cle: c.cle, nom: c.nom, groupe: c.famille })),
    [analyse, terrain],
  )
  const optionsOuvrages = useMemo(() => analyse.ouvrages.map((o) => ({ cle: o.cle, nom: o.nom })), [analyse])
  // Everything chosen but the trend class, for the counts of the class buttons. A choice gone with its file no longer filters.
  const choisies = useMemo(() => {
    const cs = composes.filter((c) => optionsComposes.some((o) => o.cle === c))
    const os = ouvrages.filter((o) => optionsOuvrages.some((x) => x.cle === o))
    return analyse.series.filter((s) => s.n > 0 && (terrain || !s.compose.terrain) && (!cs.length || cs.includes(s.compose.cle)) && (!os.length || os.includes(s.ouvrage.cle)))
  }, [analyse, composes, ouvrages, optionsComposes, optionsOuvrages, terrain])
  const lignes = useMemo(() => choisies.filter((s) => classes.has(s.classe)), [choisies, classes])
  const { tries, tri, trier } = useTri(
    lignes,
    {
      ouvrage: (s) => s.ouvrage.nom,
      compose: (s) => s.compose.nom,
      n: (s) => s.n,
      q: (s) => s.frequence,
      max: (s) => s.max,
      dernier: (s) => s.derniere?.valeur,
      ratio: (s) => s.ratioDernier,
      classe: (s) => ORDRE_CLASSES.indexOf(s.classe),
      p: (s) => s.mk?.pBilateral,
      sen: (s) => s.senRelatif,
      demi: (s) => s.decroissance?.demiVie,
    },
    { cle: 'classe', sens: 'asc' },
  )
  const basculer = (c: Classe) => {
    const suite = new Set(classes)
    if (suite.has(c)) suite.delete(c)
    else suite.add(c)
    setClasses(suite)
  }
  return (
    <>
      <div className="st-commandes">
        <ChoixMultiple libelle="Composés" tous="Tous" options={optionsComposes} choix={composes} onChoix={onComposes} />
        <ChoixMultiple libelle="Ouvrages" tous="Tous" options={optionsOuvrages} choix={ouvrages} onChoix={onOuvrages} />
      </div>
      <div className="st-filtres">
        {ORDRE_CLASSES.map((c) => (
          <button key={c} type="button" className={`st-filtre${classes.has(c) ? ' st-filtre--actif' : ''}`} onClick={() => basculer(c)} aria-pressed={classes.has(c)}>
            <BadgeClasse classe={c} court /> {choisies.filter((s) => s.classe === c).length}
          </button>
        ))}
        <label className="st-coche">
          <input type="checkbox" checked={terrain} onChange={(e) => setTerrain(e.target.checked)} /> paramètres de terrain
        </label>
      </div>
      <div className="tableau-defile" style={{ maxHeight: '34rem' }}>
        <table className="tableau st-tableau">
          <thead>
            <tr>
              <EnTete cle="ouvrage" tri={tri} onTrier={trier}>
                Ouvrage
              </EnTete>
              <EnTete cle="compose" tri={tri} onTrier={trier}>
                Composé
              </EnTete>
              <EnTete cle="n" tri={tri} onTrier={trier}>
                n
              </EnTete>
              <EnTete cle="q" tri={tri} onTrier={trier}>
                Quantif.
              </EnTete>
              <EnTete cle="max" tri={tri} onTrier={trier}>
                Max
              </EnTete>
              <EnTete cle="dernier" tri={tri} onTrier={trier}>
                Dernier
              </EnTete>
              <EnTete cle="ratio" tri={tri} onTrier={trier}>
                / réf.
              </EnTete>
              <EnTete cle="classe" tri={tri} onTrier={trier}>
                Tendance
              </EnTete>
              <EnTete cle="p" tri={tri} onTrier={trier}>
                p (MK)
              </EnTete>
              <EnTete cle="sen" tri={tri} onTrier={trier}>
                Pente de Sen
              </EnTete>
              <EnTete cle="demi" tri={tri} onTrier={trier}>
                Demi-vie
              </EnTete>
              <th>Horizon réf.</th>
              <th>Remarques</th>
            </tr>
          </thead>
          <tbody>
            {tries.map((s) => (
              <tr key={s.cle} className="st-tableau__ligne" onClick={() => onChoisir(s)}>
                <th scope="row">{s.ouvrage.nom}</th>
                <td>{s.compose.nom}</td>
                <td>{s.n}</td>
                <td>{Math.round(s.frequence * 100)} %</td>
                <td>{s.max !== null ? fr(s.max) : '–'}</td>
                <td>{s.derniere ? `${s.derniere.inferieur ? '<' : ''}${fr(s.derniere.valeur)}` : '–'}</td>
                <td className={(s.ratioDernier ?? 0) > 1 ? 'st-depasse' : ''}>{s.ratioDernier ? fr(s.ratioDernier, 2) : '–'}</td>
                <td>
                  <BadgeClasse classe={s.classe} court />
                </td>
                <td>{s.mk ? pTexte(s.mk.pBilateral).replace('p = ', '').replace('p ', '') : '–'}</td>
                <td style={{ whiteSpace: 'nowrap' }}>{s.statut === 'teste' ? frPente(s) : '–'}</td>
                <td>{s.decroissance ? `${fr(s.decroissance.demiVie, 2)} an${s.decroissance.demiVie >= 2 ? 's' : ''}` : '–'}</td>
                <td>{s.horizon ? `${s.horizon.sens === 'sous' ? '↓' : '↑'} ${frAnnee(s.horizon.annee)}` : '–'}</td>
                <td className="st-tableau__remarques">{[s.rupture ? `rupture ${s.rupture.entre[1].slice(0, 7)}` : '', ...s.avertissements].filter(Boolean).join(' · ')}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="st-note">
        {tries.length} série{tries.length > 1 ? 's' : ''} · unités : celles de chaque composé · « / réf. » : dernier résultat rapporté à la valeur de référence · « Horizon réf. » : année où la
        tendance ajustée (décroissance exponentielle) atteindrait la valeur de référence — projection indicative.
      </p>
    </>
  )
}
