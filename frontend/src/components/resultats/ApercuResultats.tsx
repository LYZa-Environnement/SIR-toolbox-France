import type { ReactNode } from 'react'
import { EnTete } from '../Tri'
import { useTri } from '../../lib/tri'
import { convertir, formatConcentration, lireNombre, volumeLitres, type Prelevement, type UniteSortie } from '../../lib/resultats/calc'
import { libelleProfondeur, lireProfondeur } from '../../lib/resultats/expert/profondeur'
import type { Matrice, Repere } from '../../lib/resultats/guides'
import type { Couche, Lecture, Parametre, Point } from '../../lib/resultats/parse'
import { SANS_PRELEVEMENT } from '../../lib/resultats/saisiePrelevement'

type Guide = { valeur: number; source: string } | null

/** Usual values for soils, given as examples only (mg/kg MS). */
function exempleFamille(famille: string): string | null {
  if (/halog|cohv/i.test(famille)) return 'ex. 0,25 (usage sensible) / 1 (usage non sensible)'
  if (/aromatiques volatils|\bcav\b|btex/i.test(famille)) return 'ex. benzène 0,25 (usage sensible) / 1 (usage non sensible)'
  if (/polycycl|\bhap\b/i.test(famille)) return 'ex. naphtalène 5 (usage sensible) / 10 (usage non sensible)'
  return null
}

/** Lab values as French readers expect them: "0.69" → "0,69". */
const virgule = (brut: string) => brut.replace('.', ',')

const fr = (x: number, chiffres: number) => x.toLocaleString('fr-FR', { maximumFractionDigits: chiffres })

/**
 * Preview of the results table as exported: each compound against its
 * comparison value, which can be corrected here (per compound, or per
 * family for the soil compounds without a published value).
 */
