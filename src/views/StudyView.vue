<script setup lang="ts">
// Study a deck: every card, those that need work first, then the rest shuffled. Answer each
// card one of three ways (the choice is remembered):
//   Type   - type the answer; Mochi checks it (and asks Claude when it isn't sure)
//   Choose - pick from four answers (decks with enough different answers)
//   Flip   - reveal the answer and say whether you knew it
// "Again" brings a card back a few cards later and marks it as needing work; "Got it" clears
// that. There is no schedule: the round runs in the browser, and each answer is saved so the
// deck knows which cards need work. Before the round: start, or reset the deck's record and
// start fresh. ?weak=1 studies only the cards that need work; ?first=<cardId> starts with
// that card (Study now, after adding it). Either skips the start screen.
// Full screen and phone-first: the card fills the middle and turns over to show the
// answer; everything to tap is in the bottom bar, within reach of a thumb.
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import {
  GraduationCap,
  LoaderCircle,
  PartyPopper,
  Play,
  RotateCcw,
  Sparkles,
  Target,
  Undo2,
  X,
} from '@lucide/vue'
import FlashCard from '@/components/FlashCard.vue'
import {
  ApiError,
  answerCard,
  errorMessage,
  getDeck,
  gradeAnswer,
  listNotes,
  resetDeck,
  type Deck,
  type Note,
  type StudyCard,
} from '@/lib/api'
import { authed } from '@/lib/auth'
import { checkAnswer, diffAnswer, normalize, type DiffPart } from '@/lib/answer'
import { cardFaces, type TextPart } from '@/lib/cards'
import { needsWorkCount, requeue, startWith, studyDeck } from '@/lib/study'

const props = defineProps<{ id: string; deckId: string; weak?: boolean }>()
const route = useRoute()
const router = useRouter()

type Mode = 'type' | 'choose' | 'flip'
const MODE_KEY = 'mochi.studyMode'
const MODES: { value: Mode; label: string; hint: string }[] = [
  { value: 'type', label: 'Type', hint: 'Type the answer' },
  { value: 'choose', label: 'Choose', hint: 'Pick from four answers' },
  { value: 'flip', label: 'Flip', hint: 'Show the answer and say whether you knew it' },
]

function storedMode(): Mode {
  const v = localStorage.getItem(MODE_KEY)
  return v === 'choose' || v === 'flip' ? v : 'type'
}

/** start: before the round (start or reset); studying; done: the round is over. */
const phase = ref<'start' | 'studying' | 'done'>('start')
const deck = ref<Deck | null>(null)
const notes = ref<Note[]>([])
const loading = ref(true)
const notFound = ref(false)
const error = ref('')
const mode = ref<Mode>(storedMode())
const revealed = ref(false)
const peeking = ref(false) // answer shown, but the card is turned back to the question
const doneCount = ref(0) // cards answered Got it this round
const choosingAnswer = ref(false) // Type/Choose: the user overrides Mochi's verdict

// Reset (start screen)
const confirmingReset = ref(false)
const resetting = ref(false)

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
// Type and Choose: Mochi's verdict on the answer given (true: Again)
const autoAgain = ref<boolean | null>(null)
const continueButton = ref<HTMLButtonElement>()

// The round: the cards left, and what each answer changed (for undo).
const queue = ref<StudyCard[]>([])
const roundTotal = ref(0)
const history: {
  queue: StudyCard[]
  done: number
  cardId: string
  again: boolean
  needsWorkBefore: boolean
}[] = []
const MAX_UNDO = 50
/** Each card's "needs work" as this round leaves it. */
const needsWork = ref(new Map<string, boolean>())
const weakLeft = computed(() => [...needsWork.value.values()].filter(Boolean).length)
const cardTotal = computed(() => notes.value.reduce((sum, n) => sum + n.cards.length, 0))
/** Cards that need work going in (the start screen). */
const weakAtStart = computed(() => needsWorkCount(notes.value))
/** Anything for Reset to forget: a card that needs work or was ever missed. */
const hasRecord = computed(() =>
  notes.value.some((n) => n.cards.some((c) => c.needsWork || c.misses > 0)),
)

