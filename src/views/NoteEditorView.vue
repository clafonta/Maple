<script setup lang="ts">
// Add a card (route note-new) or edit one (note-edit). "Card" in the UI is a note here:
// a Basic + reversed note makes two cards that share the same fields.
import { computed, nextTick, ref, watch } from 'vue'
import { RouterLink, useRouter } from 'vue-router'
import { ArrowLeft, Check, GraduationCap, List, LoaderCircle, Trash2 } from '@lucide/vue'
import CardFace from '@/components/CardFace.vue'
import ImagePicker from '@/components/ImagePicker.vue'
import {
  ApiError,
  createNote,
  deleteNote,
  errorMessage,
  getDeck,
  getNote,
  updateNote,
  type CardStyle,
  type Deck,
  type Note,
} from '@/lib/api'
import { authed } from '@/lib/auth'
import {
  cardFaces,
  cardLabel,
  clozeNumbers,
  clozePlain,
  MAX_CLOZE,
  nextClozeNumber,
  noteTemplates,
  parseTags,
  STYLE_LABELS,
} from '@/lib/cards'

const props = defineProps<{ id: string; deckId: string; noteId?: string }>()
const router = useRouter()

const isNew = computed(() => !props.noteId)
const deck = ref<Deck | null>(null)
const note = ref<Note | null>(null)
const loading = ref(true)
const notFound = ref(false)
const loadError = ref('')

const style = ref<CardStyle>('basic')
const front = ref('')
const back = ref('')
const tagText = ref('')
/** One optional image per side: its id (saved with the note) and a link to show it. */
const frontImage = ref<string | null>(null)
const backImage = ref<string | null>(null)
const frontImageSrc = ref<string | null>(null)
const backImageSrc = ref<string | null>(null)
const uploads = ref(0) // images still uploading
const saving = ref(false)
const saveError = ref('')
const added = ref(0) // notes added in this visit, for the "Added" confirmation
const lastAdded = ref<{ text: string; cards: number; firstCard?: string } | null>(null)
const confirmingDelete = ref(false)
const deleting = ref(false)
const frontField = ref<HTMLTextAreaElement>()

const deckLink = computed(() => ({ name: 'deck', params: { id: props.id, deckId: props.deckId } }))
// Study now starts with the card just added (its first card, for reversed and cloze notes).
const studyLink = computed(() => ({
  name: 'study',
  params: { id: props.id, deckId: props.deckId },
  query: lastAdded.value?.firstCard ? { first: lastAdded.value.firstCard } : {},
}))

async function load() {
  loading.value = true
  notFound.value = false
  loadError.value = ''
  try {
    const [d, n] = await Promise.all([
      authed((t) => getDeck(t, props.id, props.deckId)),
      props.noteId
        ? authed((t) => getNote(t, props.id, props.deckId, props.noteId!))
        : Promise.resolve(null),
    ])
    deck.value = d.deck
    note.value = n?.note ?? null
    if (n) {
      style.value = n.note.style
      front.value = n.note.fields.front
      back.value = n.note.fields.back
      tagText.value = n.note.tags.join(' ')
      frontImage.value = n.note.fields.frontImage ?? null
      backImage.value = n.note.fields.backImage ?? null
      frontImageSrc.value = n.note.images?.front ?? null
      backImageSrc.value = n.note.images?.back ?? null
    }
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) notFound.value = true
    else loadError.value = errorMessage(err)
  } finally {
    loading.value = false
    await nextTick()
    frontField.value?.focus()
  }
}

// Each side needs text or an image (cloze text always needs its deletions).
const missingBack = computed(
  () => style.value === 'basic_reversed' && !back.value.trim() && !backImage.value,
)
const isCloze = computed(() => style.value === 'cloze')
const missingCloze = computed(() => isCloze.value && clozeNumbers(front.value).length === 0)
const missingFront = computed(() => !front.value.trim() && (isCloze.value || !frontImage.value))
const canSave = computed(
  () =>
    !missingFront.value &&
    !missingBack.value &&
    !missingCloze.value &&
    !saving.value &&
    uploads.value === 0,
)
function onUploading(busy: boolean) {
  uploads.value += busy ? 1 : -1
}

