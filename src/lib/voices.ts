// Which voice reads each language's answers: one of Amazon Polly's (the list the API serves,
// api/src/maple_api/voices.json, shared so the two can't disagree) or this device's own.
// Chosen in Settings and kept in this browser, like the theme.

import { reactive, watch } from 'vue'
import catalog from '../../api/src/maple_api/voices.json'

export interface Voice {
  id: string
  engine: 'generative' | 'neural'
  language: string
  label: string
}
export interface VoiceLanguage {
  name: string
  sample: string
  voices: Voice[]
}

/** Polly's voices by language code (en, es, zh…), the default first. */
export const VOICES = catalog as Record<string, VoiceLanguage>

/** Read with the device's own speech instead of Polly. */
export const DEVICE = 'device'

const KEY = 'maple.voices'

function saved(): Record<string, string> {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}')
    if (!value || typeof value !== 'object') return {}
    // Only choices that still exist: a voice taken off the list falls back to the default.
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).filter(
        ([lang, v]) =>
          v === DEVICE || (typeof v === 'string' && VOICES[lang]?.voices.some((x) => x.id === v)),
      ),
    ) as Record<string, string>
  } catch {
    return {}
  }
}

/** The chosen voice per language; a language that isn't here uses its default. */
export const voiceChoices = reactive<Record<string, string>>(
  typeof localStorage === 'undefined' ? {} : saved(),
)

watch(voiceChoices, (value) => {
  const kept = Object.fromEntries(
    Object.entries(value).filter(([lang, v]) => v !== VOICES[lang]?.voices[0]?.id),
  )
  if (Object.keys(kept).length) localStorage.setItem(KEY, JSON.stringify(kept))
  else localStorage.removeItem(KEY)
})

/** The voice for a language: a Polly voice id, DEVICE, or undefined (no Polly voice for it). */
export function voiceFor(lang: string): string | undefined {
  const entry = VOICES[lang]
  if (!entry) return undefined
  return voiceChoices[lang] ?? entry.voices[0]!.id
}
