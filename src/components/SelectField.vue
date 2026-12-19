<script setup lang="ts">
// A select styled like Maple's text fields: the browser's own arrow is hidden and a chevron
// drawn in its place, the same in every browser. The native list still opens, so it works
// with a keyboard, a screen reader and a phone's picker.
import { ChevronDown } from '@lucide/vue'

defineOptions({ inheritAttrs: false })
const model = defineModel<string>({ required: true })
</script>

<template>
  <div class="relative">
    <select
      v-model="model"
      v-bind="$attrs"
      class="w-full cursor-pointer appearance-none rounded-xl border border-stone-200 bg-white py-2.5 pr-10 pl-3.5 text-stone-900 outline-none transition focus:border-butter-500 focus:ring-4 focus:ring-butter-200 disabled:cursor-not-allowed disabled:opacity-60 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-100 dark:focus:border-butter-400 dark:focus:ring-butter-400/20"
    >
      <slot />
    </select>
    <ChevronDown
      class="pointer-events-none absolute top-1/2 right-3 size-5 -translate-y-1/2 text-stone-400 dark:text-stone-500"
      aria-hidden="true"
    />
  </div>
</template>
