<script setup lang="ts">
// Study a deck, answering each card one of three ways (the choice is remembered):
//   Type   - type the answer; Mochi checks it and rates it
//   Choose - pick from four answers (decks with enough different answers)
//   Flip   - reveal the answer and rate yourself, as in Anki
// The server picks the next card and runs FSRS; each rating returns the next state.
// Practice (the /practice route) runs through every card in the deck in the browser, cards
// that need work first: ratings don't change the schedule, and Again brings a card back a few
// cards later. Each answer still updates "needs work" on the server. ?weak=1 practices only
// the cards that need work.
// Full screen and phone-first: the card fills the middle and turns over to show the
// answer; everything to tap is in the bottom bar, within reach of a thumb.
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import {
  LoaderCircle,
  PartyPopper,
  RotateCcw,
  Shuffle,
  Sparkles,
  Target,
  Undo2,
  X,
} from '@lucide/vue'
import FlashCard from '@/components/FlashCard.vue'
import {
  ApiError,
  errorMessage,
  getDeck,
  getStudy,
  gradeAnswer,
  practiceAnswer,
  listNotes,
  reviewCard,
  undoReview,
  type Deck,
  type Rating,
  type StudyCard,
  type StudyState,
} from '@/lib/api'
import { authed } from '@/lib/auth'
import { checkAnswer, diffAnswer, normalize, typedRating, type DiffPart } from '@/lib/answer'
import { cardFaces, choiceRating, intervalLabel, type TextPart } from '@/lib/cards'
import { afterPracticeRating, practiceDeck } from '@/lib/practice'

const props = defineProps<{ id: string; deckId: string; practice?: boolean; weak?: boolean }>()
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
const peeking = ref(false) // answer shown, but the card is turned back to the question
const rating = ref<Rating | null>(null) // the rating being saved
const reviewedCount = ref(0)
const choosingRating = ref(false) // Type/Choose: the user overrides Mochi's rating
const undoStack = ref<string[]>([]) // cards rated this session, most recent last
const undoing = ref(false)
const MAX_UNDO = 50
let shownAt = Date.now()

// Type
const typed = ref('')
const typedResult = ref<{
  verdict: 'correct' | 'close' | 'wrong'
  diff: DiffPart[]
  /** Claude's explanation, when it checked the answer. */
  feedback: string | null
} | null>(null)
const grading = ref(false) // asking Claude about a typed answer
const answerField = ref<HTMLInputElement>()
// Choose
const picked = ref<number | null>(null)
// Type and Choose: Mochi's rating for the answer given
const autoRating = ref<Rating | null>(null)
const continueButton = ref<HTMLButtonElement>()

// Practice: the cards left in this run, and the queue before each rating (for undo).
const practiceQueue = ref<StudyCard[]>([])
const practiceTotal = ref(0)
const practiceHistory: {
  queue: StudyCard[]
  reviewed: number
  cardId: string
  again: boolean
  needsWorkBefore: boolean
}[] = []
/** Each card's "needs work" as this run leaves it. */
const needsWork = ref(new Map<string, boolean>())
const weakLeft = computed(() => [...needsWork.value.values()].filter(Boolean).length)
/** Practice answers go to the server one at a time, in order, without holding up the card. */
let practiceSaves: Promise<unknown> = Promise.resolve()
function savePractice(cardId: string, body: Parameters<typeof practiceAnswer>[4]) {
  practiceSaves = practiceSaves
    .then(() => authed((t) => practiceAnswer(t, props.id, props.deckId, cardId, body)))
    .catch(() => {
      error.value = "Couldn't save which cards need work. Your practice still counts here."
    })
}

function practiceState(): StudyState {
  return {
    counts: { new: 0, learning: 0, review: practiceQueue.value.length },
    card: practiceQueue.value[0] ?? null,
    nextDueAt: null,
    now: new Date().toISOString(),
  }
}

const practiceLink = computed(() => ({
  name: 'practice',
  params: { id: props.id, deckId: props.deckId },
}))
const weakPracticeLink = computed(() => ({ ...practiceLink.value, query: { weak: '1' } }))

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

