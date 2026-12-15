<script setup lang="ts">
// A flashcard with two faces that turns over in 3D: the front (question) and the back
// (answer). Both faces share one grid cell, so the card is as tall as its taller face or
// the space it's given. With `tappable`, tapping (or Enter/Space when focused) emits `flip`.
// Reduced motion: the faces swap without the turn.
const props = withDefaults(
  defineProps<{ flipped: boolean; tappable?: boolean; label?: string }>(),
  {
    tappable: false,
    label: 'Flip the card',
  },
)
const emit = defineEmits<{ flip: [] }>()

function onKey(e: KeyboardEvent) {
  if (!props.tappable || (e.key !== 'Enter' && e.key !== ' ')) return
  e.preventDefault()
  e.stopPropagation()
  emit('flip')
}

const FACE =
  'col-start-1 row-start-1 flex min-h-0 flex-col overflow-hidden rounded-[1.75rem] border bg-white shadow-[0_18px_50px_-20px_rgb(168_117_10/0.35)] backface-hidden dark:bg-stone-900 dark:shadow-[0_18px_50px_-20px_rgb(0_0_0/0.8)]'
</script>

<template>
  <div class="h-full perspective-[1800px]">
    <div
      class="grid h-full transform-3d transition-transform duration-500 ease-[cubic-bezier(.3,.7,.2,1)] motion-reduce:transition-none"
      :class="[flipped ? 'rotate-y-180' : '', tappable ? 'cursor-pointer' : '']"
      :role="tappable ? 'button' : undefined"
      :tabindex="tappable ? 0 : undefined"
      :aria-label="tappable ? label : undefined"
      @click="tappable && emit('flip')"
      @keydown="onKey"
    >
      <section
        class="border-butter-200 dark:border-stone-800"
        :class="FACE"
        :aria-hidden="flipped"
        :inert="flipped"
      >
        <slot name="front" />
      </section>
      <section
        class="rotate-y-180 border-sky-200 dark:border-sky-900/60"
        :class="FACE"
        :aria-hidden="!flipped"
        :inert="!flipped"
      >
        <slot name="back" />
      </section>
    </div>
  </div>
</template>
