<script setup lang="ts">
// Home page, signed out: the way in. Start right away without an account (cards saved in this
// browser), or sign in with a phone number to have them on every device.
import { ArrowRight, Check } from '@lucide/vue'

defineEmits<{ start: []; signIn: [] }>()
</script>

<template>
  <section
    class="rounded-3xl border border-butter-200 bg-white/80 p-6 shadow-[0_10px_40px_-12px_rgb(212_155_11/0.25)] backdrop-blur sm:p-8 dark:border-stone-800 dark:bg-stone-900/80 dark:shadow-none"
    aria-labelledby="start-title"
  >
    <h2 id="start-title" class="text-xl font-semibold tracking-tight">Start studying now</h2>
    <p class="mt-1 text-sm text-stone-500 dark:text-stone-400">
      No sign-up, no phone number. A few decks are ready to try, or make your own.
    </p>

    <ul class="mt-5 space-y-2 text-sm text-stone-600 dark:text-stone-300">
      <li class="flex gap-2">
        <Check class="mt-0.5 size-4 shrink-0 text-butter-600" aria-hidden="true" />
        Your cards are saved in this browser.
      </li>
      <li class="flex gap-2">
        <Check class="mt-0.5 size-4 shrink-0 text-butter-600" aria-hidden="true" />
        Add a phone number any time to keep them on every device.
      </li>
    </ul>

    <button
      type="button"
      class="mt-7 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-butter-400 px-4 py-3.5 text-lg font-semibold text-butter-950 shadow-sm transition hover:bg-butter-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-butter-600 dark:bg-butter-300 dark:hover:bg-butter-200"
      @click="$emit('start')"
    >
      Start studying
      <ArrowRight class="size-5" aria-hidden="true" />
    </button>

    <p class="mt-5 text-center text-sm text-stone-500 dark:text-stone-400">
      Have an account?
      <button
        type="button"
        class="font-medium text-butter-700 underline-offset-4 hover:underline dark:text-butter-300"
        @click="$emit('signIn')"
      >
        Sign in with your phone number
      </button>
    </p>
  </section>
</template>
