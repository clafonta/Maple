<script setup lang="ts">
import { computed } from 'vue'
import { Monitor, Moon, Sun } from '@lucide/vue'
import { useTheme } from '@/lib/theme'

const { preference, cycle } = useTheme()

const current = computed(
  () =>
    ({
      system: { icon: Monitor, label: 'Theme: system. Switch to light' },
      light: { icon: Sun, label: 'Theme: light. Switch to dark' },
      dark: { icon: Moon, label: 'Theme: dark. Switch to system' },
    })[preference.value],
)
</script>

<template>
  <button
    type="button"
    class="inline-flex size-9 items-center justify-center rounded-full text-stone-500 transition hover:bg-butter-100 hover:text-stone-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-butter-500 dark:text-stone-400 dark:hover:bg-stone-800 dark:hover:text-stone-100"
    :aria-label="current.label"
    :title="current.label"
    @click="cycle"
  >
    <component :is="current.icon" class="size-[18px]" aria-hidden="true" />
  </button>
</template>
