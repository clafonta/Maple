<script setup lang="ts">
// Home page, using Mochi without an account: where the cards are kept, signing in, and
// deleting everything saved on this device.
import { ref } from 'vue'
import { ArrowRight, MonitorSmartphone, Trash2 } from '@lucide/vue'
import { RouterLink } from 'vue-router'
import ConfirmDialog from '@/components/ConfirmDialog.vue'
import { useAuth } from '@/lib/auth'
import { clearDevice, deviceSummary } from '@/lib/device'

defineEmits<{ signIn: [] }>()
const { leaveDevice } = useAuth()

const confirming = ref(false)
const deleting = ref(false)
const deleteError = ref('')
const summary = ref({ decks: 0, cards: 0 })

async function askDelete() {
  deleteError.value = ''
  summary.value = await deviceSummary().catch(() => ({ decks: 0, cards: 0 }))
  confirming.value = true
}

async function confirmDelete() {
  deleting.value = true
  deleteError.value = ''
  try {
    await clearDevice()
    confirming.value = false
    leaveDevice()
  } catch {
    deleteError.value =
      "Couldn't delete them. Try again, or clear this site's data in your browser."
  } finally {
    deleting.value = false
  }
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`
</script>

<template>
  <section
    class="rounded-3xl border border-butter-200 bg-white/80 p-6 shadow-[0_10px_40px_-12px_rgb(212_155_11/0.25)] sm:p-8 dark:border-stone-800 dark:bg-stone-900/80 dark:shadow-none"
    aria-labelledby="device-title"
  >
    <div class="flex items-start gap-3">
      <span
        class="flex size-10 shrink-0 items-center justify-center rounded-full bg-butter-100 text-butter-700 dark:bg-butter-400/15 dark:text-butter-300"
      >
        <MonitorSmartphone class="size-5" aria-hidden="true" />
      </span>
      <div>
        <h2 id="device-title" class="text-xl font-semibold tracking-tight">
          Using Mochi on this device
        </h2>
        <p class="mt-1 text-sm text-stone-500 dark:text-stone-400">
          No account needed. Your cards are saved in this browser only.
        </p>
      </div>
    </div>

    <ul class="mt-5 list-disc space-y-1.5 pl-5 text-sm text-stone-600 dark:text-stone-300">
      <li>They won't show up on your other devices or browsers.</li>
      <li>
        Clearing this site's data erases them, and Safari can clear them if you don't visit for a
        week. Export a deck to keep a copy.
      </li>
      <li>Typed answers are checked by Mochi's quick check; Claude checks them with an account.</li>
    </ul>

    <RouterLink
      to="/workspaces"
      class="mt-7 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-butter-400 px-4 py-3 font-semibold text-butter-950 shadow-sm transition hover:bg-butter-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-butter-600 dark:bg-butter-300 dark:hover:bg-butter-200"
    >
      Go to my workspaces
      <ArrowRight class="size-5" aria-hidden="true" />
    </RouterLink>
    <button
      type="button"
      class="mt-3 w-full rounded-xl border border-stone-200 px-4 py-2.5 text-sm font-medium text-stone-700 transition hover:bg-butter-50 dark:border-stone-700 dark:text-stone-200 dark:hover:bg-stone-800"
      @click="$emit('signIn')"
    >
      Sign in with a phone number to keep them everywhere
    </button>
    <button
      type="button"
      class="mx-auto mt-4 flex items-center gap-1.5 text-sm font-medium text-rose-600 underline-offset-4 hover:underline dark:text-rose-400"
      @click="askDelete"
    >
      <Trash2 class="size-4" aria-hidden="true" /> Delete from this device
    </button>

    <ConfirmDialog
      :open="confirming"
      title="Delete everything on this device?"
      confirm-label="Delete"
      busy-label="Deleting"
      :icon="Trash2"
      :busy="deleting"
      :error="deleteError"
      @confirm="confirmDelete"
      @cancel="confirming = false"
    >
      {{ plural(summary.decks, 'deck') }} and {{ plural(summary.cards, 'card') }}, with their images
      and study progress, will be erased from this browser. This can't be undone; export a deck
      first to keep a copy.
    </ConfirmDialog>
  </section>
</template>
