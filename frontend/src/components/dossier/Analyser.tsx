import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { PastilleMatrice } from './JeuDonnees'
import { LIBELLES_MATRICE, MATRICES, ranger, type JeuDonnees as Jeu, type Matrice } from '../../lib/dossier/donnees'
import { quand, type Recette } from '../../lib/dossier/format'
import { fichierDuJeu, type FichierExport } from '../../lib/dossier/inventaire'
import { modifierFiche, signature } from '../../lib/dossier/session'
import { LIBELLES_GROUPE, preparer, SORTIES, type GroupeSortie, type IdSortie, type Sortie } from '../../lib/dossier/sorties'
import { transmettre } from '../../lib/dossier/transmission'

import { dansSelection, type Selection } from '../../lib/dossier/selection'

const pluriel = (n: number, mot: string) => `${n} ${mot}${n > 1 ? 's' : ''}`

/** A standalone page (outside the React app). */
function allerVersPage(page: string) {
  window.location.assign(`${import.meta.env.BASE_URL}${page}`)
}


export default function Analyser({
  jeux,
  rangement,
  place,
  selection,
  setSelection,
  navigate,
  exportsDossier,
  recettes,
  sortieInitiale,
}: {
  jeux: Jeu[]
  rangement: ReturnType<typeof ranger>
  place: Map<string, string | null>
  selection: Selection
  setSelection: (s: Selection) => void
  navigate: ReturnType<typeof useNavigate>
  exportsDossier: FichierExport[]
  recettes: Recette[]
  /** Output chosen on arrival (link « ?vue=analyser&sortie=… » of the home page). */
  sortieInitiale?: IdSortie
}) {
  const [sortie, setSortie] = useState<IdSortie | null>(sortieInitiale ?? null)
  const [ouverture, setOuverture] = useState<{ enCours: boolean; erreur: string | null }>({ enCours: false, erreur: null })
  const toutes = rangement.campagnes.map((c) => c.id)
  const campagnes = selection.campagnes ?? [...toutes, '']
  const candidats = jeux.filter((j) => dansSelection(j, place, { ...selection, exclus: [] }, toutes))
  const choisis = candidats.filter((j) => !selection.exclus.includes(j.id))
  const basculer = <T,>(liste: T[], v: T) => (liste.includes(v) ? liste.filter((x) => x !== v) : [...liste, v])
  const preparations = new Map(SORTIES.map((s) => [s.id, preparer(s.id, choisis, place)]))
  const courante = sortie ? SORTIES.find((s) => s.id === sortie) ?? null : null
  const prep = courante ? preparations.get(courante.id)! : null
  const groupes = (Object.keys(LIBELLES_GROUPE) as GroupeSortie[]).map((g) => ({ g, sorties: SORTIES.filter((s) => s.groupe === g) }))

  async function ouvrir(s: Sortie) {
    const p = preparations.get(s.id)!
    if (!p.possible) return
    setOuverture({ enCours: true, erreur: null })
    // Kept to make it again with the next campaign.
    const recette: Recette = {
      sortie: s.id,
      campagnes: selection.campagnes === null || toutes.every((c) => campagnes.includes(c)) ? null : selection.campagnes,
      matrices: selection.matrices,
      site: selection.site,
      le: new Date().toISOString(),
      par: signature(),
    }
    void modifierFiche((f) => ({ ...f, reglages: { ...f.reglages, recettes: [recette, ...(f.reglages?.recettes ?? []).filter((r) => r.sortie !== s.id)].slice(0, 12) } })).catch(() => undefined)
    try {
      // These two read the dossier themselves.
      if (s.id !== 'modele-3d' && s.id !== 'cartographie') {
        const fichiers: File[] = []
        const manquants: string[] = []
        for (const j of p.jeux) {
          const f = await fichierDuJeu(j)
          if (f) fichiers.push(f)
          else manquants.push(j.fichier)
        }
        if (manquants.length) throw new Error(`fichier${manquants.length > 1 ? 's' : ''} introuvable${manquants.length > 1 ? 's' : ''} dans sources/ : ${manquants.join(', ')}`)
        await transmettre(s.outil, fichiers, p.options)
      }
      if (s.id === 'cartographie') navigate(s.route!, { state: { jeux: p.jeux.map((j) => j.id) } })
      else if (s.route) navigate(s.route)
      else allerVersPage(s.page!)
    } catch (e) {
      setOuverture({ enCours: false, erreur: `Ouverture impossible : ${(e as Error).message}` })
    }
  }

  if (!jeux.length)
    return <p className="dos-vide">Aucune donnée dans le dossier pour l'instant : déposez vos fichiers dans la vue d'ensemble.</p>

  const refaire = (r: Recette) => {
    setSelection({ campagnes: r.campagnes, matrices: r.matrices as Matrice[], site: r.site, exclus: [] })
    setSortie(r.sortie as IdSortie)
  }
  return (
    <div className="dos-analyse">
      {recettes.length > 0 && (
        <section className="dos-controles" aria-label="Refaire une sortie">
          <strong>Refaire avec les données d'aujourd'hui</strong>
          <div className="dos-puces">
            {recettes.map((r) => {
              const sortieR = SORTIES.find((x) => x.id === r.sortie)
              if (!sortieR) return null
              return (
                <button
                  key={r.sortie}
                  type="button"
                  className="dos-puce"
                  title={`Fait ${quand(r.le)} par ${r.par} — ${r.campagnes ? r.campagnes.map((c) => c).join(', ') : 'toutes les campagnes, nouvelles comprises'}`}
                  onClick={() => refaire(r)}
                >
                  {sortieR.titre} · {r.campagnes ? pluriel(r.campagnes.length, 'campagne') : 'toutes les campagnes'}
                </button>
              )
            })}
          </div>
        </section>
      )}
      <div className="dos-colonnes">
        <section className="dos-selection" aria-labelledby="titre-donnees">
          <p className="dos-etape">Étape 1</p>
          <h2 id="titre-donnees" className="dos-h2">
            Les données
          </h2>
          <fieldset className="dos-groupe">
            <legend>Campagnes</legend>
            {rangement.campagnes.map((c) => (
              <label key={c.id} className="dos-case">
                <input type="checkbox" checked={campagnes.includes(c.id)} onChange={() => setSelection({ ...selection, campagnes: basculer(campagnes, c.id) })} />
                <span className="dos-case__titre">{c.libelle}</span>
                <span className="dos-note">{c.regime ? (c.regime === 'HE' ? 'Hautes eaux' : 'Basses eaux') : ''}</span>
              </label>
            ))}
            {rangement.aDater.length > 0 && (
              <label className="dos-case">
                <input type="checkbox" checked={campagnes.includes('')} onChange={() => setSelection({ ...selection, campagnes: basculer(campagnes, '') })} />
                <span className="dos-case__titre">Sans date</span>
                <span className="dos-note">{pluriel(rangement.aDater.length, 'fichier')}</span>
              </label>
            )}
            <label className="dos-case">
              <input type="checkbox" checked={selection.site} onChange={() => setSelection({ ...selection, site: !selection.site })} />
              <span className="dos-case__titre">Données du site</span>
              <span className="dos-note">logs, ouvrages localisés, documents</span>
            </label>
            <div className="dos-mini-actions">
              <button type="button" className="dos-lien" onClick={() => setSelection({ ...selection, campagnes: null })}>
                Toutes
              </button>
              <button type="button" className="dos-lien" onClick={() => setSelection({ ...selection, campagnes: [] })}>
                Aucune
              </button>
            </div>
          </fieldset>
          <fieldset className="dos-groupe">
            <legend>Matrices</legend>
            {MATRICES.map((m) => (
              <label key={m} className="dos-case">
                <input type="checkbox" checked={selection.matrices.includes(m)} onChange={() => setSelection({ ...selection, matrices: basculer(selection.matrices, m) })} />
                <span className={`dos-carre dos-carre--${m}`} aria-hidden="true" />
                <span className="dos-case__titre">{LIBELLES_MATRICE[m]}</span>
                <span className="dos-note">{pluriel(rangement.campagnes.filter((c) => c.matrices[m]).length, 'campagne')}</span>
              </label>
            ))}
          </fieldset>
          <fieldset className="dos-groupe">
            <legend>
              Fichiers retenus ({choisis.length} / {candidats.length})
            </legend>
            {candidats.length ? (
              <ul className="dos-fichiers">
                {candidats.map((j) => (
                  <li key={j.id}>
                    <label className="dos-case dos-case--fichier">
                      <input type="checkbox" checked={!selection.exclus.includes(j.id)} onChange={() => setSelection({ ...selection, exclus: basculer(selection.exclus, j.id) })} />
                      <PastilleMatrice jeu={j} />
                      <span className="dos-case__fichier">{j.fichier}</span>
                    </label>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="dos-note">Aucun fichier ne correspond.</p>
            )}
          </fieldset>
        </section>

        <section className="dos-sorties" aria-labelledby="titre-sorties">
          <p className="dos-etape">Étape 2</p>
          <h2 id="titre-sorties" className="dos-h2">
            Ce que vous voulez en faire
          </h2>
          <p className="dos-note">Les sorties s'adaptent aux données choisies ; celles qui ne sont pas possibles disent ce qui manque. L'outil s'ouvre avec les fichiers déjà chargés.</p>
          {groupes.map(({ g, sorties }) => (
            <div key={g} className="dos-groupe-sorties">
              <p className={`dos-groupe-sorties__titre dos-groupe-sorties__titre--${g}`}>{LIBELLES_GROUPE[g]}</p>
              <div className="dos-grille-sorties">
                {sorties.map((s) => {
                  const p = preparations.get(s.id)!
                  return (
                    <button key={s.id} type="button" className={`dos-sortie${p.possible ? '' : ' dos-sortie--impossible'}`} aria-pressed={sortie === s.id} onClick={() => setSortie(s.id)}>
                      <span className="dos-sortie__titre">{s.titre}</span>
                      <span className="dos-sortie__texte">{s.description}</span>
                      <span className={`dos-sortie__etat${p.possible ? ' dos-sortie__etat--ok' : ''}`}>{p.possible ? `Disponible · ${s.produit}` : p.raison}</span>
                    </button>
                  )
                })}
              </div>
            </div>
          ))}
        </section>
      </div>

      <section className="dos-barre" aria-label="Sortie choisie">
        <div className="dos-barre__texte">
          <p className="dos-barre__eyebrow">Sortie choisie</p>
          <p className="dos-barre__titre">{courante ? courante.titre : 'Aucune'}</p>
          <p className="dos-barre__detail">
            {!courante || !prep
              ? 'Cochez les données (étape 1) puis choisissez ce que vous voulez en faire (étape 2).'
              : !choisis.length
                ? 'Aucune donnée retenue : cochez des campagnes, des matrices ou les données du site.'
                : prep.possible
                  ? prep.resume
                  : `Pas encore possible : ${prep.raison}`}
          </p>
        </div>
        {courante && prep?.possible && choisis.length > 0 && (
          <button type="button" className="btn" disabled={ouverture.enCours} onClick={() => void ouvrir(courante)}>
            {ouverture.enCours ? 'Ouverture…' : courante.id === 'modele-3d' ? 'Ouvrir le modèle' : 'Ouvrir avec ces données'}
          </button>
        )}
      </section>
      {ouverture.erreur && <p className="alerte">{ouverture.erreur}</p>}
      <p className="dos-note">
        Les classeurs et figures produits par les outils sont rangés dans le dossier (exports/){exportsDossier.length ? ` : ${pluriel(exportsDossier.length, 'fichier')} à ce jour` : ''}.
      </p>
    </div>
  )
}
