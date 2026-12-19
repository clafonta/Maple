// Light, dark or follow the system. index.html applies the saved choice before the app
// loads, so the page never flashes the wrong theme.

import { ref, watch } from 'vue'

export type ThemePreference = 'system' | 'light' | 'dark'

const KEY = 'maple.theme'
const media = window.matchMedia('(prefers-color-scheme: dark)')

function saved(): ThemePreference {
  const value = localStorage.getItem(KEY)
  return value === 'light' || value === 'dark' ? value : 'system'
}

const preference = ref<ThemePreference>(saved())

function apply() {
  const dark = preference.value === 'dark' || (preference.value === 'system' && media.matches)
  document.documentElement.classList.toggle('dark', dark)
}

media.addEventListener('change', apply)
watch(preference, (value) => {
  if (value === 'system') localStorage.removeItem(KEY)
  else localStorage.setItem(KEY, value)
  apply()
})

const ORDER: ThemePreference[] = ['system', 'light', 'dark']

export function useTheme() {
  return {
    preference,
    cycle: () => {
      preference.value = ORDER[(ORDER.indexOf(preference.value) + 1) % ORDER.length]!
    },
  }
}
