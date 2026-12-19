<script setup lang="ts">
// Settings kept in this browser: who reads answers aloud (lib/voices) and the theme. Open to
// everyone, with or without an account.
import { Monitor, Moon, Sun, Volume2 } from '@lucide/vue'
import SelectField from '@/components/SelectField.vue'
import { useTheme } from '@/lib/theme'
import { canSpeak, speak } from '@/lib/speech'
import { DEVICE, VOICES, voiceChoices, voiceFor } from '@/lib/voices'

const { preference } = useTheme()

const languages = Object.entries(VOICES)
  .map(([code, entry]) => ({ code, ...entry }))
  .sort((a, b) => a.name.localeCompare(b.name))

/** The language to ask the device for: Polly calls Mandarin cmn-CN, browsers zh-CN. */
const deviceLang = (code: string) => (code === 'zh' ? 'zh-CN' : VOICES[code]!.voices[0]!.language)

function choose(code: string, value: string) {
  voiceChoices[code] = value
}

function tryVoice(code: string) {
  speak(VOICES[code]!.sample, deviceLang(code), voiceFor(code))
}

const THEMES = [
  { value: 'system', label: 'System', icon: Monitor },
  { value: 'light', label: 'Light', icon: Sun },
  { value: 'dark', label: 'Dark', icon: Moon },
] as const
</script>

<template>
  <div class="max-w-2xl pt-6">
    <h1 class="text-2xl font-semibold tracking-tight sm:text-3xl">Settings</h1>
    <p class="mt-1 text-stone-600 dark:text-stone-400">Saved in this browser.</p>

    <section class="mt-8" aria-labelledby="voices-heading">
      <h2 id="voices-heading" class="text-lg font-semibold">Voices</h2>
      <p class="mt-1 text-sm text-stone-600 dark:text-stone-400">
        Who reads answers aloud when you tap the speaker on a card. Other languages, such as
        Russian, Greek, Hebrew, Thai and Hindi, use this device’s voice.
      </p>
      <ul
        class="mt-4 divide-y divide-stone-100 rounded-2xl border border-butter-100 bg-white/70 dark:divide-stone-800 dark:border-stone-800 dark:bg-stone-900/60"
      >
        <li
          v-for="lang in languages"
          :key="lang.code"
          class="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3"
        >
          <label :for="`voice-${lang.code}`" class="min-w-36 flex-1 font-medium">
            {{ lang.name }}
          </label>
          <div class="flex w-full items-center gap-2 sm:w-auto">
            <SelectField
              :id="`voice-${lang.code}`"
              :model-value="voiceFor(lang.code)!"
              class="flex-1 sm:w-56"
              @update:model-value="choose(lang.code, $event)"
            >
              <option v-for="v in lang.voices" :key="v.id" :value="v.id">{{ v.label }}</option>
              <option :value="DEVICE">This device’s voice</option>
            </SelectField>
            <button
              v-if="canSpeak"
              type="button"
              class="inline-flex size-10 shrink-0 items-center justify-center rounded-xl text-stone-500 transition hover:bg-butter-100 hover:text-stone-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-butter-500 dark:text-stone-400 dark:hover:bg-stone-800 dark:hover:text-stone-100"
              :aria-label="`Try the ${lang.name} voice`"
              :title="`Try: ${lang.sample}`"
              @click="tryVoice(lang.code)"
            >
              <Volume2 class="size-5" aria-hidden="true" />
            </button>
          </div>
        </li>
      </ul>
    </section>

    <section class="mt-10" aria-labelledby="theme-heading">
      <h2 id="theme-heading" class="text-lg font-semibold">Appearance</h2>
      <div class="mt-3 flex flex-wrap gap-2" role="radiogroup" aria-labelledby="theme-heading">
        <button
          v-for="t in THEMES"
          :key="t.value"
          type="button"
          role="radio"
          :aria-checked="preference === t.value"
          class="inline-flex items-center gap-2 rounded-full border px-4 py-2 text-sm font-medium transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-butter-500"
          :class="
            preference === t.value
              ? 'border-butter-300 bg-butter-200 text-butter-950 dark:border-butter-300 dark:bg-butter-300'
              : 'border-stone-200 bg-white text-stone-600 hover:border-butter-300 hover:text-stone-900 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-300 dark:hover:text-stone-100'
          "
          @click="preference = t.value"
        >
          <component :is="t.icon" class="size-4" aria-hidden="true" />
          {{ t.label }}
        </button>
      </div>
    </section>
  </div>
</template>
