import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { cadreImage, contenuSvg, FORMATS, versTerrain, type Decalage, type OptionsCarte, type Vue } from '../../lib/cartographie/carte'
import type { Emprise } from '../../lib/cartographie/fonds'

export interface CoucheImage {
  id: string
  url: string
  opacite: number
  emprise: Emprise
}

const MPP_MIN = 0.01
const MPP_MAX = 25

/** One public map: the image shown stays until the next one has arrived. */
function Couche({ couche, vue, format, surEtat }: { couche: CoucheImage; vue: Vue; format: OptionsCarte['format']; surEtat: (id: string, ok: boolean) => void }) {
  const [vu, setVu] = useState<{ url: string; emprise: Emprise } | null>(null)
  const { id, url, emprise } = couche
  useEffect(() => {
    let actif = true
    const img = new Image()
    img.onload = () => {
      if (!actif) return
      setVu({ url, emprise })
      surEtat(id, true)
    }
    img.onerror = () => {
      if (!actif) return
      setVu(null)
      surEtat(id, false)
    }
    img.src = url
    return () => {
      actif = false
    }
  }, [id, url, emprise, surEtat])
  if (!vu) return null
  const b = cadreImage(vu.emprise, vue, format)
  return <image href={vu.url} x={b.x} y={b.y} width={b.l} height={b.h} preserveAspectRatio="none" opacity={couche.opacite} />
}

type Geste =
  | { type: 'carte'; x: number; y: number; vue: Vue; bouge: boolean }
  | { type: 'vignette'; cle: string; x: number; y: number; depart: Decalage; bouge: boolean }

/**
 * The map on screen: moved by dragging, zoomed with the wheel, two fingers
 * or the buttons, each chart moved by dragging it.
 */
export default function CarteInteractive({
  options,
  couches,
  surVue,
  surVignette,
  surClic,
  surEtatCouche,
}: {
  options: OptionsCarte
  couches: CoucheImage[]
  surVue: (v: Vue) => void
  surVignette: (cle: string, d: Decalage) => void
  /** A click on the map itself, in Lambert 93. */
  surClic: (x: number, y: number) => void
  surEtatCouche: (id: string, ok: boolean) => void
}) {
  const { vue, format } = options
  const { l, h } = FORMATS[format]
  const svg = useRef<SVGSVGElement>(null)
  const doigts = useRef(new Map<number, { x: number; y: number }>())
  const geste = useRef<Geste | null>(null)
  const contenu = useMemo(() => ({ __html: contenuSvg(options) }), [options])

  const feuille = useCallback((e: { clientX: number; clientY: number }) => {
    const r = svg.current!.getBoundingClientRect()
    return { x: ((e.clientX - r.left) / r.width) * l, y: ((e.clientY - r.top) / r.height) * h }
  }, [l, h])

  const zoomer = useCallback(
    (facteur: number, X = l / 2, Y = h / 2) => {
      const mpp = Math.min(MPP_MAX, Math.max(MPP_MIN, vue.mpp * facteur))
      // The place under the cursor stays there.
      const [x, y] = versTerrain(vue, format, X, Y)
      surVue({ mpp, cx: x - (X - l / 2) * mpp, cy: y + (Y - h / 2) * mpp })
    },
    [vue, format, l, h, surVue],
  )

  // React's wheel listener is passive: the page would scroll with the map.
  useEffect(() => {
    const el = svg.current
    if (!el) return
    const roue = (e: WheelEvent) => {
      e.preventDefault()
      const p = feuille(e)
      zoomer(Math.exp(Math.max(-60, Math.min(60, e.deltaY)) * 0.003), p.x, p.y)
    }
    el.addEventListener('wheel', roue, { passive: false })
    return () => el.removeEventListener('wheel', roue)
  }, [feuille, zoomer])

  return (
    <div className="cart-carte">
      <svg
        ref={svg}
        className="cart-carte__svg"
        viewBox={`0 0 ${l} ${h}`}
        role="img"
        aria-label={`${options.titre}. Les valeurs sont dans le tableau sous la carte.`}
        onPointerDown={(e) => {
          if (e.button !== 0) return
          e.currentTarget.setPointerCapture(e.pointerId)
          const p = feuille(e)
          doigts.current.set(e.pointerId, p)
          if (doigts.current.size > 1) {
            geste.current = null
            return
          }
          const cle = (e.target as Element).closest?.('[data-vignette]')?.getAttribute('data-vignette')
          geste.current = cle ? { type: 'vignette', cle, ...p, depart: options.decalages[cle] ?? { dx: 0, dy: 0 }, bouge: false } : { type: 'carte', ...p, vue, bouge: false }
        }}
        onPointerMove={(e) => {
          const avant = doigts.current.get(e.pointerId)
          if (!avant) return
          const p = feuille(e)
          if (doigts.current.size === 2) {
            const autre = [...doigts.current].find(([id]) => id !== e.pointerId)![1]
            const [d0, d1] = [Math.hypot(avant.x - autre.x, avant.y - autre.y), Math.hypot(p.x - autre.x, p.y - autre.y)]
            if (d0 > 5 && d1 > 5) zoomer(d0 / d1, (p.x + autre.x) / 2, (p.y + autre.y) / 2)
          }
          doigts.current.set(e.pointerId, p)
          const g = geste.current
          if (!g) return
          const [dx, dy] = [p.x - g.x, p.y - g.y]
          if (!g.bouge && Math.hypot(dx, dy) < 4) return
          g.bouge = true
          if (g.type === 'carte') surVue({ ...g.vue, cx: g.vue.cx - dx * g.vue.mpp, cy: g.vue.cy + dy * g.vue.mpp })
          else surVignette(g.cle, { dx: g.depart.dx + dx, dy: g.depart.dy + dy })
        }}
        onPointerUp={(e) => {
          doigts.current.delete(e.pointerId)
          const g = geste.current
          geste.current = null
          if (g && !g.bouge && g.type === 'carte') surClic(...versTerrain(vue, format, g.x, g.y))
        }}
        onPointerCancel={(e) => {
          doigts.current.delete(e.pointerId)
          geste.current = null
        }}
      >
        <rect width={l} height={h} fill="#ffffff" />
        {couches.map((c) => (
          <Couche key={c.id} couche={c} vue={vue} format={format} surEtat={surEtatCouche} />
        ))}
        <g dangerouslySetInnerHTML={contenu} />
      </svg>
      <div className="cart-carte__zoom" role="group" aria-label="Zoom">
        <button type="button" aria-label="Zoomer" onClick={() => zoomer(1 / 1.4)}>
          +
        </button>
        <button type="button" aria-label="Dézoomer" onClick={() => zoomer(1.4)}>
          −
        </button>
      </div>
    </div>
  )
}