/** Wrap the selected text in a cloze deletion: a new number, or with `same` the last one. */
async function addCloze(same = false) {
  const el = frontField.value
  if (!el) return
  const next = nextClozeNumber(front.value)
  const n = same ? Math.max(next - 1, 1) : Math.min(next, MAX_CLOZE)
  const [start, end] = [el.selectionStart, el.selectionEnd]
  const selected = front.value.slice(start, end)
  const open = `{{c${n}::`
  front.value = `${front.value.slice(0, start)}${open}${selected}}}${front.value.slice(end)}`
  await nextTick()
  el.focus()
  // With a selection, put the cursor after the deletion; without, inside it to type.
  const pos = selected ? start + open.length + selected.length + 2 : start + open.length
  el.setSelectionRange(pos, pos)
}

async function save(addAnother: boolean) {
  if (!canSave.value) return
  saving.value = true
  saveError.value = ''
  const input = {
    style: style.value,
    fields: {
      front: front.value,
      back: back.value,
      frontImage: frontImage.value,
      backImage: backImage.value,
    },
    tags: parseTags(tagText.value),
  }
  try {
    if (isNew.value) {
      const { note: created } = await authed((t) => createNote(t, props.id, props.deckId, input))
      added.value += 1
      lastAdded.value = {
        text:
          (created.style === 'cloze' ? clozePlain(created.fields.front) : created.fields.front) ||
          'Image card',
        cards: created.cards.length,
        firstCard: created.cards[0]?.id,
      }
      if (addAnother) {
        // Keep the style and tags: people tend to add a run of similar cards.
        front.value = ''
        back.value = ''
        frontImage.value = backImage.value = null
        frontImageSrc.value = backImageSrc.value = null
        await nextTick()
        frontField.value?.focus()
        return
      }
    } else {
      await authed((t) => updateNote(t, props.id, props.deckId, props.noteId!, input))
    }
    await router.push(deckLink.value)
  } catch (err) {
    saveError.value = errorMessage(err)
  } finally {
    saving.value = false
  }
}

async function remove() {
  deleting.value = true
  saveError.value = ''
  try {
    await authed((t) => deleteNote(t, props.id, props.deckId, props.noteId!))
    await router.push(deckLink.value)
  } catch (err) {
    saveError.value = errorMessage(err)
    deleting.value = false
    confirmingDelete.value = false
  }
}

// Ctrl/Cmd+Enter saves (and keeps adding, on the new-card page).
// Ctrl/Cmd+Shift+C adds a cloze deletion (with Alt, the same number again).
function onKeydown(e: KeyboardEvent) {
  if (isCloze.value && e.shiftKey && (e.metaKey || e.ctrlKey) && e.code === 'KeyC') {
    e.preventDefault()
    void addCloze(e.altKey)
    return
  }
  if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
    e.preventDefault()
    void save(isNew.value)
  }
}

const previews = computed(() => {
  const fields = { front: front.value.trim(), back: back.value.trim() }
  const templates = noteTemplates(style.value, fields.front)
  return (templates.length ? templates : [0]).map((t) => ({
    template: t,
    ...cardFaces(fields, t, style.value, {
      front: (frontImage.value && frontImageSrc.value) || undefined,
      back: (backImage.value && backImageSrc.value) || undefined,
    }),
  }))
})

watch(() => [props.id, props.deckId, props.noteId], load, { immediate: true })

const field =
  'w-full rounded-xl border border-stone-200 bg-white px-4 py-3 text-stone-900 outline-none transition placeholder:text-stone-400 focus:border-butter-500 focus:ring-4 focus:ring-butter-200 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-100 dark:placeholder:text-stone-500 dark:focus:border-butter-400 dark:focus:ring-butter-400/20'
