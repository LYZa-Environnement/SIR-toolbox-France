import { describe, expect, it } from 'vitest'
import { decoder, encoder } from '../dossier/format.ts'
import { exemple as exempleSuivi } from '../suivi/exemple.ts'
import { placerLots } from '../suivi/modele.ts'
import { assembler } from './assemblage.ts'
import { depuisSuiviTemporel } from './dossier.ts'
import { construireModele } from './modele.ts'
import { candidatsRattachement, composerRattachements, suggererRattachement, type Candidat } from './rattachements.ts'
import type { Forage, Source } from './types.ts'

const allerRetour = <T>(v: T) => decoder(encoder(v)) as T
const candidat = (cle: string): Candidat => ({ cle, nom: cle, origine: 'modele', detail: '' })

describe('rattachement des échantillons d’eau', () => {
  it('compose les rattachements de Suivi temporel et ceux du modèle, en suivant les chaînes', () => {
    // Suivi temporel sends sample "PZ1B" to well W; the model sends W to PZ1, and PZ7 to PZ8 then PZ8 to PZ9.
    const r = composerRattachements({ PZ1B: 'W' }, [
      { de: 'W', nom: 'W', vers: 'PZ1' },
      { de: 'PZ7', nom: 'PZ7', vers: 'PZ8' },
      { de: 'PZ8', nom: 'PZ8', vers: 'PZ9' },
    ])
    expect(r).toEqual({ PZ1B: 'PZ1', W: 'PZ1', PZ7: 'PZ9', PZ8: 'PZ9' })
    // A loop stops where it closes.
    expect(composerRattachements({}, [{ de: 'A', nom: 'A', vers: 'B' }, { de: 'B', nom: 'B', vers: 'A' }])).toEqual({ A: 'B', B: 'A' })
    expect(composerRattachements({ X: 'Y' }, [])).toEqual({ X: 'Y' })
  })

  it('propose l’ouvrage dont le nom commence celui de l’échantillon, pas un autre numéro', () => {
    const cs = ['PZ1', 'PZ12', 'PZ2', 'S3'].map(candidat)
    expect(suggererRattachement('PZ1BIS', cs)?.cle).toBe('PZ1')
    expect(suggererRattachement('PZ12JUIN', cs)?.cle).toBe('PZ12')
    // "PZ13" is not PZ1 (a digit follows), nor one edit from a single point with the same number.
    expect(suggererRattachement('PZ13', cs)).toBeNull()
    // One letter off, same number: proposed.
    expect(suggererRattachement('PS2', cs)?.cle).toBe('PZ2')
    expect(suggererRattachement('PZ1', cs)).toBeNull()
  })

  it('un ouvrage du suivi rattaché à un forage placé en prend les coordonnées, ses résultats le suivent', () => {
    const f = exempleSuivi()
    const suivi = depuisSuiviTemporel(allerRetour({ fichiers: [f], campagnes: placerLots([], f.lots), corrections: { rattachements: {}, ouvrages: {}, references: {}, exclus: {} } }))!
    const forage: Forage = { nom: 'PZ9', cle: 'PZ9', x: 652600, y: 6862000, z: 50, profondeur: 10, lithologie: [], equipement: [], pid: [], observations: [], niveauEau: null, echantillons: [], date: '' }
    const logs: Source = { id: 'logs', origine: 'fichier', nom: 'logs', resume: '', forages: [forage], parametresSol: [], sols: [], eaux: null, avertissements: [] }
    const avant = assembler([suivi, logs])
    const n5 = avant.base!.resultats.filter((r) => r.ouvrage === 'PZ5').length
    expect(n5).toBeGreaterThan(0)
    const d = assembler([suivi, logs], [], [{ de: 'PZ5', nom: 'PZ5', vers: 'PZ9' }])
    expect(d.base!.ouvrages.map((o) => o.cle)).not.toContain('PZ5')
    expect(d.base!.resultats.filter((r) => r.ouvrage === 'PZ9')).toHaveLength(n5)
    const m = construireModele(d, { sansGeologie: true })
    const p = m.points.find((x) => x.cle === 'PZ9')!
    expect(p.ouvrage).not.toBeNull()
    expect(p.forage).not.toBeNull()
    expect(p.xa).toBe(652600)
    expect(m.points.some((x) => x.cle === 'PZ5')).toBe(false)
    // Candidates: the placed points, then the dossier's other points.
    const cs = candidatsRattachement(m, [{ cle: 'PZ20', nom: 'PZ20' }, { cle: 'PZ9', nom: 'PZ9' }])
    expect(cs.find((c) => c.cle === 'PZ20')?.origine).toBe('dossier')
    expect(cs.filter((c) => c.cle === 'PZ9')).toHaveLength(1)
  })
})
