<script setup lang="ts">
import { computed, ref } from 'vue'
import { RouterLink } from 'vue-router'
import { ArrowRight, LoaderCircle, LogOut, Phone, CalendarDays } from '@lucide/vue'
import { useAuth } from '@/lib/auth'
import { displayPhone } from '@/lib/phone'

const { state, signOut } = useAuth()
const signingOut = ref(false)

const memberSince = computed(() => {
  const created = state.account?.createdAt
  return created
    ? new Date(created).toLocaleDateString(undefined, {
        year: 'numeric',
        month: 'long',
        day: 'numeric',
      })
    : ''
})

async function onSignOut() {
  signingOut.value = true
  await signOut()
  signingOut.value = false
}
</script>

<template>
  <section
    v-if="state.account"
    class="rounded-3xl border border-butter-200 bg-white/80 p-6 shadow-[0_10px_40px_-12px_rgb(212_155_11/0.25)] sm:p-8 dark:border-stone-800 dark:bg-stone-900/80 dark:shadow-none"
    aria-labelledby="account-title"
  >
    <h2 id="account-title" class="text-xl font-semibold tracking-tight">You're signed in</h2>
    <p class="mt-1 text-sm text-stone-500 dark:text-stone-400">
      Maple remembers you on this device. Your decks live in your workspaces.
    </p>

    <dl class="mt-6 space-y-3 text-sm">
      <div class="flex items-center gap-3">
        <dt class="flex items-center gap-2 text-stone-500 dark:text-stone-400">
          <Phone class="size-4" aria-hidden="true" /> Phone
        </dt>
        <dd class="ml-auto font-medium">{{ displayPhone(state.account.phone) }}</dd>
      </div>
      <div v-if="memberSince" class="flex items-center gap-3">
        <dt class="flex items-center gap-2 text-stone-500 dark:text-stone-400">
          <CalendarDays class="size-4" aria-hidden="true" /> Member since
        </dt>
        <dd class="ml-auto font-medium">{{ memberSince }}</dd>
      </div>
    </dl>

    <RouterLink
      to="/workspaces"
      class="mt-8 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-butter-400 px-4 py-3 font-semibold text-butter-950 shadow-sm transition hover:bg-butter-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-butter-600 dark:bg-butter-300 dark:hover:bg-butter-200"
    >
      Go to my workspaces
      <ArrowRight class="size-5" aria-hidden="true" />
    </RouterLink>

    <button
      type="button"
      class="mt-3 inline-flex w-full items-center justify-center gap-2 rounded-xl border border-stone-200 px-4 py-2.5 text-sm font-medium text-stone-700 transition hover:bg-butter-50 disabled:opacity-50 dark:border-stone-700 dark:text-stone-200 dark:hover:bg-stone-800"
      :disabled="signingOut"
      @click="onSignOut"
    >
      <LoaderCircle v-if="signingOut" class="size-4 animate-spin" aria-hidden="true" />
      <LogOut v-else class="size-4" aria-hidden="true" />
      Sign out
    </button>
  </section>
</template>
