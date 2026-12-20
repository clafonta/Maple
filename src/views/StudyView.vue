<script setup lang="ts">
// Study a deck: every card, those that need work first, then the rest shuffled. Answer each
// card one of three ways (the choice is remembered):
//   Type   - type the answer; Maple checks it (and asks Claude when it isn't sure)
//   Choose - pick from four answers (decks with enough different answers)
//   Flip   - reveal the answer and say whether you knew it
// "Again" brings a card back a few cards later and marks it as needing work; "Got it" clears
// that. Cards answered right several times in a row sit some rounds out (skipKnown in
// lib/study), so the round spends its time on the cards that are missed; "Study every card"
// on the done screen brings them back for one round. There is no schedule: the round runs in the browser, and each answer is saved so the
// deck knows which cards need work (Reset, in the deck's ⋮ menu, forgets it). ?weak=1
// studies only the cards that need work; ?first=<cardId> starts with that card (Study now,
// after adding it).
// Quick pass, on a keyboard: ← → go to the previous / next card without answering (the round
// loops), ↓ or Space shows the answer with no penalty. On a touch screen, swipe the card left
// for the next card and right for the previous one. The speaker on the answer reads it aloud (S).
// The reverse button (R) asks every card with its other side, English → Spanish becoming
// Spanish → English; it's remembered per deck, and answers count for the same cards.
// Full screen and phone-first: the card fills the middle and turns over to show the
// answer; everything to tap is in the bottom bar, within reach of a thumb.
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import {
  LoaderCircle,
  ArrowLeftRight,
  PartyPopper,
  RotateCcw,
  Sparkles,
  Target,
  Undo2,
  Volume2,
  X,
} from '@lucide/vue'
import FlashCard from '@/components/FlashCard.vue'
import RubyText from '@/components/RubyText.vue'
import {
  ApiError,
  answerCard,
  errorMessage,
  getDeck,
  getWorkspace,
  gradeAnswer,
  listNotes,
  type Deck,
  type Note,
  type Repetition,
  type StudyCard,
} from '@/lib/api'
import { authed, useAuth } from '@/lib/auth'
import { checkAnswer, diffAnswer, normalize, type DiffPart } from '@/lib/answer'
import { askedTemplate, cardFaces, type TextPart } from '@/lib/cards'
import { hasCJK } from '@/lib/furigana'
import { canSpeak, deckLang, speak, spokenText, stopSpeaking } from '@/lib/speech'
import { DEFAULT_REPETITION, requeue, skipKnown, studyDeck } from '@/lib/study'

const props = defineProps<{ id: string; deckId: string; weak?: boolean }>()
const route = useRoute()
const router = useRouter()

type Mode = 'type' | 'choose' | 'flip'
const MODE_KEY = 'maple.studyMode'
const MODES: { value: Mode; label: string; hint: string }[] = [
  { value: 'type', label: 'Type', hint: 'Type the answer' },
  { value: 'choose', label: 'Choose', hint: 'Pick from four answers' },
  { value: 'flip', label: 'Flip', hint: 'Show the answer and say whether you knew it' },
]

function storedMode(): Mode {
  const v = localStorage.getItem(MODE_KEY)
  return v === 'choose' || v === 'flip' ? v : 'type'
}

/** studying, until the round is over. */
const phase = ref<'studying' | 'done'>('studying')
const deck = ref<Deck | null>(null)
const notes = ref<Note[]>([])
const loading = ref(true)
const notFound = ref(false)
const error = ref('')
const mode = ref<Mode>(storedMode())
const revealed = ref(false)
const peeking = ref(false) // answer shown, but the card is turned back to the question
const doneCount = ref(0) // cards answered Got it this round
const choosingAnswer = ref(false) // Type/Choose: the user overrides Maple's verdict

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
// Type and Choose: Maple's verdict on the answer given (true: Again)
const autoAgain = ref<boolean | null>(null)
const continueButton = ref<HTMLButtonElement>()
/**
 * How the next card comes in: up (forward), down (back: ← or Undo), or sideways after a swipe.
 */
