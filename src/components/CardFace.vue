<script setup lang="ts">
// One side of a card, as studied: the question, and with `revealed` the answer under it.
// Plain text only (Vue escapes it), with the line breaks the user typed.
withDefaults(
  defineProps<{
    question: string
    answer: string
    revealed?: boolean
    size?: 'sm' | 'lg'
  }>(),
  { revealed: false, size: 'lg' },
)
</script>

<template>
  <div
    class="flex flex-col justify-center rounded-3xl border border-butter-200 bg-white text-center shadow-[0_10px_40px_-12px_rgb(212_155_11/0.25)] dark:border-stone-800 dark:bg-stone-900 dark:shadow-none"
    :class="size === 'lg' ? 'min-h-72 p-8 sm:p-12' : 'min-h-36 p-5'"
  >
    <p
      class="break-words whitespace-pre-wrap text-stone-900 dark:text-stone-100"
      :class="size === 'lg' ? 'text-2xl sm:text-3xl' : 'text-lg'"
    >
      <template v-if="question">{{ question }}</template>
      <span v-else class="text-stone-300 dark:text-stone-600">(empty)</span>
    </p>
    <template v-if="revealed">
      <hr
        class="mx-auto border-butter-200 dark:border-stone-700"
        :class="size === 'lg' ? 'my-6 w-2/3' : 'my-3 w-1/2'"
      />
      <p
        class="break-words whitespace-pre-wrap text-stone-700 dark:text-stone-300"
        :class="size === 'lg' ? 'text-xl sm:text-2xl' : 'text-base'"
      >
        <template v-if="answer">{{ answer }}</template>
        <span v-else class="text-stone-300 dark:text-stone-600">(empty)</span>
      </p>
    </template>
  </div>
</template>
