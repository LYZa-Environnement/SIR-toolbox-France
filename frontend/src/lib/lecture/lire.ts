/**
 * `lire('reconnaitre', fichier)`: a file reading run in the readings' worker,
 * one worker for the page, started on the first call. Without Web Workers
 * (tests), or if the worker cannot start, the reading runs in place.
 */

import type { LECTURES, NomLecture } from './fonctions.ts'

type Fonctions = typeof LECTURES
type Resultat<N extends NomLecture> = Awaited<ReturnType<Fonctions[N]>>

let worker: Worker | null = null
let indisponible = false
let compteur = 0
const attentes = new Map<number, { ok: (r: unknown) => void; ko: (e: Error) => void }>()

function demarrer(): Worker | null {
  if (worker || indisponible) return worker
  try {
    worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = (e: MessageEvent<{ id: number; resultat?: unknown; erreur?: string; nomErreur?: string }>) => {
      const a = attentes.get(e.data.id)
      if (!a) return
      attentes.delete(e.data.id)
      if (e.data.erreur !== undefined) {
        const err = new Error(e.data.erreur)
        if (e.data.nomErreur) err.name = e.data.nomErreur
        a.ko(err)
      } else a.ok(e.data.resultat)
    }
    worker.onerror = (e) => {
      for (const a of attentes.values()) a.ko(new Error(e.message || 'lecture interrompue'))
      attentes.clear()
      // A worker that failed to load: the next readings run in place.
      worker = null
      indisponible = true
    }
  } catch {
    indisponible = true
    worker = null
  }
  return worker
}

export async function lire<N extends NomLecture>(nom: N, ...args: Parameters<Fonctions[N]>): Promise<Resultat<N>> {
  const w = typeof Worker !== 'undefined' ? demarrer() : null
  if (!w) {
    const { LECTURES } = await import('./fonctions.ts')
    return (LECTURES[nom] as (...a: unknown[]) => Promise<Resultat<N>>)(...args)
  }
  const id = ++compteur
  return new Promise<Resultat<N>>((ok, ko) => {
    attentes.set(id, { ok: ok as (r: unknown) => void, ko })
    w.postMessage({ id, nom, args })
  })
}
