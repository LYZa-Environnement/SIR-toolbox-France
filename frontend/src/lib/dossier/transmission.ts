/**
 * Files handed from the dossier to a tool: "Analyser et exporter" picks
 * datasets, the tool opens with their files already loaded, as if dropped.
 * Also used to add the files of tools used on the fly to a dossier.
 *
 * Kept in IndexedDB (files are stored as they are): the handover survives
 * the page change, also to a standalone page. Taken once, and only for a
 * few minutes.
 */

export interface Transmission<O = unknown> {
  /** Receiving tool (its dossier identifier: 'resultats-labo', 'suivi-temporel'…). */
  outil: string
  fichiers: File[]
  options: O
  le: number
}

const BASE = 'sir-toolbox-transmission'
const TABLE = 'transmission'
const CLE = 'courante'
const DUREE_MS = 5 * 60_000

function base(): Promise<IDBDatabase> {
  return new Promise((resoudre, rejeter) => {
    const req = indexedDB.open(BASE, 1)
    req.onupgradeneeded = () => req.result.createObjectStore(TABLE)
    req.onsuccess = () => resoudre(req.result)
    req.onerror = () => rejeter(req.error)
  })
}

async function requete<T>(mode: IDBTransactionMode, action: (t: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await base()
  try {
    return await new Promise<T>((resoudre, rejeter) => {
      const req = action(db.transaction(TABLE, mode).objectStore(TABLE))
      req.onsuccess = () => resoudre(req.result)
      req.onerror = () => rejeter(req.error)
    })
  } finally {
    db.close()
  }
}

export async function transmettre<O>(outil: string, fichiers: File[], options: O): Promise<void> {
  const t: Transmission<O> = { outil, fichiers, options, le: Date.now() }
  await requete('readwrite', (s) => s.put(t, CLE))
}

/** The files handed to this tool, taken (a reload does not load them twice); null when none. */
export async function recevoir<O = unknown>(outil: string): Promise<Transmission<O> | null> {
  if (typeof indexedDB === 'undefined') return null
  try {
    const t = await requete<Transmission<O> | undefined>('readonly', (s) => s.get(CLE))
    if (!t || t.outil !== outil) return null
    await requete('readwrite', (s) => s.delete(CLE))
    return Date.now() - t.le < DUREE_MS ? t : null
  } catch {
    return null
  }
}
