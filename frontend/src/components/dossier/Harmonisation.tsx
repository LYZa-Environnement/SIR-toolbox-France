import { useMemo, useState } from 'react'
import { LIBELLES_FAMILLE } from '../../lib/dossier/association'
import { associationsAEcrire, LIBELLES_MOTIF, proposerHarmonisation } from '../../lib/dossier/harmonisation'
import { modifierJeu } from '../../lib/dossier/inventaire'
import { cleOuvrage } from '../../lib/dossier/points'
import { useContexteDossier } from './contexte'

const pluriel = (n: number, mot: string) => `${n} ${mot}${n > 1 ? 's' : ''}`
const annee = (d: string) => d.slice(0, 4)

/**
 * The wells read from the samples' names (harmonisation.ts), proposed when
 * lab files are dropped and in the wells' tab while some sample is placed
 * neither on a point nor by hand: each name in the files, its campaigns and
 * the proposed well — changeable — then applied to every dataset at once.
 * `cible`: the datasets just dropped; the proposal shows only if it
 * concerns one of them (it still covers the whole dossier).
 */
export default function Harmonisation({ cible }: { cible?: string[] }) {
  const { ref, jeux } = useContexteDossier()
  const h = useMemo(() => proposerHarmonisation(jeux, ref), [jeux, ref])
  const [choix, setChoix] = useState<Record<string, string>>({})
  const [enCours, setEnCours] = useState(false)
  const [erreur, setErreur] = useState<string | null>(null)
  const [masque, setMasque] = useState(false)

  const lignes = h.aAppliquer
  const concerne = !cible || lignes.some((e) => e.jeux.some((id) => cible.includes(id)))
  if (masque || !lignes.length || !concerne) return null

  const ouvrageDe = (echantillon: string, propose: string) => choix[echantillon] ?? propose
  const finaux = lignes.map((e) => ({ ...e, ouvrage: ouvrageDe(e.echantillon, e.ouvrage).trim() }))
  const ouvrages = new Map<string, string>()
  for (const e of finaux) if (e.ouvrage && !ouvrages.has(cleOuvrage(e.ouvrage))) ouvrages.set(cleOuvrage(e.ouvrage), e.ouvrage)
  const sans = finaux.filter((e) => !e.ouvrage).length
  const rapproches = finaux.filter((e) => e.ouvrage && cleOuvrage(e.ouvrage) !== cleOuvrage(e.actuel ?? '')).length
  const familleDe = (nom: string) => h.ouvrages.find((p) => p.nom === nom)?.famille
  const suggestions = [...new Set([...ref.map((p) => p.nom), ...h.ouvrages.map((p) => p.nom)])].sort((a, b) => a.localeCompare(b, 'fr', { numeric: true }))

  async function appliquer() {
    setEnCours(true)
    setErreur(null)
    try {
      const parJeu = associationsAEcrire(jeux, finaux)
      for (const [id, associations] of parJeu) await modifierJeu(id, { associations })
    } catch (e) {
      setErreur(`Harmonisation interrompue : ${(e as Error).message}`)
    } finally {
      setEnCours(false)
    }
  }

  return (
    <section className="dos-carte dos-harmonisation" aria-labelledby="titre-harmonisation">
      <div className="dos-carte__entete">
        <h2 id="titre-harmonisation" className="dos-h2">
          Harmoniser les noms d’ouvrages
        </h2>
      </div>
      <p className="dos-note">
        Les échantillons de vos fichiers ne portent pas toujours le nom de leur ouvrage de la même façon d’une campagne à l’autre (« PZ1 », « Pz1 »,
        « Pz9-20241217-J1-1200 »…), et aucun point du dossier ne permet de les reconnaître. Proposition : {pluriel(lignes.length, 'nom')} d’échantillons →{' '}
        {pluriel(ouvrages.size, 'ouvrage')}
        {sans ? `, ${sans} laissé${sans > 1 ? 's' : ''} sans ouvrage (blancs, doublons)` : ''}
        {rapproches ? `, dont ${pluriel(rapproches, 'nom')} rapproché${rapproches > 1 ? 's' : ''} d’un autre` : ''}. Corrigez un ouvrage en tapant son nom (le
        même nom réunit deux lignes ; vide : aucun ouvrage), puis appliquez : tous les fichiers du dossier sont concernés, et tout reste modifiable dans
        l’onglet Ouvrages.
      </p>
      <div className="dos-table-boite" style={{ maxHeight: '26rem' }}>
        <table className="dos-table dos-table--compacte">
          <thead>
            <tr>
              <th scope="col">Nom dans les fichiers</th>
              <th scope="col">Campagnes</th>
              <th scope="col">Ouvrage</th>
              <th scope="col">Pourquoi</th>
            </tr>
          </thead>
          <tbody>
            {finaux.map((e) => {
              const change = !!e.ouvrage && cleOuvrage(e.ouvrage) !== cleOuvrage(e.echantillon)
              const f = e.ouvrage ? familleDe(e.ouvrage) : undefined
              return (
                <tr key={e.echantillon}>
                  <td>{e.echantillon}</td>
                  <td className="dos-note">
                    {e.dates.length > 1 ? `${e.dates.length} (${annee(e.dates[0])}–${annee(e.dates[e.dates.length - 1])})` : e.dates[0] ? e.dates[0].split('-').reverse().join('/') : '—'}
                  </td>
                  <td>
                    <input
                      type="text"
                      list="harmonisation-ouvrages"
                      value={e.ouvrage}
                      placeholder="aucun ouvrage"
                      aria-label={`Ouvrage de l’échantillon ${e.echantillon}`}
                      style={{ width: '9rem', fontWeight: change ? 600 : undefined }}
                      onChange={(ev) => setChoix((c) => ({ ...c, [e.echantillon]: ev.target.value }))}
                    />
                    {f && f !== 'autre' && <span className="dos-note"> {LIBELLES_FAMILLE[f]}</span>}
                  </td>
                  <td className="dos-note">
                    {choix[e.echantillon] !== undefined ? 'modifié' : e.motif === 'racine' ? (change ? `rapproché de ${e.ouvrage}` : 'nom repris') : LIBELLES_MOTIF[e.motif]}
                    {e.suffixe && choix[e.echantillon] === undefined && ` · « ${e.suffixe} » après le nom : autre ouvrage ou doublon ?`}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
        <datalist id="harmonisation-ouvrages">
          {suggestions.map((n) => (
            <option key={n} value={n} />
          ))}
        </datalist>
      </div>
      {erreur && <p className="alerte">{erreur}</p>}
      <div className="dos-actions" style={{ marginTop: '0.75rem' }}>
        <button type="button" className="btn btn--petit" disabled={enCours} onClick={() => void appliquer()}>
          {enCours ? 'Enregistrement…' : `Appliquer : ${pluriel(ouvrages.size, 'ouvrage')}`}
        </button>
        <button type="button" className="btn btn--petit btn--ghost" disabled={enCours} onClick={() => setMasque(true)}>
          Plus tard
        </button>
      </div>
    </section>
  )
}
