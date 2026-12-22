import { useEffect, useRef, useState } from 'react'

const basculer = (choix: string[], cle: string) => (choix.includes(cle) ? choix.filter((x) => x !== cle) : [...choix, cle])

/** Families of compounds as chips; none chosen: all of them. */
export function ChoixFamilles({ familles, choix, onChoix }: { familles: string[]; choix: string[]; onChoix: (c: string[]) => void }) {
  if (familles.length < 2) return null
  // A family chosen earlier may be gone with its file.
  const actifs = choix.filter((f) => familles.includes(f))
  return (
    <div className="st-puces" role="group" aria-label="Familles de composés">
      <button type="button" className={`st-puce${actifs.length ? '' : ' st-puce--actif'}`} aria-pressed={!actifs.length} onClick={() => onChoix([])}>
        Toutes les familles
      </button>
      {familles.map((f) => (
        <button key={f || '—'} type="button" className={`st-puce${actifs.includes(f) ? ' st-puce--actif' : ''}`} aria-pressed={actifs.includes(f)} onClick={() => onChoix(basculer(actifs, f))}>
          {f || 'Sans famille'}
        </button>
      ))}
    </div>
  )
}

export interface OptionChoix {
  cle: string
  nom: string
  groupe?: string
}

/** A drop-down list of boxes to tick, with a search; none ticked: all. A group's name ticks the whole group. */
export function ChoixMultiple({ libelle, tous, options, choix, onChoix }: { libelle: string; tous: string; options: OptionChoix[]; choix: string[]; onChoix: (c: string[]) => void }) {
  const [ouvert, setOuvert] = useState(false)
  const [cherche, setCherche] = useState('')
  const cadre = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!ouvert) return
    const dehors = (e: PointerEvent) => {
      if (!cadre.current?.contains(e.target as Node)) setOuvert(false)
    }
    document.addEventListener('pointerdown', dehors)
    return () => document.removeEventListener('pointerdown', dehors)
  }, [ouvert])
  const actifs = choix.filter((c) => options.some((o) => o.cle === c))
  const norme = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  const vus = options.filter((o) => norme(`${o.nom} ${o.groupe ?? ''}`).includes(norme(cherche.trim())))
  const groupes = [...new Set(vus.map((o) => o.groupe))]
  const resume = !actifs.length ? tous : actifs.length <= 2 ? actifs.map((c) => options.find((o) => o.cle === c)!.nom).join(', ') : `${actifs.length} sur ${options.length}`
  return (
    <div
      className="st-choix"
      ref={cadre}
      onKeyDown={(e) => {
        if (e.key === 'Escape') setOuvert(false)
      }}
    >
      <button type="button" className={`st-choix__bouton${actifs.length ? ' st-choix__bouton--filtre' : ''}`} aria-expanded={ouvert} onClick={() => setOuvert(!ouvert)}>
        <span className="st-choix__libelle">{libelle}</span> {resume} <span aria-hidden="true">▾</span>
      </button>
      {ouvert && (
        <div className="st-choix__liste" role="group" aria-label={libelle}>
          <div className="st-choix__tete">
            {options.length > 8 && <input type="search" value={cherche} placeholder="Rechercher…" aria-label={`Rechercher : ${libelle}`} onChange={(e) => setCherche(e.target.value)} />}
            <button type="button" className="btn btn--ghost btn--petit" disabled={!actifs.length} onClick={() => onChoix([])}>
              {tous}
            </button>
          </div>
          {groupes.map((g) => {
            const os = vus.filter((o) => o.groupe === g)
            const complet = os.every((o) => actifs.includes(o.cle))
            return (
              <div key={g ?? '—'}>
                {g !== undefined && (
                  <button
                    type="button"
                    className="st-choix__groupe"
                    onClick={() => onChoix(complet ? actifs.filter((c) => !os.some((o) => o.cle === c)) : [...new Set([...actifs, ...os.map((o) => o.cle)])])}
                  >
                    {g || 'Sans famille'} <span>{complet ? 'tout décocher' : 'tout cocher'}</span>
                  </button>
                )}
                {os.map((o) => (
                  <label key={o.cle} className="st-coche">
                    <input type="checkbox" checked={actifs.includes(o.cle)} onChange={() => onChoix(basculer(actifs, o.cle))} /> {o.nom}
                  </label>
                ))}
              </div>
            )
          })}
          {!vus.length && <p className="st-note">Aucun résultat.</p>}
        </div>
      )}
    </div>
  )
}
