<script setup lang="ts">
// Study a deck: show the question, reveal the answer, rate it. The server picks the next
// card and runs FSRS; each rating returns the next state, so there's one request per card.
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { RouterLink } from 'vue-router'
import { ArrowLeft, LoaderCircle, PartyPopper } from '@lucide/vue'
import CardFace from '@/components/CardFace.vue'
import {
  ApiError,
  errorMessage,
  getDeck,
  getStudy,
  reviewCard,
  type Deck,
  type Rating,
  type StudyState,
} from '@/lib/api'
import { authed } from '@/lib/auth'
import { cardFaces, intervalLabel } from '@/lib/cards'

const props = defineProps<{ id: string; deckId: string }>()

const tz = Intl.DateTimeFormat().resolvedOptions().timeZone
const deck = ref<Deck | null>(null)
const state = ref<StudyState | null>(null)
const loading = ref(true)
const notFound = ref(false)
const error = ref('')
const revealed = ref(false)
const rating = ref<Rating | null>(null)
const reviewedCount = ref(0)
let shownAt = Date.now()

const deckLink = computed(() => ({ name: 'deck', params: { id: props.id, deckId: props.deckId } }))

function show(next: StudyState) {
  state.value = next
  revealed.value = false
  shownAt = Date.now()
}

async function load() {
  loading.value = true
  notFound.value = false
  error.value = ''
  try {
    const [d, s] = await Promise.all([
      authed((t) => getDeck(t, props.id, props.deckId)),
      authed((t) => getStudy(t, props.id, props.deckId, tz)),
    ])
    deck.value = d.deck
    show(s)
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) notFound.value = true
    else error.value = errorMessage(err)
  } finally {
    loading.value = false
  }
}

const card = computed(() => state.value?.card ?? null)
const faces = computed(() =>
  card.value ? cardFaces(card.value.fields, card.value.template) : null,
)

async function rate(r: Rating) {
  const c = card.value
  if (!c || !revealed.value || rating.value) return
  rating.value = r
  error.value = ''
  try {
    const next = await authed((t) =>
      reviewCard(t, props.id, props.deckId, c.id, {
        rating: r,
        tz,
        durationMs: Math.min(Date.now() - shownAt, 3_600_000),
      }),
    )
    reviewedCount.value += 1
    show(next)
  } catch (err) {
    if (err instanceof ApiError && err.code === 'card_changed') {
      // Reviewed in another tab: move on to whatever is next now.
      show(await authed((t) => getStudy(t, props.id, props.deckId, tz)))
    } else {
      error.value = errorMessage(err)
    }
  } finally {
    rating.value = null
  }
}

const BUTTONS: { rating: Rating; label: string; key: string; cls: string }[] = [
  {
    rating: 1,
    label: 'Again',
    key: '1',
    cls: 'border-rose-200 bg-rose-50 text-rose-800 hover:bg-rose-100 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200 dark:hover:bg-rose-950/70',
  },
  {
    rating: 2,
    label: 'Hard',
    key: '2',
    cls: 'border-stone-200 bg-white text-stone-800 hover:bg-stone-50 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-100 dark:hover:bg-stone-800',
  },
  {
    rating: 3,
    label: 'Good',
    key: '3',
    cls: 'border-butter-300 bg-butter-300 text-butter-950 hover:bg-butter-200 dark:border-butter-300 dark:bg-butter-300 dark:hover:bg-butter-200',
  },
  {
    rating: 4,
    label: 'Easy',
    key: '4',
    cls: 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-200 dark:hover:bg-emerald-950/70',
  },
]

// Space or Enter reveals and then rates Good; 1-4 rate, as in Anki.
function onKey(e: KeyboardEvent) {
  if (e.metaKey || e.ctrlKey || e.altKey || !card.value) return
  const target = e.target instanceof Element ? e.target : null
  if (target?.closest('input, textarea, select')) return
  if (!revealed.value && (e.key === ' ' || e.key === 'Enter')) {
    e.preventDefault()
    revealed.value = true
  } else if (revealed.value && (e.key === ' ' || e.key === 'Enter') && !target?.closest('button')) {
    e.preventDefault()
    void rate(3)
  } else if (revealed.value && ['1', '2', '3', '4'].includes(e.key)) {
    e.preventDefault()
    void rate(Number(e.key) as Rating)
  }
}

function formatWhen(iso: string): string {
  const d = new Date(iso)
  const sameDay = d.toDateString() === new Date().toDateString()
  return sameDay
    ? d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
    : d.toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' })
}

onMounted(() => window.addEventListener('keydown', onKey))
onBeforeUnmount(() => window.removeEventListener('keydown', onKey))
watch(() => [props.id, props.deckId], load, { immediate: true })
</script>