/** Answers go to the server one at a time, in order, without holding up the card. */
let saves: Promise<unknown> = Promise.resolve()
function saveAnswer(cardId: string, body: Parameters<typeof answerCard>[4]) {
  saves = saves
    .then(() => authed((t) => answerCard(t, props.id, props.deckId, cardId, body)))
    .catch(() => {
      error.value = "Couldn't save which cards need work. Your answers still count here."
    })
}

const deckLink = computed(() => ({ name: 'deck', params: { id: props.id, deckId: props.deckId } }))
const weakLink = computed(() => ({
  name: 'study',
  params: { id: props.id, deckId: props.deckId },
  query: { weak: '1' },
}))
const addCardLink = computed(() => ({
  name: 'note-new',
  params: { id: props.id, deckId: props.deckId },
}))
const card = computed(() => (phase.value === 'studying' ? (queue.value[0] ?? null) : null))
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
const answered = computed(() => autoAgain.value !== null)

/** The card shows its back once the answer is revealed, unless turned back to peek. */
const flipped = computed(() => revealed.value && !peeking.value)

function reveal() {
  revealed.value = true
  peeking.value = false
}

/** Tapping the card: in Flip mode it reveals the answer; once revealed, it turns over and back. */
function tapCard() {
  if (revealed.value) peeking.value = !peeking.value
  else if (cardMode.value === 'flip' || choosingAnswer.value) reveal()
}
const cardTappable = computed(
  () => revealed.value || cardMode.value === 'flip' || choosingAnswer.value,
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

/** Progress through the round (missed cards come back, so the total can grow). */
const progress = computed(() => {
  const total = doneCount.value + queue.value.length
  return total ? doneCount.value / total : 1
})

async function focusForCard() {
  await nextTick()
  if (cardMode.value === 'type' && !answered.value) answerField.value?.focus()
}

/** Show the card at the front of the queue, or end the round. */
function showNext() {
  revealed.value = false
  peeking.value = false
  choosingAnswer.value = false
  typed.value = ''
  typedResult.value = null
  picked.value = null
  autoAgain.value = null
  if (phase.value === 'studying' && !queue.value.length) phase.value = 'done'
  void focusForCard()
}

function setMode(m: Mode) {
  if (answered.value || revealed.value) return
  mode.value = m
  localStorage.setItem(MODE_KEY, m)
  void focusForCard()
}

/** Load the deck and its cards; show the start screen, or go straight in. */
async function load() {
  const first = typeof route.query.first === 'string' ? route.query.first : undefined
  loading.value = true
  notFound.value = false
  error.value = ''
  confirmingReset.value = false
  try {
    await saves // so a new round sees the last round's answers
    const [d, n] = await Promise.all([
      authed((t) => getDeck(t, props.id, props.deckId)),
      authed((t) => listNotes(t, props.id, props.deckId)),
    ])
    deck.value = d.deck
    notes.value = n.notes
    if (props.weak || first) {
      startRound(first)
      // Only the first load: drop ?first= so a reload starts the usual way.
      if (first) void router.replace({ query: props.weak ? { weak: '1' } : {} })
    } else {
      phase.value = 'start'
    }
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) notFound.value = true
    else error.value = errorMessage(err)
  } finally {
    loading.value = false
  }
}

function startRound(first?: string) {
  needsWork.value = new Map(
    notes.value.flatMap((note) => note.cards.map((c) => [c.id, c.needsWork])),
  )
  queue.value = startWith(studyDeck(notes.value, Math.random, props.weak), first)
  roundTotal.value = queue.value.length
  history.length = 0
  canUndo.value = false
  doneCount.value = 0
  phase.value = 'studying'
  showNext()
}

/** Another round, with the answers from this one. */
async function studyAgain() {
  await load()
  if (!props.weak && phase.value === 'start') startRound()
}

/** Forget which cards need work in this deck, then start fresh. */
async function resetAndStart() {
  resetting.value = true
  error.value = ''
  try {
    await saves
    await authed((t) => resetDeck(t, props.id, props.deckId))
    notes.value = notes.value.map((n) => ({
      ...n,
      cards: n.cards.map((c) => ({ ...c, needsWork: false, misses: 0 })),
    }))
    confirmingReset.value = false
    startRound()
  } catch (err) {
    error.value = errorMessage(err)
  } finally {
    resetting.value = false
  }
}

