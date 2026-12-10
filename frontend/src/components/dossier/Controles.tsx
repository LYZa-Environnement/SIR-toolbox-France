import { useMemo, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { type JeuDonnees as Jeu } from '../../lib/dossier/donnees'
import ChoixPoint from './ChoixPoint'
import { useContexteDossier } from './contexte'
import { libelleProfondeur, profondeurDe } from '../../lib/dossier/association'
import { cleOuvrage, type Controle } from '../../lib/dossier/controles'
import { pointDuJeu } from '../../lib/dossier/ouvrage'
import { modifierJeu } from '../../lib/dossier/inventaire'

const pluriel = (n: number, mot: string) => `${n} ${mot}${n > 1 ? 's' : ''}`

const LIBELLES_CONTROLE: Record<Controle['type'], string> = {
  inconnu: 'Échantillon sans ouvrage',
  suffixe: 'À confirmer',
  associe: 'Associé',
  'sans-ouvrage': 'Sans ouvrage',
  famille: "Type d'ouvrage",
  unites: 'Unités',
  doublon: 'Doublon',
}

/** One part of the checks, folded or not; its title says how many. */
function Partie({ titre, nombre, ouvert, basculer, children }: { titre: string; nombre: number; ouvert: boolean; basculer: () => void; children: ReactNode }) {
  return (
    <div className="dos-partie">
      <button type="button" className="dos-partie__tete" aria-expanded={ouvert} onClick={basculer}>
        <span>
          {titre} <span className="dos-partie__nombre">{nombre}</span>
        </span>
        <span aria-hidden="true">{ouvert ? '▾' : '▸'}</span>
      </button>
      {ouvert && <div className="dos-partie__corps">{children}</div>}
    </div>
  )
}

/**
 * The checks of the dossier's data, always within reach: what to look at
 * (lab samples matching no well or sampling point, a well of another kind
 * than the matrix, units, duplicates), every sample matched to a well — by
 * the tool or by hand — and the samples left without one; each can be
 * changed or set back to the automatic match.
 */
export function ListeControles({ controles, voirOuvrage, titre, replie = false }: { controles: Controle[]; voirOuvrage: (nom: string) => void; titre: string; replie?: boolean }) {
  const { ref, jeux } = useContexteDossier()
  const alertes = controles.filter((c) => c.type === 'inconnu' || c.type === 'suffixe' || c.type === 'famille' || c.type === 'unites' || c.type === 'doublon')
  const associes = controles.filter((c) => c.type === 'associe')
  const sans = controles.filter((c) => c.type === 'sans-ouvrage')
  const [ouvert, setOuvert] = useState(!replie || alertes.length > 0)
  const [parties, setParties] = useState<Record<string, boolean>>({ alertes: true, associes: false, sans: false })
  const [filtre, setFiltre] = useState('')
  const [erreur, setErreur] = useState<string | null>(null)
  const basculer = (k: string) => setParties((p) => ({ ...p, [k]: !p[k] }))
  /** The sample goes to the well in every dataset where it was met. */
  async function attribuer(c: Controle, ouvrage: string) {
    setErreur(null)
    try {
      for (const j of jeux.filter((x) => c.jeux.includes(x.id))) await modifierJeu(j.id, { associations: { ...j.associations, [c.echantillon!]: ouvrage } })
    } catch (e) {
      setErreur((e as Error).message)
    }
  }
  const inconnus = alertes.filter((c) => c.type === 'inconnu' && c.suggestions?.length)
  async function toutAttribuer() {
    for (const c of inconnus) await attribuer(c, c.suggestions![0])
  }
  const q = filtre.trim().toLowerCase()
  const filtrer = (l: Controle[]) => (q ? l.filter((c) => `${c.echantillon} ${c.ouvrage ?? ''}`.toLowerCase().includes(q)) : l)
  const choix = (c: Controle, valeur?: string, invite?: string) => (
    <ChoixPoint echantillon={c.echantillon!} jeux={jeux.filter((j) => c.jeux.includes(j.id))} points={ref} matrice={c.matrice ?? null} suggestions={c.suggestions} valeur={valeur} invite={invite} compact />
  )
  const nbFichiers = (c: Controle) => `${c.jeux.length} fichier${c.jeux.length > 1 ? 's' : ''}`
  if (!controles.length && replie) return null

  return (
    <section className="dos-controles" aria-label={titre}>
      <div className="dos-titre-ligne">
        <span>
          <strong>{titre}</strong>
          <span className="dos-note">
            {' '}
            · {alertes.length ? `${alertes.length} à regarder` : 'rien à regarder'}
            {associes.length ? ` · ${pluriel(associes.length, 'échantillon')} associé${associes.length > 1 ? 's' : ''} à un ouvrage` : ''}
            {sans.length ? ` · ${sans.length} laissé${sans.length > 1 ? 's' : ''} sans ouvrage` : ''}
          </span>
        </span>
        <button type="button" className="dos-lien" aria-expanded={ouvert} onClick={() => setOuvert((o) => !o)}>
          {ouvert ? 'Masquer' : 'Voir et modifier'}
        </button>
      </div>
      {erreur && <p className="alerte">{erreur}</p>}
      {ouvert && (
        <>
          {(associes.length > 8 || sans.length > 8) && (
            <label className="champ dos-champ-court">
              Chercher un échantillon ou un ouvrage
              <input type="search" value={filtre} placeholder="PZ3, AP20bis…" onChange={(e) => setFiltre(e.target.value)} />
            </label>
          )}
          {alertes.length > 0 && (
            <Partie titre="À regarder" nombre={alertes.length} ouvert={parties.alertes} basculer={() => basculer('alertes')}>
              {inconnus.length > 1 && (
                <div className="dos-actions">
                  <button type="button" className="btn btn--petit btn--ghost" onClick={() => void toutAttribuer()}>
                    Associer les {inconnus.length} échantillons à l'ouvrage proposé
                  </button>
                  <span className="dos-note">({inconnus.map((c) => `${c.echantillon} → ${c.suggestions![0]}`).join(', ')})</span>
                </div>
              )}
              <ul className="dos-liste-controles">
                {filtrer(alertes).map((c, i) => (
                  <li key={i} className={`dos-controle dos-controle--${c.type}`}>
                    <span className="dos-controle__type">{LIBELLES_CONTROLE[c.type]}</span>
                    <span>{c.message}</span>
                    {(c.type === 'inconnu' || c.type === 'famille' || c.type === 'suffixe') && (
                      <span className="dos-actions dos-attribution">
                        {c.suggestions?.[0] && c.type !== 'suffixe' && (
                          <button type="button" className="btn btn--petit" onClick={() => void attribuer(c, c.suggestions![0])}>
                            Associer à {c.suggestions[0]}
                          </button>
                        )}
                        {(c.type === 'famille' || c.type === 'suffixe') && (
                          <button type="button" className={`btn btn--petit${c.type === 'suffixe' ? '' : ' btn--ghost'}`} onClick={() => void attribuer(c, c.ouvrage!)}>
                            Oui, {c.ouvrage}
                          </button>
                        )}
                        {choix(c)}
                        {c.type === 'inconnu' && (
                          <Link to="/points" title="Un nouvel ouvrage : ajoutez-le aux points d'investigation">
                            Nouvel ouvrage ?
                          </Link>
                        )}
                        {c.type === 'suffixe' && (
                          <Link to="/points" title={`Si ${c.ouvrage}${c.suffixe} est un ouvrage à part : ajoutez-le aux points d'investigation, l'échantillon s'y rattachera`}>
                            Un autre ouvrage ({c.ouvrage}
                            {c.suffixe}) ?
                          </Link>
                        )}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            </Partie>
          )}
          {associes.length > 0 && (
            <Partie titre="Échantillons associés à un ouvrage" nombre={associes.length} ouvert={parties.associes} basculer={() => basculer('associes')}>
              <p className="dos-note">Chaque échantillon du laboratoire et l'ouvrage ou le point de prélèvement auquel il est rattaché, automatiquement ou par vous : changez-le, ou revenez à l'association automatique.</p>
              <div className="dos-table-boite">
                <table className="dos-table dos-table--compacte">
                  <thead>
                    <tr>
                      <th scope="col">Échantillon (laboratoire)</th>
                      <th scope="col">Ouvrage / point de prélèvement</th>
                      <th scope="col">Profondeur</th>
                      <th scope="col">Association</th>
                      <th scope="col">Changer</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filtrer(associes).map((c) => (
                      <tr key={`${c.echantillon}→${c.ouvrage}`}>
                        <td>
                          {c.echantillon}
                          <span className="dos-note"> · {nbFichiers(c)}</span>
                        </td>
                        <td>
                          <button type="button" className="dos-lien" onClick={() => voirOuvrage(c.ouvrage!)}>
                            {c.ouvrage}
                          </button>
                        </td>
                        <td className="dos-note">{(() => {
                          const p = profondeurDe(c.echantillon!, c.ouvrage!)
                          return p ? libelleProfondeur(p) : '—'
                        })()}</td>
                        <td className="dos-note">{c.origine === 'choisi' ? 'choisie' : 'automatique'}</td>
                        <td>{choix(c, c.origine === 'choisi' ? c.ouvrage : undefined, 'Changer d’ouvrage…')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Partie>
          )}
          {sans.length > 0 && (
            <Partie titre="Échantillons laissés sans ouvrage" nombre={sans.length} ouvert={parties.sans} basculer={() => basculer('sans')}>
              <p className="dos-note">Blancs, doublons, contrôles : ils restent dans les tableaux, sans être rattachés à un ouvrage.</p>
              <ul className="dos-liste-controles">
                {filtrer(sans).map((c) => (
                  <li key={c.echantillon} className="dos-controle">
                    <span>
                      {c.echantillon} <span className="dos-note">· {nbFichiers(c)}</span>
                    </span>
                    {choix(c, '')}
                  </li>
                ))}
              </ul>
            </Partie>
          )}
          {!controles.length && <p className="dos-note">Rien à signaler : chaque échantillon porte le nom de son ouvrage.</p>}
        </>
      )}
    </section>
  )
}

export function ListeOuvrages({ ouvrages, jeux, points, controles, voir }: { ouvrages: string[]; jeux: Jeu[]; points: { nom: string; famille: string }[]; controles: Controle[]; voir: (nom: string) => void }) {
  const [filtre, setFiltre] = useState('')
  const inconnus = new Set(controles.filter((c) => c.type === 'inconnu').map((c) => c.echantillon))
  const famille = (o: string) => points.find((p) => p.nom === o)?.famille ?? (inconnus.has(o) ? 'inconnu' : 'autre')
  const { ref } = useContexteDossier()
  // Files of each well, counted once.
  const parOuvrage = useMemo(() => {
    const n = new Map<string, number>()
    for (const j of jeux) {
      if (j.type === 'points') continue
      const cles = new Set(j.ouvrages.map((o) => pointDuJeu(j, o, ref)).filter((p): p is string => !!p).map(cleOuvrage))
      for (const c of cles) n.set(c, (n.get(c) ?? 0) + 1)
    }
    return n
  }, [jeux, ref])
  const nbFichiers = (o: string) => parOuvrage.get(cleOuvrage(o)) ?? 0
  const liste = ouvrages.filter((o) => o.toLowerCase().includes(filtre.trim().toLowerCase()))
  if (!ouvrages.length) return <p className="dos-vide">Aucun ouvrage pour l'instant : chargez les points d'investigation ou déposez des rapports du laboratoire.</p>
  return (
    <div className="dos-ouvrages">
      <div className="dos-titre-ligne">
        <h2 className="dos-h2">Ouvrages</h2>
        <label className="champ dos-champ-court">
          Chercher
          <input type="search" value={filtre} placeholder="PZ3, S12…" onChange={(e) => setFiltre(e.target.value)} />
        </label>
      </div>
      <p className="dos-note">
        Ouvrages et points de prélèvement (piézomètres, sondages, piézairs, points de prélèvement d'air…) : cliquez-en un pour ses coordonnées, son log, les résultats
        des échantillons de toutes les campagnes, ses niveaux d'eau et les fichiers où il apparaît.
      </p>
      <div className="dos-grille-ouvrages">
        {liste.map((o) => (
          <button key={o} type="button" className="dos-ouvrage" onClick={() => voir(o)}>
            <span className="dos-ouvrage__nom">{o}</span>
            <span className="dos-note">
              {famille(o) === 'inconnu' ? "absent des points d'investigation" : famille(o) === 'autre' ? '' : famille(o).replace('-', ' ')} {nbFichiers(o) ? `· ${pluriel(nbFichiers(o), 'fichier')}` : ''}
            </span>
          </button>
        ))}
      </div>
    </div>
  )
}
