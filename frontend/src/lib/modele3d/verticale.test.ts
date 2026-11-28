import { describe, expect, it } from 'vitest'
import { cote, graduations, profondeurTexte } from './verticale.ts'

describe('cotes NGF ou profondeurs', () => {
  const m = { relatif: false }
  it('lit une cote en m NGF ou en profondeur sous le sol au même endroit', () => {
    // Ground at 52.4 m NGF, water at 50.1: 2.3 m below the ground.
    expect(cote(m, 'ngf', 50.1, 52.4)).toBe('50,1 m NGF')
    expect(cote(m, 'profondeur', 50.1, 52.4)).toBe('2,3 m sous le sol')
    expect(cote(m, 'profondeur', 50.1, 52.4, true)).toBe('2,3 m sous le sol (50,1 m NGF)')
    expect(cote(m, 'ngf', 50.1, 52.4, true)).toBe('50,1 m NGF (2,3 m sous le sol)')
    expect(profondeurTexte(-0.4)).toBe('0,4 m au-dessus du sol')
    // No elevation anywhere: depths whatever the choice.
    expect(cote({ relatif: true }, 'ngf', -3, 0)).toBe('3 m sous le sol')
  })

  it('graduations en cotes rondes, ou en profondeurs rondes depuis le sol du coin', () => {
    expect(graduations(m, 'ngf', 41.3, 53.8, 52, 5).map((t) => t.z)).toEqual([45, 50])
    // Ground at 52.4 at the corner, model from 41.3 to 53.8: 0, 5 and 10 m deep.
    const p = graduations(m, 'profondeur', 41.3, 53.8, 52.4, 5)
    expect(p.map((t) => t.texte)).toEqual(['0 m (sol)', '5 m', '10 m'])
    expect(p.map((t) => Math.round(t.z * 10) / 10)).toEqual([52.4, 47.4, 42.4])
  })
})
