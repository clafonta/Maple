<script setup lang="ts">
// Study a deck, answering each card one of three ways (the choice is remembered):
//   Type   - type the answer; Mochi checks it and rates it
//   Choose - pick from four answers (decks with enough different answers)
//   Flip   - reveal the answer and rate yourself, as in Anki
// The server picks the next card and runs FSRS; each rating returns the next state.
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import { ArrowLeft, Check, LoaderCircle, PartyPopper, Undo2, X } from '@lucide/vue'
import CardFace from '@/components/CardFace.vue'
import {
  ApiError,
  errorMessage,
  getDeck,
  getStudy,
  reviewCard,
  undoReview,
  type Deck,
  type Rating,
  type StudyState,
} from '@/lib/api'
import { authed } from '@/lib/auth'
import { checkAnswer, diffAnswer, normalize, typedRating, type DiffPart } from '@/lib/answer'
import { cardFaces, choiceRating, intervalLabel } from '@/lib/cards'

const props = defineProps<{ id: string; deckId: string }>()
const route = useRoute()
const router = useRouter()

type Mode = 'type' | 'choose' | 'flip'
const MODE_KEY = 'mochi.studyMode'
const MODES: { value: Mode; label: string; hint: string }[] = [
  { value: 'type', label: 'Type', hint: 'Type the answer' },
  { value: 'choose', label: 'Choose', hint: 'Pick from four answers' },
  { value: 'flip', label: 'Flip', hint: 'Show the answer and rate yourself' },
]

function storedMode(): Mode {
  const v = localStorage.getItem(MODE_KEY)
  return v === 'choose' || v === 'flip' ? v : 'type'
}

const tz = Intl.DateTimeFormat().resolvedOptions().timeZone
const deck = ref<Deck | null>(null)
const state = ref<StudyState | null>(null)
const loading = ref(true)
const notFound = ref(false)
const error = ref('')
const mode = ref<Mode>(storedMode())
const revealed = ref(false)
const rating = ref<Rating | null>(null) // the rating being saved
const reviewedCount = ref(0)
const choosingRating = ref(false) // Type/Choose: the user overrides Mochi's rating
const undoStack = ref<string[]>([]) // cards rated this session, most recent last
const undoing = ref(false)
const MAX_UNDO = 50
let shownAt = Date.now()

// Type
const typed = ref('')
const typedResult = ref<{ verdict: 'correct' | 'close' | 'wrong'; diff: DiffPart[] } | null>(null)
const answerField = ref<HTMLInputElement>()
// Choose
const picked = ref<number | null>(null)
// Type and Choose: Mochi's rating for the answer given
const autoRating = ref<Rating | null>(null)
const continueButton = ref<HTMLButtonElement>()

const deckLink = computed(() => ({ name: 'deck', params: { id: props.id, deckId: props.deckId } }))
const card = computed(() => state.value?.card ?? null)
const faces = computed(() =>
  card.value ? cardFaces(card.value.fields, card.value.template, card.value.style) : null,
)
const choices = computed(() => card.value?.choices ?? null)

/** The mode this card is studied in: Flip when there's no answer to check, Type when Choose has no options. */
const cardMode = computed<Mode>(() => {
  if (!faces.value?.answerText.trim()) return 'flip'
  if (mode.value === 'choose' && !choices.value) return 'type'
  return mode.value
})
const answered = computed(() => autoRating.value !== null)

async function focusForCard() {
  await nextTick()
  if (cardMode.value === 'type' && !answered.value) answerField.value?.focus()
}

function show(next: StudyState) {
  state.value = next
  revealed.value = false
  choosingRating.value = false
  typed.value = ''
  typedResult.value = null
  picked.value = null
  autoRating.value = null
  shownAt = Date.now()
  void focusForCard()
}

function setMode(m: Mode) {
  if (answered.value || revealed.value) return
  mode.value = m
  localStorage.setItem(MODE_KEY, m)
  void focusForCard()
}

async function load() {
  const firstCard = typeof route.query.first === 'string' ? route.query.first : undefined
  loading.value = true
  notFound.value = false
  error.value = ''
  try {
    const [d, s] = await Promise.all([
      authed((t) => getDeck(t, props.id, props.deckId)),
      authed((t) => getStudy(t, props.id, props.deckId, tz, fetch, firstCard)),
    ])
    // Only the first load: drop ?first= so a reload goes back to the usual order.
    if (firstCard) void router.replace({ query: {} })
    deck.value = d.deck
    show(s)
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) notFound.value = true
    else error.value = errorMessage(err)
  } finally {
    loading.value = false
    void focusForCard()
  }
}

async function afterAnswer(r: Rating) {
  autoRating.value = r
  revealed.value = true
  await nextTick()
  continueButton.value?.focus()
}

