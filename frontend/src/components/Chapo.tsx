import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'

/**
 * Introduction of a tool page: the first two lines only, the rest on demand.
 * The "Lire la suite" link appears only when the text is actually cut.
 */
export default function Chapo({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLParagraphElement>(null)
  const [ouvert, setOuvert] = useState(false)
  const [coupe, setCoupe] = useState(false)

  useLayoutEffect(() => {
    const p = ref.current
    if (!p || ouvert) return
    const mesurer = () => setCoupe(p.scrollHeight > p.clientHeight + 2)
    mesurer()
    const obs = new ResizeObserver(mesurer)
    obs.observe(p)
    return () => obs.disconnect()
  }, [ouvert])

  return (
    <div className="chapo">
      <p ref={ref} className={ouvert ? 'lede' : 'lede lede--replie'}>
        {children}
      </p>
      {(coupe || ouvert) && (
        <button type="button" className="lien-bouton chapo__suite" onClick={() => setOuvert(!ouvert)} aria-expanded={ouvert}>
          {ouvert ? 'Réduire' : 'Lire la suite'}
        </button>
      )}
    </div>
  )
}
