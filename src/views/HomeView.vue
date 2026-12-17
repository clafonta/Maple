<script setup lang="ts">
import { FileStack, Smartphone, LoaderCircle, Target } from '@lucide/vue'
import AccountCard from '@/components/AccountCard.vue'
import PhoneSignIn from '@/components/PhoneSignIn.vue'
import { useAuth } from '@/lib/auth'

const { state } = useAuth()

const features = [
  {
    icon: Target,
    title: 'Focus on what you miss',
    body: 'Cards you get wrong come first next time, until you get them right.',
  },
  {
    icon: FileStack,
    title: 'Plain and simple',
    body: 'A question on the front, the answer on the back. Export your cards any time.',
  },
  {
    icon: Smartphone,
    title: 'Study anywhere',
    body: 'Sign in with your phone number and pick up where you left off.',
  },
]
</script>

<template>
  <div>
    <section class="grid items-center gap-10 pt-6 sm:pt-12 lg:grid-cols-[1.15fr_1fr] lg:gap-16">
      <div>
        <p
          class="inline-flex items-center gap-2 rounded-full bg-butter-100 px-3 py-1 text-xs font-medium text-butter-800 ring-1 ring-butter-200 dark:bg-butter-400/10 dark:text-butter-200 dark:ring-butter-400/20"
        >
          <span class="size-1.5 rounded-full bg-butter-500" aria-hidden="true" />
          Make it stick
        </p>
        <h1 class="mt-5 text-4xl font-semibold tracking-tight text-balance sm:text-5xl">
          Remember what matters,
          <span class="relative isolate whitespace-nowrap">
            <span
              class="absolute inset-x-0 bottom-1 -z-10 h-3 rounded-full bg-butter-300/70 sm:h-4 dark:bg-butter-400/30"
              aria-hidden="true"
            />
            a little each day.
          </span>
        </h1>
        <p class="mt-5 max-w-prose text-lg text-pretty text-stone-600 dark:text-stone-300">
          Mochi is a soft, simple flashcard app. Add what you're learning, study whenever you like,
          and Mochi puts the cards you miss first.
        </p>
      </div>

      <div class="w-full max-w-md justify-self-center lg:justify-self-end">
        <div
          v-if="state.status === 'loading'"
          class="flex h-64 items-center justify-center rounded-3xl border border-butter-200 bg-white/60 dark:border-stone-800 dark:bg-stone-900/60"
        >
          <LoaderCircle class="size-6 animate-spin text-butter-600" aria-label="Loading" />
        </div>
        <AccountCard v-else-if="state.status === 'signed-in'" />
        <PhoneSignIn v-else />
      </div>
    </section>

    <section class="mt-20 grid gap-4 sm:mt-24 sm:grid-cols-3" aria-label="Features">
      <article
        v-for="f in features"
        :key="f.title"
        class="rounded-2xl border border-butter-100 bg-white/60 p-5 dark:border-stone-800 dark:bg-stone-900/50"
      >
        <span
          class="flex size-10 items-center justify-center rounded-xl bg-butter-100 text-butter-700 dark:bg-butter-400/10 dark:text-butter-300"
        >
          <component :is="f.icon" class="size-5" aria-hidden="true" />
        </span>
        <h2 class="mt-4 font-semibold">{{ f.title }}</h2>
        <p class="mt-1 text-sm text-stone-600 dark:text-stone-400">{{ f.body }}</p>
      </article>
    </section>
  </div>
</template>
