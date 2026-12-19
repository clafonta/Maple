<script setup lang="ts">
// Workspaces, signed in: decks saved on this device (from using Maple without an account) can
// move to the account. Shown until they're moved or put off for this visit.
import { onMounted, ref } from 'vue'
import { LoaderCircle, MonitorSmartphone, Trash2 } from '@lucide/vue'
import ConfirmDialog from '@/components/ConfirmDialog.vue'
import { errorMessage } from '@/lib/api'
import { authed, useAuth } from '@/lib/auth'
import { clearDevice, deviceSummary } from '@/lib/device'
import { moveDeviceDecks, type MoveProgress, type MoveResult } from '@/lib/device/move'

const emit = defineEmits<{ moved: [] }>()
const LATER_KEY = 'maple.moveLater'

const { state } = useAuth()
const summary = ref<{ decks: number; cards: number } | null>(null)
const progress = ref<MoveProgress | null>(null)
const result = ref<MoveResult | null>(null)
const error = ref('')

onMounted(async () => {
  if (state.status !== 'signed-in' || sessionStorage.getItem(LATER_KEY)) return
  try {
    const s = await deviceSummary()
    if (s.decks) summary.value = s
  } catch {
    // No device storage here: nothing to move.
  }
})

async function move() {
  error.value = ''
  progress.value = { done: 0, total: summary.value?.decks ?? 0 }
  try {
    // authed gives a fresh token for each call made inside.
    result.value = await authed((token) => moveDeviceDecks(token, (p) => (progress.value = p)))
    summary.value = null
    emit('moved')
  } catch (err) {
    error.value = `${errorMessage(err)} The decks not moved yet are still on this device.`
    summary.value = await deviceSummary().catch(() => null)
    emit('moved')
  } finally {
    progress.value = null
  }
}

const confirming = ref(false)
const deleting = ref(false)
const deleteError = ref('')

async function confirmDelete() {
  deleting.value = true
  deleteError.value = ''
  try {
    await clearDevice()
    confirming.value = false
    summary.value = null
  } catch {
    deleteError.value =
      "Couldn't delete them. Try again, or clear this site's data in your browser."
  } finally {
    deleting.value = false
  }
}

function later() {
  sessionStorage.setItem(LATER_KEY, '1')
  summary.value = null
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`
</script>

<template>
  <section
    v-if="summary || result"
    class="mt-6 rounded-2xl border border-butter-200 bg-butter-50/70 p-5 dark:border-stone-700 dark:bg-stone-900/70"
    aria-labelledby="move-title"
  >
    <div class="flex items-start gap-3">
      <MonitorSmartphone
        class="mt-0.5 size-5 shrink-0 text-butter-700 dark:text-butter-300"
        aria-hidden="true"
      />
      <div class="min-w-0 flex-1">
        <template v-if="result && !summary">
          <h2 id="move-title" class="font-semibold">Your decks are in your account</h2>
          <p class="mt-1 text-sm text-stone-600 dark:text-stone-300" role="status">
            Moved {{ plural(result.moved, 'deck') }} ({{ plural(result.cards, 'card') }})<template
              v-if="result.skipped"
              >; {{ plural(result.skipped, 'deck') }} you already had stayed as they were</template
            >.<template v-if="result.imagesRefused">
              {{ plural(result.imagesRefused, 'image') }} couldn't be used in Maple, so those cards
              came without them.</template
            >
            Which cards needed work starts fresh.
          </p>
        </template>
        <template v-else-if="summary">
          <h2 id="move-title" class="font-semibold">
            {{ plural(summary.decks, 'deck') }} saved on this device
          </h2>
          <p class="mt-1 text-sm text-stone-600 dark:text-stone-300">
            Move them to your account to have them on every device. Decks you already have here stay
            as they are.
          </p>
          <p v-if="error" class="mt-2 text-sm text-rose-600 dark:text-rose-400" role="alert">
            {{ error }}
          </p>
          <div class="mt-4 flex flex-wrap items-center gap-2">
            <button
              type="button"
              class="inline-flex items-center gap-2 rounded-xl bg-butter-400 px-4 py-2 text-sm font-semibold text-butter-950 shadow-sm transition hover:bg-butter-300 disabled:opacity-60 dark:bg-butter-300 dark:hover:bg-butter-200"
              :disabled="!!progress"
              @click="move"
            >
              <LoaderCircle v-if="progress" class="size-4 animate-spin" aria-hidden="true" />
              {{
                progress
                  ? `Moving deck ${Math.min(progress.done + 1, progress.total)} of ${progress.total}…`
                  : 'Move them to my account'
              }}
            </button>
            <button
              v-if="!progress"
              type="button"
              class="rounded-xl px-3 py-2 text-sm font-medium text-stone-600 hover:text-stone-900 dark:text-stone-300 dark:hover:text-stone-100"
              @click="later"
            >
              Not now
            </button>
            <button
              v-if="!progress"
              type="button"
              class="ml-auto inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-sm font-medium text-rose-600 hover:text-rose-800 dark:text-rose-400 dark:hover:text-rose-300"
              @click="((deleteError = ''), (confirming = true))"
            >
              <Trash2 class="size-4" aria-hidden="true" /> Delete from this device
            </button>
          </div>
        </template>
      </div>
    </div>

    <ConfirmDialog
      v-if="summary"
      :open="confirming"
      title="Delete the decks on this device?"
      confirm-label="Delete"
      busy-label="Deleting"
      :icon="Trash2"
      :busy="deleting"
      :error="deleteError"
      @confirm="confirmDelete"
      @cancel="confirming = false"
    >
      {{ plural(summary.decks, 'deck') }} and {{ plural(summary.cards, 'card') }} saved in this
      browser, with their images, will be erased. Your account isn't affected. This can't be undone.
    </ConfirmDialog>
  </section>
</template>