type Slide = 'up' | 'down' | 'left' | 'right'
const slide = ref<Slide>('up')
const SLIDES: Record<Slide, { enter: string; leave: string }> = {
  up: { enter: 'translate-y-6 scale-95 opacity-0', leave: '-translate-y-4 scale-95 opacity-0' },
  down: { enter: '-translate-y-6 scale-95 opacity-0', leave: 'translate-y-4 scale-95 opacity-0' },
  left: { enter: 'translate-x-16 opacity-0', leave: 'opacity-0' },
  right: { enter: '-translate-x-16 opacity-0', leave: 'opacity-0' },
}

// The round: the cards left, and what each answer changed (for undo).
const queue = ref<StudyCard[]>([])
const roundTotal = ref(0)
/** Well-known cards left out of this round. */
const skippedCount = ref(0)
/** The next round shows every card, skipping none (asked for on the done screen). */
const everyCard = ref(false)
const history: {
  queue: StudyCard[]
  done: number
  cardId: string
  again: boolean
  needsWorkBefore: boolean
  streakBefore: number
}[] = []
const MAX_UNDO = 50
/** Each card's "needs work" as this round leaves it. */
const needsWork = ref(new Map<string, boolean>())
const weakLeft = computed(() => [...needsWork.value.values()].filter(Boolean).length)
/** Each card's right answers in a row, as this round leaves it (for undo). */
const streaks = new Map<string, number>()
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
// Reversed: every front/back card asks with its other side (askedTemplate), per deck.
const reverseKey = computed(() => `maple.reverse.${props.deckId}`)
const reversed = ref(localStorage.getItem(reverseKey.value) === '1')
const faces = computed(() =>
  card.value
    ? cardFaces(
        card.value.fields,
        askedTemplate(card.value.style, card.value.template, reversed.value),
        card.value.style,
        card.value.images,
      )
    : null,
)
const choices = computed(
  () => (reversed.value ? card.value?.reversedChoices : card.value?.choices) ?? null,
)

/** The mode this card is studied in: Flip when there's no answer to check, Type when Choose has no options. */
const cardMode = computed<Mode>(() => {
  if (!faces.value?.answerText.trim()) return 'flip'
  if (mode.value === 'choose' && !choices.value) return 'type'
  return mode.value
})
const answered = computed(() => autoAgain.value !== null)
/** Reversing does something only for decks with front/back cards. */
const canReverse = computed(() => notes.value.some((n) => n.style !== 'cloze'))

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

/** Text width in Latin letters: Chinese, Japanese and Korean characters are about two wide. */
function textWidth(text: string): number {
  let n = 0
  for (const ch of text) n += hasCJK(ch) ? 2 : 1
  return n
}

/** Only an emoji or two, like a flag (🇫🇷): shown large, as the picture it is. */
const EMOJI_ONLY = /^(?:[\p{Extended_Pictographic}\p{Regional_Indicator}\s]|\u200d|\ufe0f){1,12}$/u

/** Smaller text for longer cards, so they fit a phone screen without scrolling. */
function textSize(parts: TextPart[] | string, big = true): string {
  const text = typeof parts === 'string' ? parts : parts.map((p) => p.text).join('')
  if (EMOJI_ONLY.test(text.trim())) return big ? 'text-8xl leading-none' : 'text-6xl leading-none'
  const n =
    typeof parts === 'string' ? textWidth(parts) : parts.reduce((a, p) => a + textWidth(p.text), 0)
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
  stopSpeaking()
  if (phase.value === 'studying' && !queue.value.length) phase.value = 'done'
  void focusForCard()
}

function setMode(m: Mode) {
  if (answered.value || revealed.value) return
  mode.value = m
  localStorage.setItem(MODE_KEY, m)
  void focusForCard()
}

/**
 * The language of this deck's questions and answers, guessed from all of them (lib/speech):
 * the voice that reads answers, and each side's lang, so Chinese and Japanese characters are
 * drawn the way each language writes them.
 */
