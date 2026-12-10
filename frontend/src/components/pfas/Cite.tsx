import type { MouseEvent } from 'react'
import { numero, reference } from '../../lib/pfas/references'

/**
 * The site uses a hash router: a plain "#ref-…" link would change the page.
 * Scroll to the reference instead, unfolding the bibliography if it is closed.
 */
function allerA(e: MouseEvent<HTMLAnchorElement>, id: string) {
  const cible = document.getElementById(`ref-${id}`)
  if (!cible) return
  e.preventDefault()
  for (let d = cible.closest('details'); d; d = d.parentElement?.closest('details') ?? null) d.open = true
  cible.scrollIntoView({ behavior: 'smooth', block: 'center' })
}

/** Numbered call to the bibliography at the bottom of the page: [3, 7]. */
export function Cite({ ids }: { ids: string[] }) {
  const tries = [...new Set(ids)].sort((a, b) => numero(a) - numero(b))
  if (!tries.length) return null
  return (
    <sup className="pfas-cite">
      [
      {tries.map((id, i) => (
        <span key={id}>
          {i > 0 && ', '}
          <a href={`#ref-${id}`} title={reference(id).court} onClick={(e) => allerA(e, id)}>
            {numero(id)}
          </a>
        </span>
      ))}
      ]
    </sup>
  )
}

/** "Brusseau et al., 2020 [6]" — the short form, for running text. */
export function Auteur({ id }: { id: string }) {
  return (
    <>
      {reference(id).court}
      <Cite ids={[id]} />
    </>
  )
}