<template>
  <div class="mx-auto max-w-2xl pt-6">
    <div class="flex items-center justify-between gap-4">
      <RouterLink
        :to="deckLink"
        class="inline-flex min-w-0 items-center gap-1 text-sm text-stone-500 hover:text-stone-800 dark:text-stone-400 dark:hover:text-stone-100"
      >
        <ArrowLeft class="size-4 shrink-0" aria-hidden="true" />
        <span class="truncate">{{ deck?.name ?? 'Back to deck' }}</span>
      </RouterLink>
      <p
        v-if="state && card"
        class="flex shrink-0 gap-3 text-sm tabular-nums"
        aria-label="Cards left"
      >
        <span class="text-sky-600 dark:text-sky-400" title="New">{{ state.counts.new }}</span>
        <span class="text-rose-600 dark:text-rose-400" title="Learning">{{
          state.counts.learning
        }}</span>
        <span class="text-emerald-600 dark:text-emerald-400" title="To review">{{
          state.counts.review
        }}</span>
      </p>
    </div>

    <div v-if="loading" class="mt-24 flex justify-center">
      <LoaderCircle class="size-6 animate-spin text-butter-600" aria-label="Loading" />
    </div>

    <div v-else-if="notFound" class="py-16 text-center">
      <h1 class="text-xl font-semibold">Deck not found</h1>
    </div>

    <template v-else-if="card && faces">
      <h1 class="sr-only">Studying {{ deck?.name }}</h1>
      <div class="mt-6" aria-live="polite">
        <CardFace :question="faces.question" :answer="faces.answer" :revealed="revealed" />
      </div>

      <p
        v-if="error"
        class="mt-4 text-center text-sm text-rose-600 dark:text-rose-400"
        role="alert"
      >
        {{ error }}
      </p>

      <div class="mt-6">
        <button
          v-if="!revealed"
          type="button"
          class="w-full rounded-2xl bg-butter-400 px-4 py-3.5 text-lg font-semibold text-butter-950 shadow-sm transition hover:bg-butter-300 dark:bg-butter-300 dark:hover:bg-butter-200"
          @click="revealed = true"
        >
          Show answer
          <span class="ml-1 hidden text-sm font-normal opacity-60 sm:inline">Space</span>
        </button>
        <div v-else class="grid grid-cols-4 gap-2 sm:gap-3">
          <button
            v-for="b in BUTTONS"
            :key="b.rating"
            type="button"
            :disabled="rating !== null"
            class="flex flex-col items-center rounded-2xl border px-2 py-3 font-semibold transition disabled:opacity-60"
            :class="b.cls"
            :aria-keyshortcuts="b.key"
            @click="rate(b.rating)"
          >
            <LoaderCircle
              v-if="rating === b.rating"
              class="size-5 animate-spin"
              aria-label="Saving"
            />
            <template v-else>
              {{ b.label }}
              <span class="mt-0.5 text-xs font-normal opacity-70">
                {{ intervalLabel(state!.now, card.intervals[String(b.rating)]!) }}
              </span>
            </template>
          </button>
        </div>
      </div>
    </template>

    <div
      v-else-if="state"
      class="mt-10 flex flex-col items-center rounded-3xl border border-butter-200 bg-white/70 px-6 py-14 text-center dark:border-stone-800 dark:bg-stone-900/60"
    >
      <span
        class="flex size-14 items-center justify-center rounded-2xl bg-butter-100 text-butter-700 dark:bg-butter-400/10 dark:text-butter-300"
      >
        <PartyPopper class="size-7" aria-hidden="true" />
      </span>
      <h1 class="mt-4 text-xl font-semibold">
        {{ reviewedCount ? 'All done for now' : 'Nothing to study right now' }}
      </h1>
      <p class="mt-2 max-w-sm text-stone-600 dark:text-stone-400">
        <template v-if="reviewedCount">
          You reviewed {{ reviewedCount }} {{ reviewedCount === 1 ? 'card' : 'cards' }}.
        </template>
        <template v-if="state.nextDueAt">
          The next card is due {{ formatWhen(state.nextDueAt) }}.
        </template>
        <template v-else-if="!reviewedCount">
          You've started today's new cards. More unlock tomorrow.
        </template>
      </p>
      <RouterLink
        :to="deckLink"
        class="mt-6 rounded-xl bg-butter-400 px-4 py-2.5 font-semibold text-butter-950 shadow-sm hover:bg-butter-300 dark:bg-butter-300 dark:hover:bg-butter-200"
      >
        Back to deck
      </RouterLink>
    </div>

    <div
      v-else-if="error"
      class="mt-8 rounded-2xl border border-rose-200 bg-rose-50 p-5 text-sm text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-300"
      role="alert"
    >
      {{ error }}
      <button type="button" class="ml-2 font-medium underline underline-offset-4" @click="load">
        Try again
      </button>
    </div>
  </div>
</template>
