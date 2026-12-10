import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { LIBELLES_MATRICE, LIBELLES_TYPE, type Matrice, type TypeJeu } from '../../lib/dossier/donnees'
import { ajouterAuDossier, DepotPartiel } from '../../lib/dossier/inventaire'
import { messageErreur } from '../../lib/dossier/acces'
import type { Reconnu } from '../../lib/dossier/reconnaissance'
import { dossierOuvert } from '../../lib/dossier/session'
import type { OptionsResultats } from '../../lib/dossier/sorties'
import { transmettre } from '../../lib/dossier/transmission'

interface Lu {
  fichier: File
  reconnu: Reconnu | null
}

/** The tool that reads a kind of file, and what to hand it. */
function outilPour(type: TypeJeu, matrice: Matrice | null): { outil: string; titre: string; route?: string; page?: string } | null {
  switch (type) {
    case 'labo':
      if (matrice === 'rejet') return { outil: 'conformite-rejets', titre: 'Conformité des rejets', route: '/conformite-rejets' }
      return { outil: 'resultats-labo', titre: 'Résultats labo', route: '/resultats-labo' }
    case 'fiches':
    case 'historique':
      return { outil: 'suivi-temporel', titre: 'Suivi temporel', route: '/suivi-temporel' }
    case 'logs':
      return { outil: 'logs-forage', titre: 'Logs de forage', route: '/logs-forage' }
    case 'points':
      return { outil: 'points', titre: "Points d'investigation", route: '/points' }
    case 'chromato':
      return { outil: 'chromatogrammes', titre: 'Chromatogrammes', route: '/chromatogrammes' }
    case 'livrable':
      return { outil: 'verification-livrables', titre: 'Vérification de livrables', route: '/verification-livrables' }
    default:
      return null
  }
}

function optionsPour(outil: string, lus: Lu[]): unknown {
  if (outil === 'resultats-labo') {
    const m = lus[0].reconnu?.matrice
    const options: OptionsResultats = {
      matrice: m === 'sol' ? 'sol' : m === 'gaz' || m === 'air' ? 'air' : 'eau',
      ...(m === 'gaz' ? { milieu: 'gaz du sol' as const } : m === 'air' ? { milieu: 'air intérieur' as const } : {}),
      principale: { indices: lus.map((_, i) => i), date: lus[0].reconnu?.date ?? '', regime: null, libelle: '' },
      autres: [],
      fiches: [],
    }
    return options
  }
  if (outil === 'conformite-rejets') return { milieu: /^Rejet air/.test(lus[0].reconnu?.resume ?? '') ? 'air' : 'eau' }
  if (outil === 'logs-forage') return { logs: lus.map((_, i) => i), labo: [] }
  return null
}

/**
 * Files dropped anywhere on a page, outside a tool's own drop zone: the
 * app says what they are and offers to file them in the dossier, or to
 * open them in the tool that reads them.
 */
