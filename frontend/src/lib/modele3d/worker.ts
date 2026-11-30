/// <reference lib="webworker" />
/** Worker of the 3D model: runs a calculation of calcul.ts by name. */

import { CALCULS, type NomCalcul } from './calcul.ts'

/** Large arguments received once (executeur.ts), by number. */
const recus = new Map<number, unknown>()

function resoudre(a: unknown): unknown {
  if (!a || typeof a !== 'object') return a
  const o = a as { $sirDef?: number; $sirRef?: number; v?: unknown }
  if (typeof o.$sirDef === 'number') {
    recus.set(o.$sirDef, o.v)
    return o.v
  }
  if (typeof o.$sirRef === 'number') {
    if (!recus.has(o.$sirRef)) throw new Error('donnée du calcul perdue : recommencez')
    return recus.get(o.$sirRef)
  }
  return a
}

self.onmessage = (e: MessageEvent<{ id: number; nom: NomCalcul; args: unknown[]; oublier?: number[] }>) => {
  const { id, nom, oublier } = e.data
  try {
    const args = e.data.args.map(resoudre)
    for (const n of oublier ?? []) recus.delete(n)
    const resultat = (CALCULS[nom] as (...a: unknown[]) => unknown)(...args)
    self.postMessage({ id, resultat })
  } catch (err) {
    self.postMessage({ id, erreur: err instanceof Error ? err.message : String(err) })
  }
}
