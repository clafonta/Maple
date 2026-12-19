import { nextTick } from 'vue'
import { describe, expect, it } from 'vitest'
import { DEVICE, VOICES, voiceChoices, voiceFor } from '../voices'

describe('voices', () => {
  it('default to the first voice for each language Polly reads', () => {
    expect(voiceFor('zh')).toBe('Zhiyu')
    expect(voiceFor('es')).toBe('Mia')
    expect(voiceFor('ru')).toBeUndefined()
    for (const entry of Object.values(VOICES)) expect(entry.voices.length).toBeGreaterThan(0)
  })

  it('keep a choice in this browser, and forget it when set back to the default', async () => {
    voiceChoices.es = 'Lucia'
    voiceChoices.ja = DEVICE
    await nextTick()
    expect(voiceFor('es')).toBe('Lucia')
    expect(JSON.parse(localStorage.getItem('maple.voices')!)).toEqual({ es: 'Lucia', ja: DEVICE })
    voiceChoices.es = 'Mia'
    voiceChoices.ja = 'Kazuha'
    await nextTick()
    expect(localStorage.getItem('maple.voices')).toBeNull()
  })
})
