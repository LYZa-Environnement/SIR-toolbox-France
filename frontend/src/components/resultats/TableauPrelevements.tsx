import type { ClipboardEvent, Dispatch, SetStateAction } from 'react'
import { EnTete } from '../Tri'
import { useTri } from '../../lib/tri'
import { debitMoyen, lireNombre, volumeLitres, type Prelevement } from '../../lib/resultats/calc'
import type { Point } from '../../lib/resultats/parse'
import { CHAMPS, SAISIE_VIDE as vide, type Champ, type Saisie } from '../../lib/resultats/saisiePrelevement'

const fr = (x: number, chiffres: number) => x.toLocaleString('fr-FR', { maximumFractionDigits: chiffres })

/**
 * Sampling table of the soil gas samples: duration and flows per sample,
 * entered, pasted from Excel or applied to a selection, with the volume
 * they give. Sortable; a pasted column fills the rows as displayed.
 */
export default function TableauPrelevements({
  points,
  prelevements,
  saisies,
  setSaisies,
  exclus,
  setExclus,
  selection,
  setSelection,
  aAppliquer,
  setAAppliquer,
}: {
  points: Point[]
  prelevements: Record<string, Prelevement>
  saisies: Record<string, Saisie>
  setSaisies: Dispatch<SetStateAction<Record<string, Saisie>>>
  exclus: Record<string, boolean>
  setExclus: (e: Record<string, boolean>) => void
  selection: Record<string, boolean>
  setSelection: (s: Record<string, boolean>) => void
  aAppliquer: Saisie
  setAAppliquer: (s: Saisie) => void
}) {
  const selectionnes = points.filter((p) => selection[p.nom])
  const toutSelectionne = points.length > 0 && selectionnes.length === points.length

  function modifier(nom: string, champ: Champ, valeur: string) {
    setSaisies((s) => ({ ...s, [nom]: { ...vide, ...s[nom], [champ]: valeur } }))
  }

  const triPrelevement = useTri(points, {
    nom: (p) => p.nom,
    duree: (p) => prelevements[p.nom]?.duree,
    debitDebut: (p) => prelevements[p.nom]?.debitDebut,
    debitFin: (p) => prelevements[p.nom]?.debitFin,
    debit: (p) => debitMoyen(prelevements[p.nom]),
    volume: (p) => volumeLitres(prelevements[p.nom]),
    inclus: (p) => (exclus[p.nom] ? 0 : 1),
  })

  function coller(e: ClipboardEvent<HTMLInputElement>, ligne: number, champ: Champ) {
    const texte = e.clipboardData.getData('text')
    if (!/[\n\t]/.test(texte.trim())) return
    e.preventDefault()
    const lignes = texte.replace(/\r/g, '').replace(/\n$/, '').split('\n').map((l) => l.split('\t'))
    const debut = CHAMPS.findIndex((c) => c.champ === champ)
    setSaisies((s) => {
      const suite = { ...s }
      lignes.forEach((cols, i) => {
        const p = triPrelevement.tries[ligne + i]
        if (!p) return
        cols.forEach((v, j) => {
          const c = CHAMPS[debut + j]
          if (c) suite[p.nom] = { ...vide, ...suite[p.nom], [c.champ]: v.trim() }
        })
      })
      return suite
    })
  }

  function appliquer(cibles: string[]) {
    setSaisies((s) => {
      const suite = { ...s }
      for (const nom of cibles) {
        const actuel = { ...vide, ...suite[nom] }
        for (const { champ } of CHAMPS) if (aAppliquer[champ].trim()) actuel[champ] = aAppliquer[champ].trim()
        suite[nom] = actuel
      }
      return suite
    })
  }

  return (
          <div className="tableau-defile">
            <table className="tableau">
              <thead>
                <tr>
                  <th style={{ width: '2.5rem' }}>
                    <input
                      type="checkbox"
                      checked={toutSelectionne}
                      aria-label="Sélectionner tous les échantillons"
                      onChange={(e) => setSelection(Object.fromEntries(points.map((p) => [p.nom, e.target.checked])))}
                    />
                  </th>
                  <EnTete cle="nom" tri={triPrelevement.tri} onTrier={triPrelevement.trier}>
                    Échantillon
                  </EnTete>
                  {CHAMPS.map((c) => (
                    <EnTete key={c.champ} cle={c.champ} tri={triPrelevement.tri} onTrier={triPrelevement.trier} title={c.aide}>
                      {c.libelle}
                    </EnTete>
                  ))}
                  <EnTete cle="debit" tri={triPrelevement.tri} onTrier={triPrelevement.trier}>
                    Débit retenu (L/min)
                  </EnTete>
                  <EnTete cle="volume" tri={triPrelevement.tri} onTrier={triPrelevement.trier}>
                    Volume (L)
                  </EnTete>
                  <EnTete cle="volume" tri={triPrelevement.tri} onTrier={triPrelevement.trier}>
                    Volume (m³)
                  </EnTete>
                  <EnTete cle="inclus" tri={triPrelevement.tri} onTrier={triPrelevement.trier}>
                    Dans le tableau
                  </EnTete>
                </tr>
                <tr className="tableau__tous">
                  <td />
                  <td>Valeurs à appliquer</td>
                  {CHAMPS.map((c) => (
                    <td key={c.champ}>
                      <input
                        inputMode="decimal"
                        value={aAppliquer[c.champ]}
                        aria-label={`${c.libelle} à appliquer`}
                        onChange={(e) => setAAppliquer({ ...aAppliquer, [c.champ]: e.target.value })}
                      />
                    </td>
                  ))}
                  <td colSpan={4}>
                    <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'nowrap' }}>
                      <button
                        type="button"
                        className="btn btn--petit"
                        disabled={!selectionnes.length}
                        onClick={() => appliquer(selectionnes.map((p) => p.nom))}
                      >
                        Appliquer à la sélection ({selectionnes.length})
                      </button>
                      <button type="button" className="btn btn--petit btn--ghost" onClick={() => appliquer(points.map((p) => p.nom))}>
                        Appliquer à tous
                      </button>
                    </div>
                  </td>
                </tr>
              </thead>
              <tbody>
                {triPrelevement.tries.map((p, i) => {
                  const pr = prelevements[p.nom]
                  const debit = debitMoyen(pr)
                  const vol = volumeLitres(pr)
                  return (
                    <tr key={p.nom} className={`${exclus[p.nom] ? 'tableau__exclu' : ''}${selection[p.nom] ? ' tableau__selection' : ''}`}>
                      <td style={{ textAlign: 'center' }}>
                        <input
                          type="checkbox"
                          checked={!!selection[p.nom]}
                          aria-label={`Sélectionner ${p.nom}`}
                          onChange={(e) => setSelection({ ...selection, [p.nom]: e.target.checked })}
                        />
                      </td>
                      <th scope="row">{p.nom}</th>
                      {CHAMPS.map((c) => (
                        <td key={c.champ}>
                          <input
                            inputMode="decimal"
                            value={saisies[p.nom]?.[c.champ] ?? ''}
                            aria-label={`${c.libelle} — ${p.nom}`}
                            aria-invalid={!!saisies[p.nom]?.[c.champ] && lireNombre(saisies[p.nom][c.champ]) === null}
                            onChange={(e) => modifier(p.nom, c.champ, e.target.value)}
                            onPaste={(e) => coller(e, i, c.champ)}
                          />
                        </td>
                      ))}
                      <td className="tableau__calcule">{debit === null ? '—' : fr(debit, 3)}</td>
                      <td className="tableau__calcule">{vol === null ? '—' : fr(vol, 1)}</td>
                      <td className="tableau__calcule">{vol === null ? '—' : fr(vol / 1000, 4)}</td>
                      <td style={{ textAlign: 'center' }}>
                        <input
                          type="checkbox"
                          checked={!exclus[p.nom]}
                          aria-label={`Inclure ${p.nom} dans le tableau`}
                          onChange={(e) => setExclus({ ...exclus, [p.nom]: !e.target.checked })}
                        />
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
  )
}