export default function ApercuResultats({
  lecture,
  matrice,
  retenus,
  conversion,
  prelevements,
  unite,
  repere,
  sansReference,
  guides,
  surcharges,
  setSurcharges,
  parFamille,
  setParFamille,
  famillesSansValeur,
  coucheApercu,
  setCoucheApercu,
}: {
  lecture: Lecture
  matrice: Matrice
  retenus: Point[]
  /** Masses per support converted into concentrations (soil gas). */
  conversion: boolean
  prelevements: Record<string, Prelevement>
  unite: UniteSortie
  repere: Repere
  sansReference: boolean
  guides: Record<string, Guide>
  surcharges: Record<string, string>
  setSurcharges: (s: Record<string, string>) => void
  parFamille: Record<string, string>
  setParFamille: (s: Record<string, string>) => void
  famillesSansValeur: { famille: string; manquants: string[]; unite: string }[]
  coucheApercu: Couche
  setCoucheApercu: (c: Couche) => void
}) {
  const parametresApercu = lecture?.parametres[conversion ? coucheApercu : 'CM'] ?? []
  const valeurApercu = (pa: Parametre, nom: string): number | null => {
    const m = lecture?.valeurs[conversion ? coucheApercu : 'CM'][nom]?.[pa.cle]
    if (!m || m.valeur === null) return null
    if (!conversion) return m.inferieur ? -1 / (1 + m.valeur) : m.valeur
    const c = convertir(m, pa, volumeLitres(prelevements[nom] ?? SANS_PRELEVEMENT), unite)
    return c ? (c.inferieur ? -1 / (1 + c.valeur) : c.valeur) : null
  }
  // Sorting by a sample puts its quantified results first, the <LQ after.
  const triApercu = useTri(parametresApercu, {
    nom: (pa) => pa.nom,
    unite: (pa) => pa.unite,
    guide: (pa) => guides[pa.cle]?.valeur,
    source: (pa) => guides[pa.cle]?.source,
    ...Object.fromEntries(retenus.map((p) => [`e:${p.nom}`, (pa: Parametre) => valeurApercu(pa, p.nom)])),
  })

  return (
    <>
      {famillesSansValeur.length > 0 && (
        <div className="card" style={{ margin: '1.25rem 0', maxWidth: '52rem' }}>
          <strong>Valeurs à renseigner par famille</strong>
          <p style={{ margin: '0.35rem 0 0.9rem', fontSize: '0.85rem', color: 'var(--color-muted)' }}>
            Ces composés n'ont pas de valeur guide ERM publiée ; pour les COHV, CAV et HAP, la valeur retenue dépend de
            l'usage du site (exemples indiqués à droite). Une valeur
            saisie ici s'applique à tous les composés de la famille sans valeur guide ; une saisie composé par composé dans le
            tableau reste prioritaire.
          </p>
          <div style={{ display: 'grid', gap: '0.6rem' }}>
            {famillesSansValeur.map((f) => (
              <label key={f.famille} className="famille-valeur">
                <span>
                  <strong>{f.famille}</strong>
                  <small>
                    {f.manquants.length} composé{f.manquants.length > 1 ? 's' : ''} : {f.manquants.slice(0, 6).join(', ')}
                    {f.manquants.length > 6 ? '…' : ''}
                  </small>
                </span>
                <span className="famille-valeur__saisie">
                  <input
                    inputMode="decimal"
                    value={parFamille[f.famille] ?? ''}
                    placeholder="-"
                    aria-label={`Valeur guide pour la famille ${f.famille}`}
                    aria-invalid={!!parFamille[f.famille] && lireNombre(parFamille[f.famille]) === null}
                    onChange={(e) => setParFamille({ ...parFamille, [f.famille]: e.target.value })}
                  />
                  <span>{f.unite}</span>
                  {exempleFamille(f.famille) && <span className="famille-valeur__exemple">{exempleFamille(f.famille)}</span>}
                </span>
              </label>
            ))}
          </div>
        </div>
      )}
      {conversion && lecture.coucheControle && (
        <div role="tablist" style={{ display: 'flex', gap: '0.5rem', marginBottom: '1rem' }}>
          {(['CM', 'CC'] as const).map((c) => (
            <button
              key={c}
              role="tab"
              type="button"
              aria-selected={coucheApercu === c}
              className={`btn btn--petit${coucheApercu === c ? '' : ' btn--ghost'}`}
              onClick={() => setCoucheApercu(c)}
            >
              {c === 'CM' ? 'Couche de mesure' : 'Couche de contrôle'}
            </button>
          ))}
        </div>
      )}

      <div className="tableau-defile">
        <table className="tableau tableau--resultats">
          <thead>
            <tr>
              <EnTete cle="nom" tri={triApercu.tri} onTrier={triApercu.trier} rowSpan={conversion ? 2 : 1}>
                Composé
              </EnTete>
              {!conversion && (
                <EnTete cle="unite" tri={triApercu.tri} onTrier={triApercu.trier}>
                  Unité
                </EnTete>
              )}
              {!sansReference && (
                <>
                  <EnTete cle="guide" tri={triApercu.tri} onTrier={triApercu.trier} rowSpan={conversion ? 2 : 1}>
                    {conversion ? `Valeur repère ${repere.toUpperCase()} (${unite})` : 'Valeur de comparaison'}
                  </EnTete>
                  <EnTete cle="source" tri={triApercu.tri} onTrier={triApercu.trier} rowSpan={conversion ? 2 : 1}>
                    Source
                  </EnTete>
                </>
              )}
              {retenus.map((p) => (
                <EnTete key={p.nom} cle={`e:${p.nom}`} tri={triApercu.tri} onTrier={triApercu.trier} colSpan={conversion ? 2 : 1}>
                  {p.nom}
                </EnTete>
              ))}
            </tr>
            {matrice === 'sol' && retenus.some((p) => lireProfondeur(p.nom)) && (
              <tr>
                <th colSpan={sansReference ? 2 : 4}>Profondeur (m)</th>
                {retenus.map((p) => {
                  const z = lireProfondeur(p.nom)
                  return <th key={p.nom}>{z ? libelleProfondeur(z) : '-'}</th>
                })}
              </tr>
            )}
            {conversion && (
              <tr>
                {retenus.map((p) => (
                  <UnitesPoint key={p.nom} unite={unite} uniteBrute={parametresApercu[0]?.unite ?? 'µg/support'} />
                ))}
              </tr>
            )}
          </thead>
          <tbody>
            {triApercu.tries.map((pa, i) => (
              <LigneFamille
                key={pa.cle}
                afficher={!triApercu.tri && (i === 0 || triApercu.tries[i - 1].famille !== pa.famille)}
                famille={pa.famille}
                colonnes={(conversion ? 1 : 2) + (sansReference ? 0 : 2) + (conversion ? 2 : 1) * retenus.length}
              >
                <tr>
                  <th scope="row" style={{ fontStyle: pa.somme ? 'italic' : undefined, textAlign: pa.somme ? 'right' : undefined }}>
                    {pa.nom}
                  </th>
                  {!conversion && <td>{pa.unite}</td>}
                  {!sansReference && (
                    <CelluleGuide
                      parametre={pa}
                      guide={guides[pa.cle]}
                      saisie={surcharges[pa.cle]}
                      onChange={(v) => setSurcharges({ ...surcharges, [pa.cle]: v })}
                    />
                  )}
                  {retenus.map((p) => {
                    const m = lecture.valeurs[conversion ? coucheApercu : 'CM'][p.nom]?.[pa.cle]
                    const g = guides[pa.cle]
                    if (!conversion) {
                      const depasse = !!m && !m.inferieur && m.valeur !== null && !!g && m.valeur > g.valeur
                      const lqSup = !!m && m.inferieur && m.valeur !== null && !!g && m.valeur > g.valeur
                      return (
                        <td
                          key={p.nom}
                          className={m?.inferieur ? `tableau__lq${lqSup ? ' tableau__lq-sup' : ''}` : depasse ? 'tableau__depasse' : undefined}
                          title={lqSup ? 'Limite de quantification supérieure à la valeur de comparaison' : undefined}
                        >
                          {m ? virgule(m.brut) : '-'}
                        </td>
                      )
                    }
                    const c = convertir(m, pa, volumeLitres(prelevements[p.nom] ?? SANS_PRELEVEMENT), unite)
                    const depasse = !!c && !c.inferieur && !!g && c.valeur > g.valeur
                    const lqSup = !!c && c.inferieur && !!g && c.valeur > g.valeur
                    return (
                      <ValeursPoint
                        key={p.nom}
                        brut={m ? virgule(m.brut) : '-'}
                        lq={!!m?.inferieur}
                        conc={formatConcentration(c)}
                        depasse={depasse}
                        lqSup={lqSup}
                      />
                    )
                  })}
                </tr>
              </LigneFamille>
            ))}
          </tbody>
        </table>
      </div>

      <p className="legende-apercu">
        <span className="tableau__lq">&lt;0,10</span> inférieur à la LQ
        {!sansReference && (
          <>
            {' '}
            · <span className="tableau__depasse">12</span> supérieur à la valeur de comparaison ·{' '}
            <span className="tableau__lq tableau__lq-sup">&lt;20</span> LQ supérieure à la valeur de comparaison
          </>
        )}
      </p>
    </>
  )
}

