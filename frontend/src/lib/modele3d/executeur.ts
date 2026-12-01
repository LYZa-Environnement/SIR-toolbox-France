/**
 * Calls to the model's worker: `executer('construireModele', donnees, options)`
 * resolves with the result. One worker for the page, started on the first
 * call; without Web Workers (tests, old browsers), the calculation runs in
 * place.
 */

import { etape, etapeAsync } from '../diagnostic.ts'
import { CALCULS, type NomCalcul } from './calcul.ts'

type Resultat<N extends NomCalcul> = ReturnType<(typeof CALCULS)[N]>

let worker: Worker | null = null
let indisponible = false
let compteur = 0
const attentes = new Map<number, { ok: (r: unknown) => void; ko: (e: Error) => void }>()

function demarrer(): Worker | null {
  if (worker || indisponible) return worker
  try {
    worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = (e: MessageEvent<{ id: number; nom?: string; resultat?: unknown; erreur?: string }>) => {
      // Reading e.data decodes the result (structured clone) on the page: measured.
      const d = etape('réception d’un calcul', () => e.data)
      const a = attentes.get(d.id)
      if (!a) return
      attentes.delete(d.id)
      if (d.erreur !== undefined) a.ko(new Error(d.erreur))
      else a.ok(d.resultat)
    }
    worker.onerror = (e) => {
      for (const a of attentes.values()) a.ko(new Error(e.message || 'calcul interrompu'))
      attentes.clear()
      // A worker started again holds nothing: everything is sent anew.
      gardes = []
    }
  } catch {
    indisponible = true
    worker = null
  }
  return worker
}

export function executer<N extends NomCalcul>(nom: N, ...args: Parameters<(typeof CALCULS)[N]>): Promise<Resultat<N>> {
  const w = typeof Worker !== 'undefined' ? demarrer() : null
  if (!w) {
    try {
      return Promise.resolve(etape(`calcul ${nom} (sur la page)`, () => (CALCULS[nom] as (...a: unknown[]) => Resultat<N>)(...args)))
    } catch (e) {
      return Promise.reject(e)
    }
  }
  const id = ++compteur
  const { envoi, oublier } = preparer(args as unknown[])
  return etapeAsync(`calcul ${nom} (worker)`, () =>
    new Promise<Resultat<N>>((ok, ko) => {
      attentes.set(id, { ok: ok as (r: unknown) => void, ko })
      etape(`envoi du calcul ${nom}`, () => w.postMessage({ id, nom, args: envoi, oublier }))
    }),
  )
}

// ---- Large arguments sent once ---------------------------------------------------------------
// The model and the monitoring (millions of results in a large dossier) go to the worker with
// every calculation; copying them each time blocks the page for seconds. An object already sent
// is named by its number: the worker keeps the last few.

const GARDES = 8
let numero = 0
let gardes: { ref: WeakRef<object>; id: number }[] = []

function preparer(args: unknown[]): { envoi: unknown[]; oublier: number[] } {
  const oublier: number[] = []
  const envoi = args.map((a) => {
    if (!a || typeof a !== 'object' || typeof WeakRef === 'undefined') return a
    const g = gardes.find((x) => x.ref.deref() === a)
    if (g) {
      // Most recently used last.
      gardes = [...gardes.filter((x) => x !== g), g]
      return { $sirRef: g.id }
    }
    const id = ++numero
    gardes.push({ ref: new WeakRef(a), id })
    while (gardes.length > GARDES) oublier.push(gardes.shift()!.id)
    return { $sirDef: id, v: a }
  })
  return { envoi, oublier }
}