</script>

<template>
  <div class="pt-6">
    <RouterLink
      :to="deckLink"
      class="inline-flex items-center gap-1 text-sm text-stone-500 hover:text-stone-800 dark:text-stone-400 dark:hover:text-stone-100"
    >
      <ArrowLeft class="size-4" aria-hidden="true" />
      {{ deck?.name ?? 'Back to deck' }}
    </RouterLink>

    <div v-if="loading" class="mt-16 flex justify-center">
      <LoaderCircle class="size-6 animate-spin text-butter-600" aria-label="Loading" />
    </div>

    <div v-else-if="notFound" class="py-16 text-center">
      <h1 class="text-xl font-semibold">Card not found</h1>
      <p class="mt-2 text-stone-600 dark:text-stone-400">
        It was deleted, or it belongs to another account.
      </p>
    </div>

    <div
      v-else-if="loadError"
      class="mt-8 rounded-2xl border border-rose-200 bg-rose-50 p-5 text-sm text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-300"
      role="alert"
    >
      {{ loadError }}
      <button type="button" class="ml-2 font-medium underline underline-offset-4" @click="load">
        Try again
      </button>
    </div>

    <div v-else class="mt-4 grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
      <form novalidate @submit.prevent="save(isNew)" @keydown="onKeydown">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <h1 class="text-2xl font-semibold tracking-tight">
            {{ isNew ? 'Add a card' : 'Edit card' }}
          </h1>
        </div>

        <!-- After adding: go study it, or see it in the deck's list -->
        <div
          v-if="lastAdded"
          class="mt-4 flex flex-wrap items-center gap-x-4 gap-y-3 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 dark:border-emerald-900/50 dark:bg-emerald-400/10"
          role="status"
        >
          <p
            class="flex min-w-0 flex-1 items-center gap-2 text-sm text-emerald-800 dark:text-emerald-200"
          >
            <Check class="size-4 shrink-0" aria-hidden="true" />
            <span class="min-w-0">
              Added <span class="font-semibold">“{{ lastAdded.text }}”</span>
              <template v-if="lastAdded.cards > 1"> ({{ lastAdded.cards }} cards)</template>
              <template v-if="added > 1"> · {{ added }} added so far</template>
            </span>
          </p>
          <div class="flex shrink-0 gap-2">
            <RouterLink
              :to="studyLink"
              class="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-500 dark:bg-emerald-500 dark:text-emerald-950 dark:hover:bg-emerald-400"
            >
              <GraduationCap class="size-4" aria-hidden="true" /> Study now
            </RouterLink>
            <RouterLink
              :to="deckLink"
              class="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium text-emerald-800 transition hover:bg-emerald-100 dark:text-emerald-200 dark:hover:bg-emerald-400/10"
            >
              <List class="size-4" aria-hidden="true" /> See all cards
            </RouterLink>
          </div>
        </div>

        <fieldset class="mt-5">
          <legend class="text-sm font-medium">Style</legend>
          <div
            class="mt-1.5 inline-flex rounded-xl border border-stone-200 bg-white p-1 dark:border-stone-700 dark:bg-stone-900"
          >
            <label
              v-for="s in ['basic', 'basic_reversed', 'cloze'] as const"
              :key="s"
              class="cursor-pointer rounded-lg px-3 py-1.5 text-sm font-medium transition has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-butter-400"
              :class="
                style === s
                  ? 'bg-butter-200 text-butter-950 dark:bg-butter-300'
                  : 'text-stone-600 hover:text-stone-900 dark:text-stone-400 dark:hover:text-stone-100'
              "
            >
              <input v-model="style" type="radio" name="style" :value="s" class="sr-only" />
              {{ STYLE_LABELS[s] }}
            </label>
          </div>
          <p class="mt-1.5 text-xs text-stone-500 dark:text-stone-400">
            {{
              style === 'basic'
                ? 'One card: see the front, recall the back.'
                : style === 'basic_reversed'
                  ? 'Two cards: front → back, and back → front.'
                  : 'Hide words in a sentence: one card per cloze number.'
            }}
          </p>
        </fieldset>

        <div class="mt-5 flex items-end justify-between gap-3">
          <label for="note-front" class="block text-sm font-medium">
            {{ isCloze ? 'Text' : 'Front' }}
          </label>
          <button
            v-if="isCloze"
            type="button"
            class="inline-flex items-center gap-1.5 rounded-lg border border-butter-300 bg-white px-2.5 py-1 text-sm font-medium text-stone-700 transition hover:bg-butter-50 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-200 dark:hover:bg-stone-800"
            title="Hide the selected text (Ctrl+Shift+C)"
            aria-keyshortcuts="Control+Shift+C Meta+Shift+C"
            @mousedown.prevent
            @click="addCloze()"
          >
            <span class="font-mono text-xs text-butter-700 dark:text-butter-300">[…]</span>
            Cloze
          </button>
        </div>
        <textarea
          id="note-front"
          ref="frontField"
          v-model="front"
          rows="3"
          maxlength="5000"
          :placeholder="isCloze ? 'The capital of France is {{c1::Paris}}.' : 'hablar'"
          :class="[field, 'mt-1.5 resize-y']"
          :aria-describedby="isCloze ? 'cloze-hint' : undefined"
        />
        <ImagePicker
          v-model="frontImage"
          v-model:src="frontImageSrc"
          :workspace-id="id"
          :label="isCloze ? 'Text' : 'Front'"
          @busy="onUploading"
        />
        <p v-if="isCloze" id="cloze-hint" class="mt-1.5 text-xs text-stone-500 dark:text-stone-400">
          Select words and press Cloze (Ctrl+Shift+C) to hide them, or type
          <code class="rounded bg-stone-100 px-1 dark:bg-stone-800" v-text="'{{c1::word}}'" />. Add
          a hint with
          <code
            class="rounded bg-stone-100 px-1 dark:bg-stone-800"
            v-text="'{{c1::word::hint}}'"
          />. Each number is a card; reuse a number to hide several words on one card.
        </p>

        <label for="note-back" class="mt-4 block text-sm font-medium">
          {{ isCloze ? 'Back Extra' : 'Back' }}
          <span
            v-if="style !== 'basic_reversed'"
            class="font-normal text-stone-400 dark:text-stone-500"
            >(optional{{ isCloze ? ', shown with the answer' : '' }})</span
          >
        </label>
        <textarea
          id="note-back"
          v-model="back"
          rows="3"
          maxlength="5000"
          :placeholder="isCloze ? 'Paris has been the capital since 987.' : 'to speak'"
          :class="[field, 'mt-1.5 resize-y']"
          :aria-describedby="missingBack && front.trim() ? 'back-hint' : undefined"
        />
        <ImagePicker
          v-model="backImage"
          v-model:src="backImageSrc"
          :workspace-id="id"
          :label="isCloze ? 'Back Extra' : 'Back'"
          @busy="onUploading"
        />
        <p
          v-if="missingBack && front.trim()"
          id="back-hint"
          class="mt-1.5 text-xs text-stone-500 dark:text-stone-400"
        >
          The reverse card asks with the back, so it needs text or an image.
        </p>

        <label for="note-tags" class="mt-4 block text-sm font-medium">
          Tags <span class="font-normal text-stone-400 dark:text-stone-500">(optional)</span>
        </label>
        <input
          id="note-tags"
          v-model="tagText"
          type="text"
          autocomplete="off"
          autocapitalize="none"
          spellcheck="false"
          placeholder="verbs irregular"
          :class="[field, 'mt-1.5 py-2.5']"
          aria-describedby="tags-hint"
        />
        <p id="tags-hint" class="mt-1.5 text-xs text-stone-500 dark:text-stone-400">
          Separate tags with spaces.
        </p>

        <p v-if="saveError" class="mt-4 text-sm text-rose-600 dark:text-rose-400" role="alert">
          {{ saveError }}
        </p>

        <div class="mt-6 flex flex-wrap items-center gap-3">
          <button
            type="submit"
            :disabled="!canSave"
            class="inline-flex items-center gap-2 rounded-xl bg-butter-400 px-4 py-2.5 font-semibold text-butter-950 shadow-sm transition hover:bg-butter-300 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-butter-300 dark:hover:bg-butter-200"
          >
            <LoaderCircle v-if="saving" class="size-4 animate-spin" aria-hidden="true" />
            {{ isNew ? 'Add card' : 'Save' }}
          </button>
          <button
            v-if="isNew"
            type="button"
            :disabled="!canSave"
            class="rounded-xl px-4 py-2.5 font-medium text-stone-700 transition hover:bg-butter-100 disabled:cursor-not-allowed disabled:opacity-50 dark:text-stone-300 dark:hover:bg-stone-800"
            @click="save(false)"
          >
            Add and close
          </button>
          <RouterLink
            v-else
            :to="deckLink"
            class="rounded-xl px-4 py-2.5 font-medium text-stone-600 hover:bg-butter-100 dark:text-stone-400 dark:hover:bg-stone-800"
          >
            Cancel
          </RouterLink>
          <span class="hidden text-xs text-stone-400 sm:inline dark:text-stone-500">
            {{ isNew ? 'Ctrl+Enter adds and keeps going' : 'Ctrl+Enter saves' }}
          </span>

          <div v-if="!isNew" class="ml-auto">
            <div v-if="confirmingDelete" class="flex items-center gap-2">
              <span class="text-sm text-stone-600 dark:text-stone-400"> Delete this card? </span>
              <button
                type="button"
                :disabled="deleting"
                class="rounded-lg bg-rose-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-rose-500 disabled:opacity-60"
                @click="remove"
              >
                Delete
              </button>
              <button
                type="button"
                class="rounded-lg px-3 py-1.5 text-sm text-stone-600 hover:bg-stone-100 dark:text-stone-400 dark:hover:bg-stone-800"
                @click="confirmingDelete = false"
              >
                Keep
              </button>
            </div>
            <button
              v-else
              type="button"
              class="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm text-stone-500 hover:bg-rose-50 hover:text-rose-700 dark:text-stone-400 dark:hover:bg-rose-950/40 dark:hover:text-rose-300"
              @click="confirmingDelete = true"
            >
              <Trash2 class="size-4" aria-hidden="true" /> Delete
            </button>
          </div>
        </div>
      </form>

      <aside aria-label="Preview">
        <h2 class="text-sm font-medium text-stone-500 dark:text-stone-400">Preview</h2>
        <div class="mt-2 space-y-4">
          <div v-for="p in previews" :key="p.template">
            <p
              v-if="previews.length > 1 || isCloze"
              class="mb-1.5 text-xs text-stone-500 dark:text-stone-400"
            >
              <template v-if="isCloze">
                {{ cardLabel(style, p.template) }}
                <template v-if="p.answerText"> · answer: {{ p.answerText }}</template>
              </template>
              <template v-else>
                Card {{ p.template + 1 }} ·
                {{ p.template === 0 ? 'Front → Back' : 'Back → Front' }}
              </template>
            </p>
            <CardFace
              :question="p.question"
              :answer="p.answer"
              :cloze="p.cloze"
              :extra="p.extra"
              :revealed="!p.cloze"
              :question-image="p.questionImage"
              :answer-image="p.answerImage"
              size="sm"
            />
          </div>
        </div>
      </aside>
    </div>
  </div>
</template>