// ------------------------------------------------------------------ Type

function submitTyped() {
  if (!faces.value || answered.value) return
  const elapsed = Date.now() - shownAt
  const { verdict, target } = checkAnswer(typed.value, faces.value.answerText)
  const t = normalize(typed.value)
  typedResult.value = { verdict, diff: t && verdict !== 'correct' ? diffAnswer(t, target) : [] }
  void afterAnswer(typedRating(verdict, elapsed))
}

const DIFF_CLASS: Record<DiffPart['kind'], string> = {
  same: '',
  extra:
    'rounded px-0.5 bg-rose-100 text-rose-800 line-through dark:bg-rose-950/60 dark:text-rose-200',
  missing:
    'rounded px-0.5 bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200',
}

// ------------------------------------------------------------------ Choose

const pickedCorrect = computed(
  () =>
    picked.value !== null &&
    !!faces.value &&
    choices.value?.[picked.value] === faces.value.answerText,
)

function pick(index: number) {
  if (!choices.value || answered.value || !faces.value) return
  picked.value = index
  void afterAnswer(
    choiceRating(choices.value[index] === faces.value.answerText, Date.now() - shownAt),
  )
}

function choiceClass(index: number): string {
  const base =
    'border-stone-200 bg-white text-stone-800 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-100'
  if (picked.value === null)
    return `${base} hover:border-butter-400 hover:bg-butter-50 dark:hover:border-butter-300/60 dark:hover:bg-stone-800`
  if (choices.value?.[index] === faces.value?.answerText)
    return 'border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-100'
  if (index === picked.value)
    return 'border-rose-300 bg-rose-50 text-rose-900 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-100'
  return `${base} opacity-50`
}

// ------------------------------------------------------------------ result and rating

const RATING_NAMES: Record<Rating, string> = { 1: 'Again', 2: 'Hard', 3: 'Good', 4: 'Easy' }

const verdict = computed(() => {
  if (cardMode.value === 'type' && typedResult.value) {
    const v = typedResult.value.verdict
    if (v === 'correct')
      return { tone: 'good', text: autoRating.value === 4 ? 'Correct, and quick!' : 'Correct!' }
    if (v === 'close') return { tone: 'close', text: 'Almost. Check the highlighted letters.' }
    return { tone: 'bad', text: typed.value.trim() ? 'Not quite.' : 'Here’s the answer.' }
  }
  if (cardMode.value === 'choose' && picked.value !== null) {
    return pickedCorrect.value
      ? { tone: 'good', text: autoRating.value === 4 ? 'Correct, and quick!' : 'Correct!' }
      : { tone: 'bad', text: 'Not quite.' }
  }
  return null
})

const TONE_CLASS: Record<string, string> = {
  good: 'text-emerald-700 dark:text-emerald-400',
  close: 'text-amber-700 dark:text-amber-400',
  bad: 'text-rose-700 dark:text-rose-400',
}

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
    undoStack.value = [...undoStack.value, c.id].slice(-MAX_UNDO)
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