/** The card shows its back once the answer is revealed, unless turned back to peek. */
const flipped = computed(() => revealed.value && !peeking.value)

function reveal() {
  revealed.value = true
  peeking.value = false
}

/** Tapping the card: in Flip mode it reveals the answer; once revealed, it turns over and back. */
function tapCard() {
  if (revealed.value) peeking.value = !peeking.value
  else if (cardMode.value === 'flip' || choosingRating.value) reveal()
}
const cardTappable = computed(
  () => revealed.value || cardMode.value === 'flip' || choosingRating.value,
)

/** Smaller text for longer cards, so they fit a phone screen without scrolling. */
function textSize(parts: TextPart[] | string, big = true): string {
  const n = typeof parts === 'string' ? parts.length : parts.reduce((a, p) => a + p.text.length, 0)
  if (n > 220) return 'text-lg leading-relaxed'
  if (n > 90) return big ? 'text-xl leading-relaxed sm:text-2xl' : 'text-lg leading-relaxed'
  return big ? 'text-3xl leading-snug sm:text-4xl' : 'text-2xl leading-snug sm:text-3xl'
}

const MARK: Record<NonNullable<TextPart['mark']>, string> = {
  blank:
    'rounded-lg bg-butter-100 px-1.5 font-semibold text-butter-800 dark:bg-butter-400/15 dark:text-butter-200',
  reveal:
    'rounded-lg bg-sky-100 px-1.5 font-semibold text-sky-800 dark:bg-sky-400/15 dark:text-sky-200',
}

/** Progress through what's left today (learning cards can come back, so it's approximate). */
const progress = computed(() => {
  const c = state.value?.counts
  if (!c) return 0
  const left = c.new + c.learning + c.review
  const total = reviewedCount.value + left
  return total ? reviewedCount.value / total : 1
})

async function focusForCard() {
  await nextTick()
  if (cardMode.value === 'type' && !answered.value) answerField.value?.focus()
}

