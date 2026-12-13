<script setup lang="ts">
import { computed, type Component } from 'vue'
import { CircleCheck, CircleAlert, CircleDashed, LoaderCircle } from '@lucide/vue'

export type Status = 'checking' | 'ok' | 'error' | 'not-configured'

const props = defineProps<{
  title: string
  icon: Component
  status: Status
  detail?: string
}>()

const badge = computed(
  () =>
    ({
      checking: {
        label: 'Checking…',
        icon: LoaderCircle,
        cls: 'text-stone-500 dark:text-stone-400',
        spin: true,
      },
      ok: {
        label: 'Connected',
        icon: CircleCheck,
        cls: 'text-emerald-600 dark:text-emerald-400',
        spin: false,
      },
      error: {
        label: 'Unreachable',
        icon: CircleAlert,
        cls: 'text-rose-600 dark:text-rose-400',
        spin: false,
      },
      'not-configured': {
        label: 'Not configured',
        icon: CircleDashed,
        cls: 'text-amber-600 dark:text-amber-400',
        spin: false,
      },
    })[props.status],
)
</script>

<template>
  <section
    class="rounded-2xl border border-butter-100 bg-white/70 p-5 dark:border-stone-800 dark:bg-stone-900/60"
  >
    <div class="flex items-center gap-3">
      <component
        :is="icon"
        class="size-5 text-butter-600 dark:text-butter-300"
        aria-hidden="true"
      />
      <h2 class="font-medium">{{ title }}</h2>
    </div>
    <p class="mt-3 flex items-center gap-1.5 text-sm font-medium" :class="badge.cls" role="status">
      <component
        :is="badge.icon"
        class="size-4"
        :class="{ 'animate-spin': badge.spin }"
        aria-hidden="true"
      />
      {{ badge.label }}
    </p>
    <p v-if="detail" class="mt-1 text-sm break-words text-stone-500 dark:text-stone-400">
      {{ detail }}
    </p>
  </section>
</template>