async function undo() {
  const cardId = undoStack.value[undoStack.value.length - 1]
  if (!cardId || undoing.value || rating.value) return
  undoing.value = true
  error.value = ''
  try {
    const next = await authed((t) => undoReview(t, props.id, props.deckId, cardId, tz))
    undoStack.value = undoStack.value.slice(0, -1)
    reviewedCount.value = Math.max(reviewedCount.value - 1, 0)
    show(next)
  } catch (err) {
    error.value = errorMessage(err)
    // A rating that can't be undone blocks the ones before it too.
    if (err instanceof ApiError && err.code === 'undo_unavailable') undoStack.value = []
  } finally {
    undoing.value = false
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

/** The four rating buttons show in Flip mode, and in Type/Choose after "Rate it yourself". */
const showRatingButtons = computed(
  () => revealed.value && (cardMode.value === 'flip' || choosingRating.value),
)

// Keys: Choose 1-4 picks; after answering, Space or Enter continues.
// Flip (and "Rate it yourself"): Space or Enter reveals, then rates Good; 1-4 rate.
function onKey(e: KeyboardEvent) {
  const target = e.target instanceof Element ? e.target : null
  if (target?.closest('input, textarea, select')) return
  // Z or Ctrl/Cmd+Z: undo the last rating.
  if (e.key.toLowerCase() === 'z' && !e.altKey && !e.shiftKey && undoStack.value.length) {
    e.preventDefault()
    void undo()
    return
  }
  if (e.metaKey || e.ctrlKey || e.altKey || !card.value) return
  const space = e.key === ' ' || e.key === 'Enter'
  if (space && target?.closest('button, a')) return // the focused control handles it

  if (showRatingButtons.value) {
    if (space) {
      e.preventDefault()
      void rate(3)
    } else if (['1', '2', '3', '4'].includes(e.key)) {
      e.preventDefault()
      void rate(Number(e.key) as Rating)
    }
    return
  }
  if (answered.value && space) {
    e.preventDefault()
    void rate(autoRating.value!)
    return
  }
  if (cardMode.value === 'flip' && !revealed.value && space) {
    e.preventDefault()
    revealed.value = true
  } else if (cardMode.value === 'choose' && !answered.value) {
    const n = Number(e.key)
    if (Number.isInteger(n) && n >= 1 && n <= (choices.value?.length ?? 0)) {
      e.preventDefault()
      pick(n - 1)
    }
  } else if (cardMode.value === 'type' && !answered.value && e.key.length === 1) {
    // Start typing anywhere: send the key to the answer box.
    answerField.value?.focus()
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
      <div class="flex shrink-0 items-center gap-4">
        <button
          v-if="undoStack.length"
          type="button"
          :disabled="undoing || rating !== null"
          class="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-sm text-stone-500 transition hover:bg-butter-100 hover:text-stone-800 disabled:opacity-50 dark:text-stone-400 dark:hover:bg-stone-800 dark:hover:text-stone-100"
          title="Undo the last rating (Z)"
          aria-keyshortcuts="Z"
          @click="undo"
        >
          <LoaderCircle v-if="undoing" class="size-4 animate-spin" aria-hidden="true" />
          <Undo2 v-else class="size-4" aria-hidden="true" />
          Undo
        </button>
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
    </div>

    <div v-if="loading" class="mt-24 flex justify-center">
      <LoaderCircle class="size-6 animate-spin text-butter-600" aria-label="Loading" />
    </div>

    <div v-else-if="notFound" class="py-16 text-center">
      <h1 class="text-xl font-semibold">Deck not found</h1>
    </div>

    <template v-else-if="card && faces">
      <h1 class="sr-only">Studying {{ deck?.name }}</h1>

      <div class="mt-5 flex justify-center">
        <div
          class="inline-flex rounded-xl border border-stone-200 bg-white p-1 text-sm dark:border-stone-700 dark:bg-stone-900"
          role="radiogroup"
          aria-label="How to answer"
        >
          <button
            v-for="m in MODES"
            :key="m.value"
            type="button"
            role="radio"
            :aria-checked="mode === m.value"
            :title="m.hint"
            :disabled="(answered || revealed) && mode !== m.value"
            class="rounded-lg px-3 py-1 font-medium transition disabled:opacity-40"
            :class="
              mode === m.value
                ? 'bg-butter-200 text-butter-950 dark:bg-butter-300'
                : 'text-stone-600 hover:text-stone-900 dark:text-stone-400 dark:hover:text-stone-100'
            "
            @click="setMode(m.value)"
          >
            {{ m.label }}
          </button>
        </div>
      </div>
      <p
        v-if="mode !== cardMode"
        class="mt-2 text-center text-xs text-stone-500 dark:text-stone-400"
      >
        {{
          cardMode === 'flip'
            ? 'This card has no answer to check, so it’s studied by flipping.'
            : 'This deck needs at least four different answers for choices, so type this one.'
        }}
      </p>

      <div class="mt-4" aria-live="polite">
        <CardFace
          :question="faces.question"
          :answer="faces.answer"
          :cloze="faces.cloze"
          :extra="faces.extra"
          :revealed="(revealed && cardMode !== 'choose') || choosingRating"
        />
      </div>

      <p
        v-if="error"
        class="mt-4 text-center text-sm text-rose-600 dark:text-rose-400"
        role="alert"
      >
        {{ error }}
      </p>

      <!-- Type the answer -->
      <form
        v-if="cardMode === 'type' && !choosingRating"
        class="mt-6"
        novalidate
        @submit.prevent="submitTyped"
      >
        <label for="typed-answer" class="sr-only">Your answer</label>
        <div class="flex gap-2">
          <input
            id="typed-answer"
            ref="answerField"
            v-model="typed"
            type="text"
            autocomplete="off"
            autocapitalize="none"
            autocorrect="off"
            spellcheck="false"
            enterkeyhint="done"
            :readonly="answered"
            placeholder="Type the answer"
            class="min-w-0 flex-1 rounded-2xl border bg-white px-4 py-3.5 text-lg text-stone-900 outline-none transition placeholder:text-stone-400 focus:ring-4 dark:bg-stone-900 dark:text-stone-100 dark:placeholder:text-stone-500"
            :class="
              !typedResult
                ? 'border-stone-200 focus:border-butter-500 focus:ring-butter-200 dark:border-stone-700 dark:focus:border-butter-400 dark:focus:ring-butter-400/20'
                : typedResult.verdict === 'correct'
                  ? 'border-emerald-300 bg-emerald-50 focus:ring-emerald-100 dark:border-emerald-700 dark:bg-emerald-950/40 dark:focus:ring-emerald-900/40'
                  : typedResult.verdict === 'close'
                    ? 'border-amber-300 bg-amber-50 focus:ring-amber-100 dark:border-amber-700 dark:bg-amber-950/40 dark:focus:ring-amber-900/40'
                    : 'border-rose-300 bg-rose-50 focus:ring-rose-100 dark:border-rose-800 dark:bg-rose-950/40 dark:focus:ring-rose-900/40'
            "
          />
          <button
            v-if="!answered"
            type="submit"
            class="rounded-2xl bg-butter-400 px-5 text-lg font-semibold text-butter-950 shadow-sm transition hover:bg-butter-300 dark:bg-butter-300 dark:hover:bg-butter-200"
          >
            Check
          </button>
        </div>
        <p v-if="!answered" class="mt-2 text-center">
          <button
            type="button"
            class="text-sm text-stone-500 underline-offset-4 hover:text-stone-800 hover:underline dark:text-stone-400 dark:hover:text-stone-100"
            @click="submitTyped"
          >
            I don’t know
          </button>
        </p>
        <p
          v-if="typedResult?.diff.length"
          class="mt-3 text-center text-lg break-words whitespace-pre-wrap"
          aria-label="Differences from the answer"
        >
          <span v-for="(part, i) in typedResult.diff" :key="i" :class="DIFF_CLASS[part.kind]">{{
            part.text
          }}</span>
        </p>
      </form>

      <!-- Choose from four -->
      <ol
        v-if="cardMode === 'choose' && !choosingRating"
        class="mt-6 grid gap-2.5 sm:grid-cols-2"
        aria-label="Choose the answer"
      >
        <li v-for="(choice, i) in choices" :key="i">
          <button
            type="button"
            :disabled="answered"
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
                v-if="answered && choice === faces.answerText"
                class="size-4 text-emerald-600"
              />
              <X v-else-if="picked === i" class="size-4 text-rose-600" />
              <template v-else>{{ i + 1 }}</template>
            </span>
            <span class="min-w-0 break-words whitespace-pre-line">{{ choice }}</span>
          </button>
        </li>
      </ol>

      <!-- Result of a typed or chosen answer -->
      <div v-if="answered && !choosingRating" class="mt-5">
        <p
          v-if="verdict"
          class="text-center font-medium"
          :class="TONE_CLASS[verdict.tone]"
          role="status"
        >
          {{ verdict.text }}
          <span class="font-normal text-stone-500 dark:text-stone-400">
            {{ RATING_NAMES[autoRating!] }} · see it again in
            {{ intervalLabel(state!.now, card.intervals[String(autoRating)]!) }}
          </span>
        </p>
        <button
          ref="continueButton"
          type="button"
          :disabled="rating !== null"
          class="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-butter-400 px-4 py-3.5 text-lg font-semibold text-butter-950 shadow-sm transition hover:bg-butter-300 focus-visible:ring-4 focus-visible:ring-butter-200 focus-visible:outline-none disabled:opacity-60 dark:bg-butter-300 dark:hover:bg-butter-200 dark:focus-visible:ring-butter-400/30"
          @click="rate(autoRating!)"
        >
          <LoaderCircle v-if="rating !== null" class="size-5 animate-spin" aria-label="Saving" />
          <template v-else>
            Continue
            <span class="hidden text-sm font-normal opacity-60 sm:inline">Enter</span>
          </template>
        </button>
        <p class="mt-3 text-center">
          <button
            type="button"
            class="text-sm text-stone-500 underline-offset-4 hover:text-stone-800 hover:underline dark:text-stone-400 dark:hover:text-stone-100"
            @click="choosingRating = true"
          >
            {{ verdict?.tone === 'good' ? 'Guessed it? Rate it yourself' : 'Rate it yourself' }}
          </button>
        </p>
      </div>

      <!-- Flip: show answer, then rate yourself -->
      <div v-if="cardMode === 'flip' || choosingRating" class="mt-6">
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
        <template v-else-if="deck?.newPerDay === 0">
          New cards are paused for this deck. Change “New cards per day” in its settings.
        </template>
        <template v-else-if="!reviewedCount">
          You've started today's {{ deck?.newPerDay }} new cards. More unlock tomorrow, or raise
          “New cards per day” in the deck's settings.
        </template>
      </p>
      <p v-if="error" class="mt-3 text-sm text-rose-600 dark:text-rose-400" role="alert">
        {{ error }}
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
