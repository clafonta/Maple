<script setup lang="ts">
// Study a deck. With multiple choice (decks with enough different answers), the user picks
// an answer and Mochi rates it; otherwise they reveal the answer and rate themselves.
// The server picks the next card and runs FSRS; each rating returns the next state.
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { RouterLink } from 'vue-router'
import { ArrowLeft, Check, LoaderCircle, PartyPopper, X } from '@lucide/vue'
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
import { cardFaces, choiceRating, intervalLabel } from '@/lib/cards'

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
const picked = ref<number | null>(null) // multiple choice: the option chosen
const pickedRating = ref<Rating>(3)
const choosingRating = ref(false) // multiple choice: user overrides the automatic rating
let shownAt = Date.now()

const deckLink = computed(() => ({ name: 'deck', params: { id: props.id, deckId: props.deckId } }))

function show(next: StudyState) {
  state.value = next
  revealed.value = false
  picked.value = null
  choosingRating.value = false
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

const choices = computed(() => card.value?.choices ?? null)
const pickedCorrect = computed(
  () =>
    picked.value !== null && !!faces.value && choices.value?.[picked.value] === faces.value.answer,
)

function pick(index: number) {
  if (!choices.value || picked.value !== null || !faces.value) return
  picked.value = index
  revealed.value = true
  pickedRating.value = choiceRating(
    choices.value[index] === faces.value.answer,
    Date.now() - shownAt,
  )
}

function choiceClass(index: number): string {
  const base =
    'border-stone-200 bg-white text-stone-800 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-100'
  if (picked.value === null)
    return `${base} hover:border-butter-400 hover:bg-butter-50 dark:hover:border-butter-300/60 dark:hover:bg-stone-800`
  const isAnswer = choices.value?.[index] === faces.value?.answer
  if (isAnswer)
    return 'border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-100'
  if (index === picked.value)
    return 'border-rose-300 bg-rose-50 text-rose-900 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-100'
  return `${base} opacity-50`
}

const RATING_NAMES: Record<Rating, string> = { 1: 'Again', 2: 'Hard', 3: 'Good', 4: 'Easy' }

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

// Multiple choice: 1-4 pick an option, then Space or Enter continues.
// Show answer: Space or Enter reveals and then rates Good; 1-4 rate, as in Anki.
function onKey(e: KeyboardEvent) {
  if (e.metaKey || e.ctrlKey || e.altKey || !card.value) return
  const target = e.target instanceof Element ? e.target : null
  if (target?.closest('input, textarea, select')) return
  if (choices.value && !choosingRating.value) {
    const n = Number(e.key)
    if (picked.value === null && Number.isInteger(n) && n >= 1 && n <= choices.value.length) {
      e.preventDefault()
      pick(n - 1)
    } else if (
      picked.value !== null &&
      (e.key === ' ' || e.key === 'Enter') &&
      !target?.closest('button')
    ) {
      e.preventDefault()
      void rate(pickedRating.value)
    }
    return
  }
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
        <CardFace
          :question="faces.question"
          :answer="faces.answer"
          :revealed="revealed && (!choices || choosingRating)"
        />
      </div>

      <p
        v-if="error"
        class="mt-4 text-center text-sm text-rose-600 dark:text-rose-400"
        role="alert"
      >
        {{ error }}
      </p>

      <!-- Multiple choice -->
      <div v-if="choices && !choosingRating" class="mt-6">
        <ol class="grid gap-2.5 sm:grid-cols-2" aria-label="Choose the answer">
          <li v-for="(choice, i) in choices" :key="i">
            <button
              type="button"
              :disabled="picked !== null"
              class="flex h-full w-full items-start gap-3 rounded-2xl border px-4 py-3.5 text-left transition disabled:cursor-default"
              :class="choiceClass(i)"
              :aria-keyshortcuts="String(i + 1)"
              @click="pick(i)"
            >
              <span
                class="flex size-6 shrink-0 items-center justify-center rounded-lg bg-stone-100 text-xs font-semibold text-stone-500 dark:bg-stone-800 dark:text-stone-400"
                aria-hidden="true"
              >
                <Check
                  v-if="picked !== null && choice === faces.answer"
                  class="size-4 text-emerald-600"
                />
                <X v-else-if="picked === i" class="size-4 text-rose-600" />
                <template v-else>{{ i + 1 }}</template>
              </span>
              <span class="min-w-0 break-words whitespace-pre-line">{{ choice }}</span>
            </button>
          </li>
        </ol>

        <div v-if="picked !== null" class="mt-5">
          <p
            class="text-center font-medium"
            :class="
              pickedCorrect
                ? 'text-emerald-700 dark:text-emerald-400'
                : 'text-rose-700 dark:text-rose-400'
            "
            role="status"
          >
            {{
              pickedCorrect
                ? pickedRating === 4
                  ? 'Correct, and quick!'
                  : 'Correct!'
                : 'Not quite.'
            }}
            <span class="font-normal text-stone-500 dark:text-stone-400">
              {{ RATING_NAMES[pickedRating] }} · see it again in
              {{ intervalLabel(state!.now, card.intervals[String(pickedRating)]!) }}
            </span>
          </p>
          <button
            type="button"
            :disabled="rating !== null"
            class="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-butter-400 px-4 py-3.5 text-lg font-semibold text-butter-950 shadow-sm transition hover:bg-butter-300 disabled:opacity-60 dark:bg-butter-300 dark:hover:bg-butter-200"
            @click="rate(pickedRating)"
          >
            <LoaderCircle v-if="rating !== null" class="size-5 animate-spin" aria-label="Saving" />
            <template v-else>
              Continue
              <span class="hidden text-sm font-normal opacity-60 sm:inline">Space</span>
            </template>
          </button>
          <p class="mt-3 text-center">
            <button
              type="button"
              class="text-sm text-stone-500 underline-offset-4 hover:text-stone-800 hover:underline dark:text-stone-400 dark:hover:text-stone-100"
              @click="choosingRating = true"
            >
              {{ pickedCorrect ? 'Guessed it? Rate it yourself' : 'Rate it yourself' }}
            </button>
          </p>
        </div>
      </div>

      <div v-else class="mt-6">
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