function show(next: StudyState) {
  state.value = next
  revealed.value = false
  peeking.value = false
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
  undoStack.value = []
  reviewedCount.value = 0
  try {
    if (props.practice) {
      await practiceSaves // so a new run sees the last run's answers
      const [d, n] = await Promise.all([
        authed((t) => getDeck(t, props.id, props.deckId)),
        authed((t) => listNotes(t, props.id, props.deckId)),
      ])
      deck.value = d.deck
      needsWork.value = new Map(
        n.notes.flatMap((note) => note.cards.map((c) => [c.id, c.needsWork])),
      )
      practiceQueue.value = practiceDeck(n.notes, Math.random, props.weak)
      practiceTotal.value = practiceQueue.value.length
      practiceHistory.length = 0
      show(practiceState())
      return
    }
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
  reveal()
  // Close the phone keyboard so the answer has the screen.
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
  await nextTick()
  continueButton.value?.focus()
}

// ------------------------------------------------------------------ Type

/**
 * Check a typed answer. The quick local check accepts exact and near-exact answers; anything
 * else goes to Claude, which accepts answers that mean the same ("B" for "the letter B").
 * If Claude can't be reached, the local verdict stands.
 */
async function submitTyped() {
  if (!faces.value || answered.value || grading.value) return
  const elapsed = Date.now() - shownAt
  const local = checkAnswer(typed.value, faces.value.answerText)
  const t = normalize(typed.value)
  let verdict = local.verdict
  let feedback: string | null = null
  if (verdict !== 'correct' && t) {
    const cardId = card.value!.id
    grading.value = true
    try {
      const res = await authed((tok) =>
        gradeAnswer(tok, props.id, props.deckId, cardId, typed.value.trim()),
      )
      verdict = res.verdict
      feedback = res.feedback || null
    } catch {
      // Keep the local verdict.
    } finally {
      grading.value = false
    }
    if (card.value?.id !== cardId) return // moved on meanwhile
  }
  typedResult.value = {
    verdict,
    diff: t && verdict !== 'correct' ? diffAnswer(t, local.target) : [],
    feedback,
  }
  void afterAnswer(typedRating(verdict, elapsed))
}

/** "I don't know": show the answer, with no check by Claude. */
function dontKnow() {
  typed.value = ''
  void submitTyped()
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

const verdict = computed<{ tone: 'good' | 'close' | 'bad'; text: string } | null>(() => {
  if (cardMode.value === 'type' && typedResult.value) {
    const v = typedResult.value.verdict
    if (v === 'correct')
      return { tone: 'good', text: autoRating.value === 4 ? 'Correct, and quick!' : 'Correct!' }
    if (v === 'close')
      return {
        tone: 'close',
        text: typedResult.value.feedback ? 'Almost.' : 'Almost. Check the highlighted letters.',
      }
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
  good: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-400/15 dark:text-emerald-200',
  close: 'bg-amber-100 text-amber-800 dark:bg-amber-400/15 dark:text-amber-200',
  bad: 'bg-rose-100 text-rose-800 dark:bg-rose-400/15 dark:text-rose-200',
}

async function rate(r: Rating) {
  const c = card.value
  if (!c || !revealed.value || rating.value) return
  if (props.practice) {
    const again = r === 1
    const needsWorkBefore = needsWork.value.get(c.id) ?? false
    practiceHistory.push({
      queue: practiceQueue.value,
      reviewed: reviewedCount.value,
      cardId: c.id,
      again,
      needsWorkBefore,
    })
    needsWork.value = new Map(needsWork.value).set(c.id, again)
    savePractice(c.id, { again })
    practiceQueue.value = afterPracticeRating(practiceQueue.value, again)
    if (r !== 1) reviewedCount.value += 1
    undoStack.value = [...undoStack.value, c.id].slice(-MAX_UNDO)
    show(practiceState())
    return
  }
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
  if (props.practice) {
    const before = practiceHistory.pop()
    if (!before) return
    needsWork.value = new Map(needsWork.value).set(before.cardId, before.needsWorkBefore)
    savePractice(before.cardId, {
      again: before.again,
      undo: true,
      needsWorkBefore: before.needsWorkBefore,
    })
    practiceQueue.value = before.queue
    reviewedCount.value = before.reviewed
    undoStack.value = undoStack.value.slice(0, -1)
    show(practiceState())
    return
  }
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
    cls: 'border-rose-200 bg-rose-50 text-rose-800 active:bg-rose-100 hover:bg-rose-100 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200 dark:hover:bg-rose-950/70',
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

/** Practice has two ratings: Again (comes back in this run) and Got it. */
const ratingButtons = computed(() =>
  props.practice ? [BUTTONS[0]!, { ...BUTTONS[2]!, label: 'Got it' }] : BUTTONS,
)

/** Under a rating: when the card comes back. */
function whenLabel(r: Rating): string {
  if (props.practice) return r === 1 ? 'comes back soon' : 'done this round'
  return intervalLabel(state.value!.now, card.value!.intervals[String(r)]!)
}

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
    reveal()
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
watch(() => [props.id, props.deckId, props.practice, props.weak], load, { immediate: true })
</script>

<template>
  <div
    class="mx-auto flex h-dvh w-full max-w-xl flex-col overscroll-none px-4 pt-[max(0.5rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))]"
  >
    <!-- Top bar: close, cards left, undo -->
    <header class="flex h-12 shrink-0 items-center gap-2">
      <RouterLink
        :to="deckLink"
        class="-ml-2 flex size-10 items-center justify-center rounded-full text-stone-500 transition hover:bg-butter-100 hover:text-stone-900 dark:text-stone-400 dark:hover:bg-stone-800 dark:hover:text-stone-100"
        :aria-label="`Stop studying, back to ${deck?.name ?? 'the deck'}`"
      >
        <X class="size-6" aria-hidden="true" />
      </RouterLink>
      <div class="min-w-0 flex-1 text-center">
        <p class="truncate text-sm font-semibold text-stone-700 dark:text-stone-200">
          {{ deck?.name }}
        </p>
        <p
          v-if="practice && state"
          class="flex items-center justify-center gap-1.5 text-xs font-medium text-violet-600 tabular-nums dark:text-violet-300"
        >
          <Shuffle class="size-3.5" aria-hidden="true" />
          {{ weak ? 'Weak cards' : 'Practice' }} · {{ state.counts.review }} left · schedule
          unchanged
        </p>
        <p
          v-else-if="state && card"
          class="flex justify-center gap-2.5 text-xs font-medium tabular-nums"
          aria-label="Cards left"
        >
          <span class="text-sky-600 dark:text-sky-400" title="New">{{ state.counts.new }} new</span>
          <span class="text-rose-600 dark:text-rose-400" title="Learning">
            {{ state.counts.learning }} learning
          </span>
          <span class="text-emerald-600 dark:text-emerald-400" title="To review">
            {{ state.counts.review }} review
          </span>
        </p>
      </div>
      <button
        type="button"
        :disabled="!undoStack.length || undoing || rating !== null"
        class="-mr-2 flex size-10 items-center justify-center rounded-full text-stone-500 transition hover:bg-butter-100 hover:text-stone-900 disabled:invisible dark:text-stone-400 dark:hover:bg-stone-800 dark:hover:text-stone-100"
        title="Undo the last rating (Z)"
        aria-label="Undo the last rating"
        aria-keyshortcuts="Z"
        @click="undo"
      >
        <LoaderCircle v-if="undoing" class="size-5 animate-spin" aria-hidden="true" />
        <Undo2 v-else class="size-5" aria-hidden="true" />
      </button>
    </header>
    <div
      class="h-1 shrink-0 overflow-hidden rounded-full bg-butter-100 dark:bg-stone-800"
      role="progressbar"
      :aria-valuenow="Math.round(progress * 100)"
      aria-valuemin="0"
      aria-valuemax="100"
      aria-label="Progress today"
    >
      <div
        class="h-full rounded-full bg-butter-400 transition-[width] duration-500 dark:bg-butter-300"
        :style="{ width: `${progress * 100}%` }"
      />
    </div>

    <div v-if="loading" class="flex flex-1 items-center justify-center">
      <LoaderCircle class="size-7 animate-spin text-butter-600" aria-label="Loading" />
    </div>

    <div v-else-if="notFound" class="flex flex-1 flex-col items-center justify-center text-center">
      <h1 class="text-xl font-semibold">Deck not found</h1>
    </div>

    <template v-else-if="card && faces">
      <h1 class="sr-only">Studying {{ deck?.name }}</h1>

      <!-- How to answer -->
      <div class="mt-3 flex shrink-0 justify-center">
        <div
          class="inline-flex rounded-full border border-stone-200 bg-white p-0.5 text-xs dark:border-stone-700 dark:bg-stone-900"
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
            class="rounded-full px-3.5 py-1.5 font-semibold transition disabled:opacity-40"
            :class="
              mode === m.value
                ? 'bg-butter-200 text-butter-950 dark:bg-butter-300'
                : 'text-stone-500 hover:text-stone-900 dark:text-stone-400 dark:hover:text-stone-100'
            "
            @click="setMode(m.value)"
          >
            {{ m.label }}
          </button>
        </div>
      </div>
      <p
        v-if="mode !== cardMode"
        class="mt-1.5 shrink-0 text-center text-xs text-stone-500 dark:text-stone-400"
      >
        {{
          cardMode === 'flip'
            ? 'No answer to check on this card, so flip it.'
            : 'Choices need four different answers in the deck, so type this one.'
        }}
      </p>

      <!-- The card -->
      <div class="flex min-h-0 flex-1 flex-col justify-center py-4" aria-live="polite">
        <Transition
          mode="out-in"
          enter-active-class="transition duration-300 ease-out motion-reduce:transition-none"
          enter-from-class="translate-y-6 scale-95 opacity-0"
          leave-active-class="transition duration-200 ease-in motion-reduce:transition-none"
          leave-to-class="-translate-y-4 scale-95 opacity-0"
        >
          <div :key="card.id" class="h-full max-h-[34rem] min-h-64">
            <FlashCard
              :flipped="flipped"
              :tappable="cardTappable"
              :label="revealed ? 'Turn the card over' : 'Show the answer'"
              @flip="tapCard"
            >
              <template #front>
                <div
                  class="flex items-center justify-between px-5 pt-4 text-xs font-semibold tracking-wide text-butter-700 uppercase dark:text-butter-300"
                >
                  <span>Question</span>
                  <span v-if="card.status !== 'new'" class="font-medium text-stone-400 normal-case">
                    {{ card.status === 'review' ? 'Review' : 'Learning' }}
                  </span>
                  <span v-else class="font-medium text-sky-600 normal-case dark:text-sky-400"
                    >New</span
                  >
                </div>
                <div class="flex min-h-0 flex-1 overflow-y-auto px-6 py-4">
                  <p
                    class="m-auto text-center font-medium break-words whitespace-pre-wrap text-stone-900 dark:text-stone-50"
                    :class="textSize(faces.question)"
                  >
                    <template v-if="faces.question.length">
                      <span
                        v-for="(part, i) in faces.question"
                        :key="i"
                        :class="part.mark ? MARK[part.mark] : ''"
                        >{{ part.text }}</span
                      >
                    </template>
                    <span v-else class="text-stone-300 dark:text-stone-600">(empty)</span>
                  </p>
                </div>
                <p
                  v-if="cardTappable && !revealed"
                  class="flex items-center justify-center gap-1.5 pb-4 text-xs text-stone-400 dark:text-stone-500"
                >
                  <RotateCcw class="size-3.5" aria-hidden="true" /> Tap to flip
                </p>
                <p
                  v-else-if="revealed"
                  class="flex items-center justify-center gap-1.5 pb-4 text-xs text-stone-400 dark:text-stone-500"
                >
                  <RotateCcw class="size-3.5" aria-hidden="true" /> Tap to see the answer
                </p>
              </template>

              <template #back>
                <div class="flex items-center justify-between gap-3 px-5 pt-4">
                  <span
                    class="text-xs font-semibold tracking-wide text-sky-700 uppercase dark:text-sky-300"
                  >
                    Answer
                  </span>
                  <span
                    v-if="verdict && !choosingRating"
                    class="rounded-full px-2.5 py-0.5 text-xs font-semibold"
                    :class="TONE_CLASS[verdict.tone]"
                    role="status"
                  >
                    {{ verdict.text }}
                  </span>
                </div>
                <div class="flex min-h-0 flex-1 flex-col overflow-y-auto px-6 py-4 text-center">
                  <div class="m-auto w-full">
                    <!-- Cloze: the full text, the hidden words highlighted -->
                    <template v-if="faces.cloze">
                      <p
                        class="font-medium break-words whitespace-pre-wrap text-stone-900 dark:text-stone-50"
                        :class="textSize(faces.answer)"
                      >
                        <span
                          v-for="(part, i) in faces.answer"
                          :key="i"
                          :class="part.mark ? MARK[part.mark] : ''"
                          >{{ part.text }}</span
                        >
                      </p>
                      <p
                        v-if="faces.extra"
                        class="mt-5 border-t border-stone-100 pt-4 text-base break-words whitespace-pre-wrap text-stone-600 dark:border-stone-800 dark:text-stone-300"
                      >
                        {{ faces.extra }}
                      </p>
                    </template>
                    <!-- Front/back: the question small, the answer large -->
                    <template v-else>
                      <p
                        class="text-base break-words whitespace-pre-wrap text-stone-500 dark:text-stone-400"
                      >
                        <span v-for="(part, i) in faces.question" :key="i">{{ part.text }}</span>
                      </p>
                      <div class="mx-auto my-4 h-px w-16 bg-sky-200 dark:bg-sky-900" />
                      <p
                        class="font-semibold break-words whitespace-pre-wrap text-stone-900 dark:text-stone-50"
                        :class="textSize(faces.answer)"
                      >
                        <template v-if="faces.answer.length">
                          <span v-for="(part, i) in faces.answer" :key="i">{{ part.text }}</span>
                        </template>
                        <span v-else class="text-stone-300 dark:text-stone-600">(empty)</span>
                      </p>
                    </template>

                    <!-- Claude's note on a typed answer -->
                    <div
                      v-if="cardMode === 'type' && typedResult?.feedback"
                      class="mt-5 flex items-start gap-2 rounded-2xl bg-violet-50 px-4 py-3 text-left dark:bg-violet-400/10"
                    >
                      <Sparkles
                        class="mt-0.5 size-4 shrink-0 text-violet-500 dark:text-violet-300"
                        aria-hidden="true"
                      />
                      <p class="text-sm text-violet-900 dark:text-violet-100">
                        <span class="sr-only">Claude says: </span>{{ typedResult.feedback }}
                        <span
                          v-if="typedResult.verdict === 'correct'"
                          class="mt-1 block text-xs text-violet-600 dark:text-violet-300"
                          >You typed “{{ typed.trim() }}”</span
                        >
                      </p>
                    </div>
                    <!-- What was typed or picked, when it wasn't right -->
                    <div
                      v-if="cardMode === 'type' && typedResult?.diff.length"
                      class="mt-5 rounded-2xl bg-stone-50 px-4 py-3 dark:bg-stone-800/60"
                    >
                      <p class="text-xs font-medium text-stone-500 dark:text-stone-400">
                        You typed
                      </p>
                      <p
                        class="mt-1 text-lg break-words whitespace-pre-wrap"
                        aria-label="Differences from the answer"
                      >
                        <span
                          v-for="(part, i) in typedResult.diff"
                          :key="i"
                          :class="DIFF_CLASS[part.kind]"
                          >{{ part.text }}</span
                        >
                      </p>
                    </div>
                    <div
                      v-else-if="cardMode === 'choose' && picked !== null && !pickedCorrect"
                      class="mt-5 rounded-2xl bg-stone-50 px-4 py-3 dark:bg-stone-800/60"
                    >
                      <p class="text-xs font-medium text-stone-500 dark:text-stone-400">
                        You picked
                      </p>
                      <p
                        class="mt-1 text-base break-words whitespace-pre-line text-rose-700 line-through dark:text-rose-300"
                      >
                        {{ choices?.[picked] }}
                      </p>
                    </div>
                  </div>
                </div>
                <p
                  class="flex items-center justify-center gap-1.5 pb-4 text-xs text-stone-400 dark:text-stone-500"
                >
                  <RotateCcw class="size-3.5" aria-hidden="true" /> Tap to see the question
                </p>
              </template>
            </FlashCard>
          </div>
        </Transition>
      </div>

      <!-- Bottom bar: everything to tap -->
      <div class="shrink-0">
        <p
          v-if="error"
          class="mb-3 text-center text-sm text-rose-600 dark:text-rose-400"
          role="alert"
        >
          {{ error }}
        </p>

        <!-- Type the answer -->
        <form
          v-if="cardMode === 'type' && !choosingRating && !answered"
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
              :readonly="grading"
              placeholder="Type the answer"
              class="min-w-0 flex-1 rounded-2xl border border-stone-200 bg-white px-4 py-3.5 text-lg text-stone-900 outline-none transition placeholder:text-stone-400 focus:border-butter-500 focus:ring-4 focus:ring-butter-200 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-100 dark:placeholder:text-stone-500 dark:focus:border-butter-400 dark:focus:ring-butter-400/20"
            />
            <button
              type="submit"
              :disabled="grading"
              class="inline-flex min-w-24 items-center justify-center gap-2 rounded-2xl bg-butter-400 px-5 text-lg font-semibold text-butter-950 shadow-sm transition hover:bg-butter-300 active:scale-[.97] disabled:opacity-70 dark:bg-butter-300 dark:hover:bg-butter-200"
            >
              <LoaderCircle v-if="grading" class="size-5 animate-spin" aria-hidden="true" />
              {{ grading ? 'Checking' : 'Check' }}
            </button>
          </div>
          <p class="mt-1 text-center">
            <span
              v-if="grading"
              class="block px-3 py-2 text-sm text-violet-600 dark:text-violet-300"
              role="status"
            >
              Claude is checking whether your answer means the same…
            </span>
            <button
              v-else
              type="button"
              class="px-3 py-2 text-sm text-stone-500 underline-offset-4 hover:text-stone-800 hover:underline dark:text-stone-400 dark:hover:text-stone-100"
              @click="dontKnow"
            >
              I don’t know
            </button>
          </p>
        </form>

        <!-- Choose from four -->
        <ol
          v-if="cardMode === 'choose' && !choosingRating && !answered"
          class="grid grid-cols-2 gap-2"
          aria-label="Choose the answer"
        >
          <li v-for="(choice, i) in choices" :key="i">
            <button
              type="button"
              class="flex h-full min-h-16 w-full items-center gap-2.5 rounded-2xl border px-3 py-3 text-left text-[0.95rem] leading-snug transition active:scale-[.97]"
              :class="choiceClass(i)"
              :aria-keyshortcuts="String(i + 1)"
              @click="pick(i)"
            >
              <span
                class="hidden size-6 shrink-0 items-center justify-center rounded-lg bg-stone-100 text-xs font-semibold text-stone-500 sm:flex dark:bg-stone-800 dark:text-stone-400"
                aria-hidden="true"
              >
                {{ i + 1 }}
              </span>
              <span class="line-clamp-3 min-w-0 break-words whitespace-pre-line">{{ choice }}</span>
            </button>
          </li>
        </ol>

        <!-- After a typed or chosen answer: continue with Mochi's rating -->
        <div v-if="answered && !choosingRating">
          <button
            ref="continueButton"
            type="button"
            :disabled="rating !== null"
            class="flex w-full flex-col items-center justify-center rounded-2xl bg-butter-400 px-4 py-3 font-semibold text-butter-950 shadow-sm transition hover:bg-butter-300 focus-visible:ring-4 focus-visible:ring-butter-200 focus-visible:outline-none active:scale-[.99] disabled:opacity-60 dark:bg-butter-300 dark:hover:bg-butter-200 dark:focus-visible:ring-butter-400/30"
            @click="rate(autoRating!)"
          >
            <LoaderCircle v-if="rating !== null" class="size-6 animate-spin" aria-label="Saving" />
            <template v-else>
              <span class="text-lg">
                Next card
                <span class="hidden text-sm font-normal opacity-60 sm:inline">Enter</span>
              </span>
              <span class="text-xs font-medium opacity-70">
                <template v-if="practice">
                  {{ autoRating === 1 ? 'Again' : 'Got it' }} · {{ whenLabel(autoRating!) }}
                </template>
                <template v-else>
                  {{ RATING_NAMES[autoRating!] }} · see it again in {{ whenLabel(autoRating!) }}
                </template>
              </span>
            </template>
          </button>
          <p class="mt-1 text-center">
            <button
              type="button"
              class="px-3 py-2 text-sm text-stone-500 underline-offset-4 hover:text-stone-800 hover:underline dark:text-stone-400 dark:hover:text-stone-100"
              @click="choosingRating = true"
            >
              {{ verdict?.tone === 'good' ? 'Guessed it? Rate it yourself' : 'Rate it yourself' }}
            </button>
          </p>
        </div>

        <!-- Flip: show the answer, then rate yourself -->
        <template v-if="cardMode === 'flip' || choosingRating">
          <button
            v-if="!revealed"
            type="button"
            class="w-full rounded-2xl bg-butter-400 px-4 py-4 text-lg font-semibold text-butter-950 shadow-sm transition hover:bg-butter-300 active:scale-[.99] dark:bg-butter-300 dark:hover:bg-butter-200"
            @click="reveal"
          >
            Show answer
            <span class="ml-1 hidden text-sm font-normal opacity-60 sm:inline">Space</span>
          </button>
          <div v-else>
            <p class="mb-2 text-center text-xs text-stone-500 dark:text-stone-400">
              How well did you know it?
            </p>
            <div class="grid gap-2" :class="practice ? 'grid-cols-2' : 'grid-cols-4'">
              <button
                v-for="b in ratingButtons"
                :key="b.rating"
                type="button"
                :disabled="rating !== null"
                class="flex min-h-16 flex-col items-center justify-center rounded-2xl border px-1 py-2.5 font-semibold transition active:scale-[.96] disabled:opacity-60"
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
                    {{ whenLabel(b.rating) }}
                  </span>
                </template>
              </button>
            </div>
          </div>
        </template>
      </div>
    </template>

    <!-- Done -->
    <div
      v-else-if="state"
      class="flex flex-1 flex-col items-center justify-center px-2 text-center"
    >
      <span
        class="flex size-16 items-center justify-center rounded-3xl bg-butter-100 text-butter-700 dark:bg-butter-400/10 dark:text-butter-300"
      >
        <PartyPopper class="size-8" aria-hidden="true" />
      </span>
      <template v-if="practice">
        <h1 class="mt-5 text-2xl font-semibold">
          {{
            practiceTotal ? 'Practice done' : weak ? 'No cards need work' : 'No cards to practice'
          }}
        </h1>
        <p class="mt-2 max-w-sm text-stone-600 dark:text-stone-400">
          <template v-if="practiceTotal">
            You went through {{ weak ? '' : 'all ' }}{{ practiceTotal }} {{ weak ? 'weak ' : ''
            }}{{ practiceTotal === 1 ? 'card' : 'cards' }}.
            <template v-if="weakLeft">
              {{ weakLeft }} still {{ weakLeft === 1 ? 'needs' : 'need' }} work.
            </template>
            <template v-else-if="weak">They're all right now.</template>
            Your study schedule didn't change.
          </template>
          <template v-else-if="weak">
            Every card's last answer was right. Cards you answer “Again” show up here.
          </template>
          <template v-else>Add some cards to this deck first.</template>
        </p>
      </template>
      <template v-else>
        <h1 class="mt-5 text-2xl font-semibold">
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
      </template>
      <p v-if="error" class="mt-3 text-sm text-rose-600 dark:text-rose-400" role="alert">
        {{ error }}
      </p>
      <div class="mt-8 flex w-full max-w-xs flex-col gap-2">
        <!-- Run through every card again, without changing the schedule -->
        <button
          v-if="practice && practiceTotal && !(weak && weakLeft === 0)"
          type="button"
          class="inline-flex items-center justify-center gap-2 rounded-2xl bg-butter-400 px-4 py-3.5 text-lg font-semibold text-butter-950 shadow-sm hover:bg-butter-300 dark:bg-butter-300 dark:hover:bg-butter-200"
          @click="load"
        >
          <RotateCcw class="size-5" aria-hidden="true" />
          {{ weak ? 'Practice weak cards again' : 'Practice again' }}
        </button>
        <!-- After a full run: drill just the ones missed -->
        <RouterLink
          v-if="practice && !weak && weakLeft"
          :to="weakPracticeLink"
          class="inline-flex items-center justify-center gap-2 rounded-2xl border border-rose-200 px-4 py-3 font-semibold text-rose-700 hover:bg-rose-50 dark:border-rose-400/30 dark:text-rose-300 dark:hover:bg-rose-400/10"
        >
          <Target class="size-5" aria-hidden="true" /> Practice {{ weakLeft }} weak
          {{ weakLeft === 1 ? 'card' : 'cards' }}
        </RouterLink>
        <RouterLink
          v-else-if="!practice && (deck?.cardCount ?? 0) > 0"
          :to="practiceLink"
          class="inline-flex items-center justify-center gap-2 rounded-2xl bg-butter-400 px-4 py-3.5 text-lg font-semibold text-butter-950 shadow-sm hover:bg-butter-300 dark:bg-butter-300 dark:hover:bg-butter-200"
        >
          <Shuffle class="size-5" aria-hidden="true" /> Practice all cards
        </RouterLink>
        <RouterLink
          :to="deckLink"
          class="rounded-2xl px-4 py-3 font-semibold text-stone-600 hover:bg-butter-100 hover:text-stone-900 dark:text-stone-300 dark:hover:bg-stone-800 dark:hover:text-stone-100"
        >
          Back to deck
        </RouterLink>
      </div>
      <p
        v-if="!practice && (deck?.cardCount ?? 0) > 0"
        class="mt-3 max-w-xs text-xs text-stone-500 dark:text-stone-400"
      >
        Practice runs through every card, shuffled, without changing when they're due.
      </p>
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