export default function DepotGlobal() {
  const navigate = useNavigate()
  const [survol, setSurvol] = useState(false)
  const [lus, setLus] = useState<Lu[] | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [occupe, setOccupe] = useState(false)

  useEffect(() => {
    let sortie: ReturnType<typeof setTimeout> | undefined
    const avecFichiers = (e: DragEvent) => !!e.dataTransfer && [...e.dataTransfer.types].includes('Files')
    const dessus = (e: DragEvent) => {
      if (!avecFichiers(e)) return
      // Without this, a file dropped beside a drop zone opens in the browser and the page is lost.
      e.preventDefault()
      clearTimeout(sortie)
      setSurvol(true)
      sortie = setTimeout(() => setSurvol(false), 250)
    }
    const lache = (e: DragEvent) => {
      setSurvol(false)
      if (!avecFichiers(e)) return
      // A tool's own drop zone has taken the files.
      if (e.defaultPrevented) return
      e.preventDefault()
      const fichiers = [...(e.dataTransfer?.files ?? [])]
      if (!fichiers.length) return
      setMessage(null)
      setLus(fichiers.map((fichier) => ({ fichier, reconnu: null })))
      void import('../../lib/lecture/lire').then(async ({ lire }) => {
        const r: Lu[] = []
        for (const fichier of fichiers) r.push({ fichier, reconnu: await lire('reconnaitre', fichier).catch(() => null) })
        setLus(r)
      })
    }
    window.addEventListener('dragover', dessus)
    window.addEventListener('drop', lache)
    return () => {
      window.removeEventListener('dragover', dessus)
      window.removeEventListener('drop', lache)
    }
  }, [])

  const fermer = () => {
    setLus(null)
    setMessage(null)
  }
  const prets = lus?.every((l) => l.reconnu) ?? false
  const premier = lus?.find((l) => l.reconnu && outilPour(l.reconnu.type, l.reconnu.matrice))
  const cible = premier?.reconnu ? outilPour(premier.reconnu.type, premier.reconnu.matrice) : null
  const memes = cible && lus ? lus.filter((l) => l.reconnu && outilPour(l.reconnu.type, l.reconnu.matrice)?.outil === cible.outil) : []
  const dansDossier = !!dossierOuvert()

  async function ranger() {
    if (!lus) return
    setOccupe(true)
    try {
      await ajouterAuDossier(lus.map((l) => ({ fichier: l.fichier })))
      fermer()
      navigate('/dossier')
    } catch (e) {
      setMessage(e instanceof DepotPartiel ? e.message : `Rangement impossible : ${messageErreur(e)}`)
    } finally {
      setOccupe(false)
    }
  }

  async function ouvrir() {
    if (!cible || !memes.length) return
    setOccupe(true)
    try {
      await transmettre(cible.outil, memes.map((l) => l.fichier), optionsPour(cible.outil, memes))
      fermer()
      navigate(cible.route!)
    } catch (e) {
      setMessage(`Ouverture impossible : ${(e as Error).message}`)
    } finally {
      setOccupe(false)
    }
  }

  return (
    <>
      {survol && !lus && (
        <div className="depot-global__voile" aria-hidden="true">
          <span>Lâchez les fichiers : ils seront reconnus, puis rangés dans le dossier ou ouverts dans l'outil qui les lit.</span>
        </div>
      )}
      {lus && (
        <div className="depot-global__fond" role="presentation" onClick={fermer}>
          <div className="depot-global" role="dialog" aria-modal="true" aria-labelledby="titre-depot-global" onClick={(e) => e.stopPropagation()}>
            <h2 id="titre-depot-global" className="dos-h3">
              {lus.length} fichier{lus.length > 1 ? 's' : ''} déposé{lus.length > 1 ? 's' : ''}
            </h2>
            <ul className="depot-global__liste">
              {lus.map((l) => (
                <li key={l.fichier.name}>
                  <strong>{l.fichier.name}</strong>
                  <span className="dos-note">
                    {l.reconnu
                      ? `${LIBELLES_TYPE[l.reconnu.type]}${l.reconnu.matrice && l.reconnu.type !== 'points' ? ` · ${LIBELLES_MATRICE[l.reconnu.matrice]}` : ''}${l.reconnu.resume ? ` · ${l.reconnu.resume}` : ''}`
                      : 'lecture…'}
                  </span>
                </li>
              ))}
            </ul>
            {message && <p className="alerte">{message}</p>}
            <div className="dos-actions">
              {dansDossier && (
                <button type="button" className="btn btn--petit" disabled={!prets || occupe} onClick={() => void ranger()}>
                  Ranger dans le dossier
                </button>
              )}
              {cible && (
                <button type="button" className={`btn btn--petit${dansDossier ? ' btn--ghost' : ''}`} disabled={!prets || occupe} onClick={() => void ouvrir()}>
                  Ouvrir dans {cible.titre}
                  {memes.length < lus.length ? ` (${memes.length})` : ''}
                </button>
              )}
              <button type="button" className="dos-lien" onClick={fermer}>
                Annuler
              </button>
            </div>
            {prets && !cible && <p className="dos-note">Aucun outil ne lit ce type de fichier.</p>}
            {!dansDossier && <p className="dos-note">Ouvrez un dossier pour y ranger les fichiers ; sans dossier, ils s'ouvrent dans l'outil à la volée.</p>}
          </div>
        </div>
      )}
    </>
  )
}
