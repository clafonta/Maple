<script setup lang="ts">
// A labelled slider for a whole number: the label and current value on top, the track, the
// words at each end, and a sentence saying what the value means (read out with the slider).
import { computed, useId } from 'vue'

const props = defineProps<{
  label: string
  min: number
  max: number
  /** The value as shown next to the label, e.g. "3 cards". */
  valueText: string
  /** A sentence saying what the value does. */
  hint: string
  minLabel: string
  maxLabel: string
}>()
const model = defineModel<number>({ required: true })

const id = useId()
/** How far along the track the value is, for the filled part of the track. */
const fill = computed(() => `${((model.value - props.min) / (props.max - props.min)) * 100}%`)
</script>

<template>
  <div>
    <div class="flex items-baseline justify-between gap-3">
      <label :for="id" class="font-medium text-stone-900 dark:text-stone-100">{{ label }}</label>
      <span class="text-sm font-semibold text-butter-800 tabular-nums dark:text-butter-200">
        {{ valueText }}
      </span>
    </div>
    <input
      :id="id"
      v-model.number="model"
      type="range"
      :min="min"
      :max="max"
      step="1"
      :aria-valuetext="valueText"
      :aria-describedby="`${id}-hint`"
      class="range mt-3 w-full [--filled:var(--color-butter-400)] [--track:var(--color-butter-100)] dark:[--filled:var(--color-butter-300)] dark:[--track:var(--color-stone-700)]"
      :style="{ '--fill': fill }"
    />
    <div class="mt-1 flex justify-between text-xs text-stone-500 dark:text-stone-400">
      <span>{{ minLabel }}</span>
      <span>{{ maxLabel }}</span>
    </div>
    <p :id="`${id}-hint`" class="mt-2 text-sm text-stone-600 dark:text-stone-400">{{ hint }}</p>
  </div>
</template>

<style scoped>
/* A thick, rounded track filled up to the thumb, and a large thumb that's easy to grab. */
.range {
  appearance: none;
  height: 1.75rem;
  background: transparent;
  cursor: pointer;
}
.range::-webkit-slider-runnable-track {
  height: 0.5rem;
  border-radius: 9999px;
  background: linear-gradient(to right, var(--filled) var(--fill), var(--track) var(--fill));
}
.range::-moz-range-track {
  height: 0.5rem;
  border-radius: 9999px;
  background: var(--track);
}
.range::-moz-range-progress {
  height: 0.5rem;
  border-radius: 9999px;
  background: var(--filled);
}
.range::-webkit-slider-thumb {
  appearance: none;
  margin-top: -0.5rem;
  width: 1.5rem;
  height: 1.5rem;
  border-radius: 9999px;
  background: white;
  border: 2px solid var(--color-butter-500);
  box-shadow: 0 1px 3px rgb(0 0 0 / 0.15);
}
.range::-moz-range-thumb {
  width: 1.25rem;
  height: 1.25rem;
  border-radius: 9999px;
  background: white;
  border: 2px solid var(--color-butter-500);
  box-shadow: 0 1px 3px rgb(0 0 0 / 0.15);
}
.range:focus-visible {
  outline: none;
}
.range:focus-visible::-webkit-slider-thumb {
  outline: 2px solid var(--color-butter-600);
  outline-offset: 2px;
}
.range:focus-visible::-moz-range-thumb {
  outline: 2px solid var(--color-butter-600);
  outline-offset: 2px;
}
</style>