async function afterAnswer(again: boolean) {
  autoAgain.value = again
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
 * If Claude can't be reached, the local verdict stands. Close (a typo or two) counts as known.
 */
async function submitTyped() {
  if (!faces.value || answered.value || grading.value) return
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
  void afterAnswer(verdict === 'wrong')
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
  void afterAnswer(choices.value[index] !== faces.value.answerText)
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

// ------------------------------------------------------------------ result and answer

const verdict = computed<{ tone: 'good' | 'close' | 'bad'; text: string } | null>(() => {
  if (cardMode.value === 'type' && typedResult.value) {
    const v = typedResult.value.verdict
    if (v === 'correct') return { tone: 'good', text: 'Correct!' }
    if (v === 'close')
      return {
        tone: 'close',
        text: typedResult.value.feedback ? 'Almost.' : 'Almost. Check the highlighted letters.',
      }
    return { tone: 'bad', text: typed.value.trim() ? 'Not quite.' : 'Here’s the answer.' }
  }
  if (cardMode.value === 'choose' && picked.value !== null) {
    return pickedCorrect.value
      ? { tone: 'good', text: 'Correct!' }
      : { tone: 'bad', text: 'Not quite.' }
  }
  return null
})

const TONE_CLASS: Record<string, string> = {
  good: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-400/15 dark:text-emerald-200',
  close: 'bg-amber-100 text-amber-800 dark:bg-amber-400/15 dark:text-amber-200',
  bad: 'bg-rose-100 text-rose-800 dark:bg-rose-400/15 dark:text-rose-200',
}

/** Again: the card comes back a few cards later and needs work. Got it: done this round. */
function answer(again: boolean) {
  const c = card.value
  if (!c || !revealed.value) return
  const needsWorkBefore = needsWork.value.get(c.id) ?? false
  history.push({ queue: queue.value, done: doneCount.value, cardId: c.id, again, needsWorkBefore })
  if (history.length > MAX_UNDO) history.shift()
  needsWork.value = new Map(needsWork.value).set(c.id, again)
  saveAnswer(c.id, { again })
  queue.value = requeue(queue.value, again)
  if (!again) doneCount.value += 1
  canUndo.value = true
  showNext()
}

const canUndo = ref(false)
function undo() {
  const before = history.pop()
  if (!before) return
  needsWork.value = new Map(needsWork.value).set(before.cardId, before.needsWorkBefore)
  saveAnswer(before.cardId, {
    again: before.again,
    undo: true,
    needsWorkBefore: before.needsWorkBefore,
  })
  queue.value = before.queue
  doneCount.value = before.done
  canUndo.value = history.length > 0
  phase.value = 'studying'
  showNext()
}

const ANSWER_BUTTONS = [
  {
    again: true,
    label: 'Again',
    hint: 'comes back soon',
    key: '1',
    cls: 'border-rose-200 bg-rose-50 text-rose-800 active:bg-rose-100 hover:bg-rose-100 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200 dark:hover:bg-rose-950/70',
  },
  {
    again: false,
    label: 'Got it',
    hint: 'done this round',
    key: '2',
    cls: 'border-butter-300 bg-butter-300 text-butter-950 hover:bg-butter-200 dark:border-butter-300 dark:bg-butter-300 dark:hover:bg-butter-200',
  },
]

/** Again / Got it show in Flip mode, and in Type/Choose after "Mark it yourself". */
const showAnswerButtons = computed(
  () => revealed.value && (cardMode.value === 'flip' || choosingAnswer.value),
)

// Keys: Choose 1-4 picks; after answering, Space or Enter continues.
// Flip (and "Mark it yourself"): Space or Enter reveals, then counts Got it; 1 Again, 2 Got it.
function onKey(e: KeyboardEvent) {
  const target = e.target instanceof Element ? e.target : null
  if (target?.closest('input, textarea, select')) return
  // Z or Ctrl/Cmd+Z: undo the last answer.
  if (e.key.toLowerCase() === 'z' && !e.altKey && !e.shiftKey && canUndo.value) {
    e.preventDefault()
    undo()
    return
  }
  if (e.metaKey || e.ctrlKey || e.altKey || !card.value) return
  const space = e.key === ' ' || e.key === 'Enter'
  if (space && target?.closest('button, a')) return // the focused control handles it

  if (showAnswerButtons.value) {
    if (space || e.key === '2') {
      e.preventDefault()
      answer(false)
    } else if (e.key === '1') {
      e.preventDefault()
      answer(true)
    }
    return
  }
  if (answered.value && space) {
    e.preventDefault()
    answer(autoAgain.value!)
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

onMounted(() => window.addEventListener('keydown', onKey))
onBeforeUnmount(() => window.removeEventListener('keydown', onKey))
watch(() => [props.id, props.deckId, props.weak], load, { immediate: true })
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
          v-if="phase === 'studying' && card"
          class="text-xs font-medium text-stone-500 tabular-nums dark:text-stone-400"
        >
          {{ weak ? 'Weak cards' : 'Studying' }} · {{ queue.length }} left
        </p>
      </div>
      <button
        type="button"
        :disabled="!canUndo"
        class="-mr-2 flex size-10 items-center justify-center rounded-full text-stone-500 transition hover:bg-butter-100 hover:text-stone-900 disabled:invisible dark:text-stone-400 dark:hover:bg-stone-800 dark:hover:text-stone-100"
        title="Undo the last answer (Z)"
        aria-label="Undo the last answer"
        aria-keyshortcuts="Z"
        @click="undo"
      >
        <Undo2 class="size-5" aria-hidden="true" />
      </button>
    </header>
    <div
      v-if="phase !== 'start'"
      class="h-1 shrink-0 overflow-hidden rounded-full bg-butter-100 dark:bg-stone-800"
      role="progressbar"
      :aria-valuenow="Math.round(progress * 100)"
      aria-valuemin="0"
      aria-valuemax="100"
      aria-label="Progress through this round"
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

    <!-- Before the round: start, or reset this deck's record first -->
    <div
      v-else-if="phase === 'start' && deck"
      class="flex flex-1 flex-col items-center justify-center px-2 text-center"
    >
      <span
        class="flex size-16 items-center justify-center rounded-3xl bg-butter-100 text-butter-700 dark:bg-butter-400/10 dark:text-butter-300"
      >
        <GraduationCap class="size-8" aria-hidden="true" />
      </span>
      <h1 class="mt-5 text-2xl font-semibold">
        {{ cardTotal ? `Study ${deck.name}` : 'No cards to study yet' }}
      </h1>
      <p class="mt-2 max-w-sm text-stone-600 dark:text-stone-400">
        <template v-if="cardTotal">
          {{ cardTotal }} {{ cardTotal === 1 ? 'card' : 'cards'
          }}<template v-if="weakAtStart">
            · {{ weakAtStart }} {{ weakAtStart === 1 ? 'needs' : 'need' }} work, so
            {{ weakAtStart === 1 ? 'it comes' : 'they come' }} first</template
          >.
        </template>
        <template v-else>Add some cards to this deck first.</template>
      </p>
      <p v-if="error" class="mt-3 text-sm text-rose-600 dark:text-rose-400" role="alert">
        {{ error }}
      </p>

      <div v-if="!cardTotal" class="mt-8 flex w-full max-w-xs flex-col gap-2">
        <RouterLink
          :to="addCardLink"
          class="rounded-2xl bg-butter-400 px-4 py-3.5 text-lg font-semibold text-butter-950 shadow-sm hover:bg-butter-300 dark:bg-butter-300 dark:hover:bg-butter-200"
        >
          Add a card
        </RouterLink>
      </div>

      <!-- Reset: confirm first, since it can't be undone -->
      <div
        v-else-if="confirmingReset"
        class="mt-8 w-full max-w-xs rounded-3xl border border-rose-200 bg-rose-50 p-5 text-left dark:border-rose-400/30 dark:bg-rose-400/10"
        role="alertdialog"
        aria-labelledby="reset-title"
        aria-describedby="reset-text"
      >
        <h2 id="reset-title" class="font-semibold text-rose-900 dark:text-rose-100">
          Start this deck fresh?
        </h2>
        <p id="reset-text" class="mt-1 text-sm text-rose-800 dark:text-rose-200">
          Mochi forgets which cards need work and how often you missed each one, for this deck only.
          Your cards stay. This can't be undone.
        </p>
        <div class="mt-4 flex flex-col gap-2">
          <button
            type="button"
            :disabled="resetting"
            class="inline-flex items-center justify-center gap-2 rounded-2xl bg-rose-600 px-4 py-3 font-semibold text-white shadow-sm hover:bg-rose-500 disabled:opacity-70 dark:bg-rose-500 dark:hover:bg-rose-400"
            @click="resetAndStart"
          >
            <LoaderCircle v-if="resetting" class="size-5 animate-spin" aria-hidden="true" />
            <RotateCcw v-else class="size-5" aria-hidden="true" />
            {{ resetting ? 'Resetting' : 'Reset and start' }}
          </button>
          <button
            type="button"
            :disabled="resetting"
            class="rounded-2xl px-4 py-2.5 font-semibold text-rose-800 hover:bg-rose-100 dark:text-rose-200 dark:hover:bg-rose-400/10"
            @click="confirmingReset = false"
          >
            Cancel
          </button>
        </div>
      </div>

      <div v-else class="mt-8 flex w-full max-w-xs flex-col gap-2">
        <button
          type="button"
          class="inline-flex items-center justify-center gap-2 rounded-2xl bg-butter-400 px-4 py-3.5 text-lg font-semibold text-butter-950 shadow-sm hover:bg-butter-300 dark:bg-butter-300 dark:hover:bg-butter-200"
          @click="startRound()"
        >
          <Play class="size-5" aria-hidden="true" /> Start studying
        </button>
        <button
          v-if="hasRecord"
          type="button"
          class="inline-flex items-center justify-center gap-2 rounded-2xl border border-stone-200 px-4 py-3 font-semibold text-stone-700 hover:bg-butter-100 dark:border-stone-700 dark:text-stone-200 dark:hover:bg-stone-800"
          @click="confirmingReset = true"
        >
          <RotateCcw class="size-5" aria-hidden="true" /> Reset and start fresh
        </button>
        <p v-if="hasRecord" class="mt-1 text-xs text-stone-500 dark:text-stone-400">
          Reset forgets which cards need work, so every card starts even.
        </p>
      </div>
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
                  <span
                    v-if="needsWork.get(card.id)"
                    class="font-medium text-rose-600 normal-case dark:text-rose-400"
                    >Needs work</span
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
                    v-if="verdict && !choosingAnswer"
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
          v-if="cardMode === 'type' && !choosingAnswer && !answered"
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
          v-if="cardMode === 'choose' && !choosingAnswer && !answered"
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

        <!-- After a typed or chosen answer: continue, with Mochi's verdict -->
        <div v-if="answered && !choosingAnswer">
          <button
            ref="continueButton"
            type="button"
            class="flex w-full flex-col items-center justify-center rounded-2xl bg-butter-400 px-4 py-3 font-semibold text-butter-950 shadow-sm transition hover:bg-butter-300 focus-visible:ring-4 focus-visible:ring-butter-200 focus-visible:outline-none active:scale-[.99] dark:bg-butter-300 dark:hover:bg-butter-200 dark:focus-visible:ring-butter-400/30"
            @click="answer(autoAgain!)"
          >
            <span class="text-lg">
              Next card
              <span class="hidden text-sm font-normal opacity-60 sm:inline">Enter</span>
            </span>
            <span class="text-xs font-medium opacity-70">
              {{ autoAgain ? 'Again · comes back soon' : 'Got it' }}
            </span>
          </button>
          <p class="mt-1 text-center">
            <button
              type="button"
              class="px-3 py-2 text-sm text-stone-500 underline-offset-4 hover:text-stone-800 hover:underline dark:text-stone-400 dark:hover:text-stone-100"
              @click="choosingAnswer = true"
            >
              {{
                autoAgain ? 'Knew it after all? Mark it yourself' : 'Guessed it? Mark it yourself'
              }}
            </button>
          </p>
        </div>

        <!-- Flip: show the answer, then rate yourself -->
        <template v-if="cardMode === 'flip' || choosingAnswer">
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
              Did you know it?
            </p>
            <div class="grid grid-cols-2 gap-2">
              <button
                v-for="b in ANSWER_BUTTONS"
                :key="b.label"
                type="button"
                class="flex min-h-16 flex-col items-center justify-center rounded-2xl border px-1 py-2.5 text-lg font-semibold transition active:scale-[.96]"
                :class="b.cls"
                :aria-keyshortcuts="b.key"
                @click="answer(b.again)"
              >
                {{ b.label }}
                <span class="mt-0.5 text-xs font-normal opacity-70">{{ b.hint }}</span>
              </button>
            </div>
          </div>
        </template>
      </div>
    </template>

    <!-- Done -->
    <div
      v-else-if="phase === 'done'"
      class="flex flex-1 flex-col items-center justify-center px-2 text-center"
    >
      <span
        class="flex size-16 items-center justify-center rounded-3xl bg-butter-100 text-butter-700 dark:bg-butter-400/10 dark:text-butter-300"
      >
        <PartyPopper class="size-8" aria-hidden="true" />
      </span>
      <h1 class="mt-5 text-2xl font-semibold">
        {{ roundTotal ? 'Round done' : weak ? 'No cards need work' : 'No cards to study' }}
      </h1>
      <p class="mt-2 max-w-sm text-stone-600 dark:text-stone-400">
        <template v-if="roundTotal">
          You went through {{ weak ? '' : 'all ' }}{{ roundTotal }} {{ weak ? 'weak ' : ''
          }}{{ roundTotal === 1 ? 'card' : 'cards' }}.
          <template v-if="weakLeft">
            {{ weakLeft }} still {{ weakLeft === 1 ? 'needs' : 'need' }} work.
          </template>
          <template v-else-if="weak">They're all right now.</template>
        </template>
        <template v-else-if="weak">
          Every card's last answer was right. Cards you answer “Again” show up here.
        </template>
        <template v-else>Add some cards to this deck first.</template>
      </p>
      <p v-if="error" class="mt-3 text-sm text-rose-600 dark:text-rose-400" role="alert">
        {{ error }}
      </p>
      <div class="mt-8 flex w-full max-w-xs flex-col gap-2">
        <!-- Drill just the ones missed -->
        <RouterLink
          v-if="!weak && weakLeft"
          :to="weakLink"
          class="inline-flex items-center justify-center gap-2 rounded-2xl bg-butter-400 px-4 py-3.5 text-lg font-semibold text-butter-950 shadow-sm hover:bg-butter-300 dark:bg-butter-300 dark:hover:bg-butter-200"
        >
          <Target class="size-5" aria-hidden="true" /> Study {{ weakLeft }} weak
          {{ weakLeft === 1 ? 'card' : 'cards' }}
        </RouterLink>
        <button
          v-if="roundTotal && !(weak && weakLeft === 0)"
          type="button"
          class="inline-flex items-center justify-center gap-2 rounded-2xl px-4 py-3 font-semibold"
          :class="
            !weak && weakLeft
              ? 'border border-stone-200 text-stone-700 hover:bg-butter-100 dark:border-stone-700 dark:text-stone-200 dark:hover:bg-stone-800'
              : 'bg-butter-400 text-lg text-butter-950 shadow-sm hover:bg-butter-300 dark:bg-butter-300 dark:hover:bg-butter-200'
          "
          @click="studyAgain"
        >
          <RotateCcw class="size-5" aria-hidden="true" />
          {{ weak ? 'Study weak cards again' : 'Study all cards again' }}
        </button>
        <RouterLink
          :to="deckLink"
          class="rounded-2xl px-4 py-3 font-semibold text-stone-600 hover:bg-butter-100 hover:text-stone-900 dark:text-stone-300 dark:hover:bg-stone-800 dark:hover:text-stone-100"
        >
          Back to deck
        </RouterLink>
      </div>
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