const questionLang = ref<string | undefined>()
const voiceLang = ref<string | undefined>()
function guessLangs() {
  const sides = studyDeck(notes.value, () => 0).map((c) =>
    cardFaces(c.fields, askedTemplate(c.style, c.template, reversed.value), c.style, c.images),
  )
  questionLang.value = deckLang(sides.map((f) => f.question.map((p) => p.text).join('')))
  voiceLang.value = deckLang(sides.map((f) => f.answerText))
}

/** Flip which side every card asks with; the card on screen starts over. */
function toggleReversed() {
  reversed.value = !reversed.value
  if (reversed.value) localStorage.setItem(reverseKey.value, '1')
  else localStorage.removeItem(reverseKey.value)
  guessLangs()
  showNext()
}

/** Japanese readings are read out in kana, and romanization left out (lib/speech). */
function sayAnswer() {
  if (faces.value) speak(spokenText(faces.value.answerText), voiceLang.value)
}

/** How cards come back in this workspace (its Repetition page). */
const repetition = ref<Repetition>(DEFAULT_REPETITION)

/** Load the deck and its cards, and start a round. */
async function load() {
  const first = typeof route.query.first === 'string' ? route.query.first : undefined
  loading.value = true
  notFound.value = false
  error.value = ''
  try {
    await saves // so a new round sees the last round's answers
    const [d, n, w] = await Promise.all([
      authed((t) => getDeck(t, props.id, props.deckId)),
      authed((t) => listNotes(t, props.id, props.deckId)),
      // The workspace's Repetition settings; the defaults if it can't be read.
      authed((t) => getWorkspace(t, props.id)).catch(() => null),
    ])
    repetition.value = w?.workspace.repetition ?? DEFAULT_REPETITION
    deck.value = d.deck
    notes.value = n.notes
    startRound(first)
    // Only the first load: drop ?first= so a reload starts the usual way.
    if (first) void router.replace({ query: props.weak ? { weak: '1' } : {} })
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
  streaks.clear()
  for (const note of notes.value) for (const c of note.cards) streaks.set(c.id, c.streak)
  const all = studyDeck(notes.value, Math.random, props.weak)
  guessLangs()
  // Study now: the card just added leads, and is never skipped.
  const lead = first ? all.find((c) => c.id === first) : undefined
  const rest = all.filter((c) => c !== lead)
  const pick =
    props.weak || everyCard.value
      ? { round: rest, skipped: [] }
      : skipKnown(rest, Math.random, repetition.value)
  everyCard.value = false
  queue.value = lead ? [lead, ...pick.round] : pick.round
  skippedCount.value = pick.skipped.length
  roundTotal.value = queue.value.length
  history.length = 0
  canUndo.value = false
  doneCount.value = 0
  phase.value = 'studying'
  showNext()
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
 * If Claude can't be reached, or there's no account, the local verdict stands. Close (a typo or two) counts as known.
 */
async function submitTyped() {
  if (!faces.value || answered.value || grading.value) return
  const local = checkAnswer(typed.value, faces.value.answerText)
  const t = normalize(typed.value)
  let verdict = local.verdict
  let feedback: string | null = null
  // Claude checks answers for accounts; on this device only, the quick check decides.
  if (verdict !== 'correct' && t && useAuth().state.status !== 'device') {
    const cardId = card.value!.id
    grading.value = true
    try {
      const res = await authed((tok) =>
        gradeAnswer(tok, props.id, props.deckId, cardId, typed.value.trim(), reversed.value),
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

/** Enter that picks a word on a Japanese or Chinese keyboard doesn't check the answer yet. */
function keepComposing(e: KeyboardEvent) {
  if (e.isComposing || e.keyCode === 229) e.preventDefault()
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
  slide.value = 'up'
  const needsWorkBefore = needsWork.value.get(c.id) ?? false
  const streakBefore = streaks.get(c.id) ?? 0
  history.push({
    queue: queue.value,
    done: doneCount.value,
    cardId: c.id,
    again,
    needsWorkBefore,
    streakBefore,
  })
  if (history.length > MAX_UNDO) history.shift()
  needsWork.value = new Map(needsWork.value).set(c.id, again)
  streaks.set(c.id, again ? 0 : streakBefore + 1)
  saveAnswer(c.id, { again })
  queue.value = requeue(queue.value, again, repetition.value.againGap)
  if (!again) doneCount.value += 1
  canUndo.value = true
  showNext()
}

/** One round with every card, the well-known ones included. */
function studyEveryCard() {
  everyCard.value = true
  void load()
}

const canUndo = ref(false)
function undo() {
  const before = history.pop()
  if (!before) return
  slide.value = 'down'
  needsWork.value = new Map(needsWork.value).set(before.cardId, before.needsWorkBefore)
  streaks.set(before.cardId, before.streakBefore)
  saveAnswer(before.cardId, {
    again: before.again,
    undo: true,
    needsWorkBefore: before.needsWorkBefore,
    streakBefore: before.streakBefore,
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

// ------------------------------------------------------------------ quick pass

/**
 * ← →: the previous or next card, answering nothing. The round is a queue, so skipping sends
 * the card to the back and going back brings the last one to the front: it loops.
 */
function skip(step: 1 | -1, swiped = false) {
  slide.value = swiped ? (step === 1 ? 'left' : 'right') : step === 1 ? 'up' : 'down'
  const q = queue.value
  if (q.length < 2) return showNext()
  queue.value = step === 1 ? [...q.slice(1), q[0]!] : [q[q.length - 1]!, ...q.slice(0, -1)]
  showNext()
}

/** ↓ or Space: show the answer with no penalty; Again / Got it are there if wanted. */
function showAnswer() {
  if (revealed.value) return reveal() // turned back to the question: show the answer again
  if (cardMode.value !== 'flip') choosingAnswer.value = true
  reveal()
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
}

// ------------------------------------------------------------------ swipe

// Touch and pen only: the card follows the finger sideways; let go past SWIPE_MIN (or flick)
// and it flies off for the next card (left) or the previous one (right), else it springs
// back. Up and down still scroll a long card, and a tap still turns it over.
const SWIPE_MIN = 80
const dragX = ref(0)
const dragging = ref(false)
const settling = ref(false) // springing back, or flying off
let touch: { x: number; y: number; id: number; t: number } | null = null
let swiped = false // a swipe just ended: the click that follows isn't a tap

function onPointerDown(e: PointerEvent) {
  swiped = false
  if (e.pointerType === 'mouse' || !e.isPrimary || settling.value) return
  touch = { x: e.clientX, y: e.clientY, id: e.pointerId, t: e.timeStamp }
}

function onPointerMove(e: PointerEvent) {
  if (!touch || e.pointerId !== touch.id) return
  const dx = e.clientX - touch.x
  const dy = e.clientY - touch.y
  if (!dragging.value) {
    if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) touch = null // scrolling
    if (!touch || Math.abs(dx) < 10) return
    dragging.value = true
    ;(e.currentTarget as Element).setPointerCapture(e.pointerId)
  }
  dragX.value = dx
}

function onPointerUp(e: PointerEvent) {
  if (!touch || e.pointerId !== touch.id) return
  const dx = dragX.value
  const flick = Math.abs(dx) > 30 && Math.abs(dx) / (e.timeStamp - touch.t) > 0.5
  touch = null
  if (!dragging.value) return
  dragging.value = false
  swiped = true
  settling.value = true
  const go = (Math.abs(dx) >= SWIPE_MIN || flick) && queue.value.length > 1
  dragX.value = go ? Math.sign(dx) * window.innerWidth : 0
  setTimeout(() => {
    if (go) skip(dx < 0 ? 1 : -1, true)
    settling.value = false
    dragX.value = 0
  }, 200)
}

function onPointerCancel() {
  touch = null
  if (!dragging.value) return
  dragging.value = false
  settling.value = true
  dragX.value = 0
  setTimeout(() => (settling.value = false), 200)
}

/** After a swipe, the click isn't a tap on the card. */
function onSwipeClick(e: MouseEvent) {
  if (!swiped) return
  swiped = false
  e.stopPropagation()
  e.preventDefault()
}

const dragStyle = computed(() => {
  if (!dragging.value && !settling.value) return undefined
  const fling = Math.abs(dragX.value) > window.innerWidth / 2
  return {
    transform: `translateX(${dragX.value}px) rotate(${dragX.value / 30}deg)`,
    transition: dragging.value ? 'none' : 'transform 200ms ease-out, opacity 200ms ease-out',
    opacity: fling ? '0' : '1',
  }
})

// ------------------------------------------------------------------ keys

// Keys: ← → previous / next card, answering nothing; ↓ shows the answer, no penalty.
// Space shows the answer too; once it's shown (Flip, "Mark it yourself") Space or Enter counts
// Got it, 1 Again, 2 Got it. Choose 1-4 picks; after answering, Space or Enter continues.
function onKey(e: KeyboardEvent) {
  // Typing Japanese or Chinese: Space, the arrows and Enter pick characters, not cards.
  if (e.isComposing || e.keyCode === 229) return
  const target = e.target instanceof Element ? e.target : null
  const browseKey = ['ArrowLeft', 'ArrowRight', 'ArrowDown', ' '].includes(e.key)
  // In the answer box the keys type, unless it's empty: then the quick-pass keys still work.
  const emptyAnswerBox = target === answerField.value && !typed.value && !grading.value
  if (target?.closest('input, textarea, select') && !(emptyAnswerBox && browseKey)) return
  // Z or Ctrl/Cmd+Z: undo the last answer.
  if (e.key.toLowerCase() === 'z' && !e.altKey && !e.shiftKey && canUndo.value) {
    e.preventDefault()
    undo()
    return
  }
  if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || !card.value) return
  // S: read the answer aloud, once it's shown.
  if (e.key.toLowerCase() === 'r' && canReverse.value) {
    e.preventDefault()
    toggleReversed()
    return
  }
  if (e.key.toLowerCase() === 's' && flipped.value && faces.value?.answerText.trim()) {
    e.preventDefault()
    sayAnswer()
    return
  }
  if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
    e.preventDefault()
    skip(e.key === 'ArrowRight' ? 1 : -1)
    return
  }
  if (e.key === 'ArrowDown') {
    e.preventDefault()
    if (!answered.value || choosingAnswer.value) showAnswer()
    return
  }
  const space = e.key === ' ' || e.key === 'Enter'
  if (space && target?.closest('button, a')) return // the focused control handles it
  // Space before any answer: show it, no penalty (Type and Choose too).
  if (e.key === ' ' && !revealed.value && !answered.value) {
    e.preventDefault()
    showAnswer()
    return
  }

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
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKey)
  stopSpeaking()
})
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
          {{ weak ? 'Weak cards' : 'Studying' }} · {{ queue.length }} left<span
            v-if="skippedCount"
            :title="`${skippedCount} ${skippedCount === 1 ? 'card' : 'cards'} you keep getting right ${skippedCount === 1 ? 'sits' : 'sit'} this round out`"
          >
            · {{ skippedCount }} known skipped</span
          >
        </p>
      </div>
      <button
        v-if="canReverse"
        type="button"
        :class="[
          'flex size-10 items-center justify-center rounded-full transition',
          reversed
            ? 'bg-butter-200 text-stone-900 hover:bg-butter-300 dark:bg-butter-400/20 dark:text-butter-200 dark:hover:bg-butter-400/30'
            : 'text-stone-500 hover:bg-butter-100 hover:text-stone-900 dark:text-stone-400 dark:hover:bg-stone-800 dark:hover:text-stone-100',
        ]"
        :title="
          reversed
            ? 'Reversed: asking with the back of each card (R)'
            : 'Reverse: ask with the back of each card (R)'
        "
        aria-label="Reverse the cards"
        :aria-pressed="reversed"
        aria-keyshortcuts="R"
        @click="toggleReversed"
      >
        <ArrowLeftRight class="size-5" aria-hidden="true" />
      </button>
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
      <!-- The card, with the controls right under it; spare height goes below them. -->
      <div class="flex min-h-0 shrink flex-col pt-4 pb-5" aria-live="polite">
        <Transition
          mode="out-in"
          enter-active-class="transition duration-300 ease-out motion-reduce:transition-none"
          :enter-from-class="SLIDES[slide].enter"
          leave-active-class="transition duration-200 ease-in motion-reduce:transition-none"
          :leave-to-class="SLIDES[slide].leave"
        >
          <div
            :key="card.id"
            class="relative h-[min(27.2rem,52dvh)] min-h-[12.8rem] touch-pan-y [&_*]:touch-pan-y"
            :style="dragStyle"
            @pointerdown="onPointerDown"
            @pointermove="onPointerMove"
            @pointerup="onPointerUp"
            @pointercancel="onPointerCancel"
            @click.capture="onSwipeClick"
          >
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
                <div class="flex min-h-0 flex-1 flex-col overflow-y-auto px-6 py-4">
                  <img
                    v-if="faces.questionImage"
                    :src="faces.questionImage"
                    alt="The question's image"
                    class="mx-auto mt-auto min-h-0 w-auto max-w-full shrink object-contain"
                    :class="faces.question.length ? 'mb-4 max-h-[60%]' : 'mb-auto max-h-full'"
                  />
                  <p
                    v-if="faces.question.length || !faces.questionImage"
                    :lang="questionLang"
                    class="mx-auto text-center font-medium break-words whitespace-pre-wrap text-stone-900 dark:text-stone-50"
                    :class="[textSize(faces.question), faces.questionImage ? 'mb-auto' : 'my-auto']"
                  >
                    <template v-if="faces.question.length">
                      <span
                        v-for="(part, i) in faces.question"
                        :key="i"
                        :class="part.mark ? MARK[part.mark] : ''"
                        ><RubyText :text="part.text"
                      /></span>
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
                      <img
                        v-if="faces.questionImage"
                        :src="faces.questionImage"
                        alt="The question's image"
                        class="mx-auto mb-4 max-h-32 w-auto object-contain"
                      />
                      <p
                        class="font-medium break-words whitespace-pre-wrap text-stone-900 dark:text-stone-50"
                        :class="textSize(faces.answer)"
                        :lang="questionLang"
                      >
                        <span
                          v-for="(part, i) in faces.answer"
                          :key="i"
                          :class="part.mark ? MARK[part.mark] : ''"
                          ><RubyText :text="part.text"
                        /></span>
                      </p>
                      <p
                        v-if="faces.extra"
                        class="mt-5 border-t border-stone-100 pt-4 text-base break-words whitespace-pre-wrap text-stone-600 dark:border-stone-800 dark:text-stone-300"
                      >
                        <RubyText :text="faces.extra" />
                      </p>
                      <img
                        v-if="faces.answerImage"
                        :src="faces.answerImage"
                        alt="The answer's image"
                        class="mx-auto mt-4 max-h-40 w-auto object-contain"
                      />
                    </template>
                    <!-- Front/back: the question small, the answer large -->
                    <template v-else>
                      <img
                        v-if="faces.questionImage"
                        :src="faces.questionImage"
                        alt="The question's image"
                        class="mx-auto mb-2 max-h-16 w-auto object-contain"
                      />
                      <p
                        class="text-base break-words whitespace-pre-wrap text-stone-500 dark:text-stone-400"
                        :lang="questionLang"
                      >
                        <span v-for="(part, i) in faces.question" :key="i"
                          ><RubyText :text="part.text"
                        /></span>
                      </p>
                      <div class="mx-auto my-4 h-px w-16 bg-sky-200 dark:bg-sky-900" />
                      <img
                        v-if="faces.answerImage"
                        :src="faces.answerImage"
                        alt="The answer's image"
                        class="mx-auto mb-3 max-h-44 w-auto object-contain"
                      />
                      <p
                        v-if="faces.answer.length || !faces.answerImage"
                        :lang="voiceLang"
                        class="font-semibold break-words whitespace-pre-wrap text-stone-900 dark:text-stone-50"
                        :class="textSize(faces.answer)"
                      >
                        <template v-if="faces.answer.length">
                          <span v-for="(part, i) in faces.answer" :key="i"
                            ><RubyText :text="part.text"
                          /></span>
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
                        <RubyText :text="choices?.[picked] ?? ''" />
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
            <!-- Read the answer aloud: over the card, not in it, so it isn't a button in a button -->
            <button
              v-if="canSpeak && flipped && faces.answerText.trim()"
              type="button"
              class="absolute right-3 bottom-3 flex size-11 items-center justify-center rounded-full text-sky-700 transition hover:bg-sky-50 active:scale-90 dark:text-sky-300 dark:hover:bg-sky-400/10"
              title="Say the answer (S)"
              aria-label="Say the answer"
              aria-keyshortcuts="S"
              @click="sayAnswer"
            >
              <Volume2 class="size-5" aria-hidden="true" />
            </button>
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
              @keydown.enter="keepComposing"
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
          :lang="voiceLang"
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
              <span class="line-clamp-3 min-w-0 break-words whitespace-pre-line"
                ><RubyText :text="choice"
              /></span>
            </button>
          </li>
        </ol>

        <!-- After a typed or chosen answer: continue, with Maple's verdict -->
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

        <!-- Flip: show the answer, then rate yourself (also after ↓ / Space in Type and Choose) -->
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
        <p
          class="mt-3 hidden text-center text-xs text-stone-400 [@media(hover:hover)]:block dark:text-stone-500"
          aria-hidden="true"
        >
          <kbd class="font-sans">←</kbd> <kbd class="font-sans">→</kbd> previous / next card ·
          <kbd class="font-sans">↓</kbd> show answer
        </p>
        <p
          class="mt-3 hidden text-center text-xs text-stone-400 [@media(hover:none)]:block dark:text-stone-500"
          aria-hidden="true"
        >
          Swipe the card left or right for other cards
        </p>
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
          <template v-if="skippedCount">
            You went through {{ roundTotal }} of {{ roundTotal + skippedCount }} cards. The other
            {{ skippedCount }} {{ skippedCount === 1 ? 'is one' : 'are ones' }} you keep getting
            right, so {{ skippedCount === 1 ? 'it sat' : 'they sat' }} this round out.
          </template>
          <template v-else>
            You went through {{ weak ? '' : 'all ' }}{{ roundTotal }} {{ weak ? 'weak ' : ''
            }}{{ roundTotal === 1 ? 'card' : 'cards' }}.
          </template>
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
        <RouterLink
          v-if="!roundTotal && !weak"
          :to="addCardLink"
          class="rounded-2xl bg-butter-400 px-4 py-3.5 text-lg font-semibold text-butter-950 shadow-sm hover:bg-butter-300 dark:bg-butter-300 dark:hover:bg-butter-200"
        >
          Add a card
        </RouterLink>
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
          @click="load"
        >
          <RotateCcw class="size-5" aria-hidden="true" />
          {{
            weak ? 'Study weak cards again' : skippedCount ? 'Study again' : 'Study all cards again'
          }}
        </button>
        <button
          v-if="!weak && skippedCount"
          type="button"
          class="rounded-2xl px-4 py-3 font-semibold text-stone-600 hover:bg-butter-100 hover:text-stone-900 dark:text-stone-300 dark:hover:bg-stone-800 dark:hover:text-stone-100"
          @click="studyEveryCard"
        >
          Study every card, known ones too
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