function CelluleGuide({
  parametre,
  guide,
  saisie,
  onChange,
}: {
  parametre: Parametre
  guide: Guide | undefined
  saisie: string | undefined
  onChange: (v: string) => void
}) {
  const auto = saisie === undefined || saisie.trim() === ''
  return (
    <>
      <td>
        <input
          className="tableau__guide"
          inputMode="decimal"
          value={saisie ?? ''}
          placeholder={guide ? fr(guide.valeur, 6) : '-'}
          aria-label={`Valeur guide — ${parametre.nom}`}
          onChange={(e) => onChange(e.target.value)}
        />
      </td>
      <td className="tableau__calcule" style={{ textAlign: 'center' }}>
        {auto ? (guide?.source ?? '-') : guide ? 'Saisie' : '-'}
      </td>
    </>
  )
}

function UnitesPoint({ unite, uniteBrute }: { unite: UniteSortie; uniteBrute: string }) {
  return (
    <>
      <th className="tableau__unite">{uniteBrute.replace(/\s+/g, '')}</th>
      <th className="tableau__unite tableau__conc">{unite}</th>
    </>
  )
}

function ValeursPoint({ brut, lq, conc, depasse, lqSup }: { brut: string; lq: boolean; conc: string; depasse: boolean; lqSup: boolean }) {
  return (
    <>
      <td className={lq ? 'tableau__lq' : undefined}>{brut}</td>
      <td
        className={`tableau__conc${lq ? ` tableau__lq${lqSup ? ' tableau__lq-sup' : ''}` : depasse ? ' tableau__depasse' : ''}`}
        title={lqSup ? 'Limite de quantification supérieure à la valeur de comparaison' : undefined}
      >
        {conc}
      </td>
    </>
  )
}

function LigneFamille({ afficher, famille, colonnes, children }: { afficher: boolean; famille: string; colonnes: number; children: ReactNode }) {
  return (
    <>
      {afficher && famille && (
        <tr className="tableau__famille">
          <td colSpan={colonnes}>{famille}</td>
        </tr>
      )}
      {children}
    </>
  )
}
