<script setup lang="ts">
// Add a card (route note-new) or edit one (note-edit). "Card" in the UI is a note here:
// a Basic + reversed note makes two cards that share the same fields.
import { computed, nextTick, ref, watch } from 'vue'
import { RouterLink, useRouter } from 'vue-router'
import { ArrowLeft, Check, LoaderCircle, Trash2 } from '@lucide/vue'
import CardFace from '@/components/CardFace.vue'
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
import { cardCount, cardFaces, parseTags, STYLE_LABELS } from '@/lib/cards'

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
const saving = ref(false)
const saveError = ref('')
const added = ref(0) // cards added in this visit, for the "Added" confirmation
const confirmingDelete = ref(false)
const deleting = ref(false)
const frontField = ref<HTMLTextAreaElement>()

const deckLink = computed(() => ({ name: 'deck', params: { id: props.id, deckId: props.deckId } }))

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

const missingBack = computed(() => style.value === 'basic_reversed' && !back.value.trim())
const canSave = computed(() => !!front.value.trim() && !missingBack.value && !saving.value)

async function save(addAnother: boolean) {
  if (!canSave.value) return
  saving.value = true
  saveError.value = ''
  const input = {
    style: style.value,
    fields: { front: front.value, back: back.value },
    tags: parseTags(tagText.value),
  }
  try {
    if (isNew.value) {
      await authed((t) => createNote(t, props.id, props.deckId, input))
      added.value += 1
      if (addAnother) {
        // Keep the style and tags: people tend to add a run of similar cards.
        front.value = ''
        back.value = ''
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

// Ctrl/Cmd+Enter saves (and keeps adding, on the new-card page), as in Anki.
function onKeydown(e: KeyboardEvent) {
  if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
    e.preventDefault()
    void save(isNew.value)
  }
}

const previews = computed(() =>
  Array.from({ length: cardCount(style.value) }, (_, t) => ({
    template: t,
    ...cardFaces({ front: front.value.trim(), back: back.value.trim() }, t),
  })),
)

const reviewedCards = computed(
  () => note.value?.cards.filter((c) => c.status !== 'new').length ?? 0,
)
const losesReverseHistory = computed(
  () =>
    !isNew.value &&
    style.value === 'basic' &&
    note.value?.cards.some((c) => c.template === 1 && c.status !== 'new'),
)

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
          <p
            v-if="added"
            class="inline-flex items-center gap-1.5 text-sm text-emerald-700 dark:text-emerald-400"
            role="status"
          >
            <Check class="size-4" aria-hidden="true" />
            Added {{ added }} {{ added === 1 ? 'card' : 'cards' }}
          </p>
        </div>

        <fieldset class="mt-5">
          <legend class="text-sm font-medium">Style</legend>
          <div
            class="mt-1.5 inline-flex rounded-xl border border-stone-200 bg-white p-1 dark:border-stone-700 dark:bg-stone-900"
          >
            <label
              v-for="s in ['basic', 'basic_reversed'] as const"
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
                : 'Two cards: front → back, and back → front.'
            }}
          </p>
        </fieldset>

        <label for="note-front" class="mt-5 block text-sm font-medium">Front</label>
        <textarea
          id="note-front"
          ref="frontField"
          v-model="front"
          rows="3"
          maxlength="5000"
          placeholder="hablar"
          :class="[field, 'mt-1.5 resize-y']"
        />

        <label for="note-back" class="mt-4 block text-sm font-medium">
          Back
          <span v-if="style === 'basic'" class="font-normal text-stone-400 dark:text-stone-500"
            >(optional)</span
          >
        </label>
        <textarea
          id="note-back"
          v-model="back"
          rows="3"
          maxlength="5000"
          placeholder="to speak"
          :class="[field, 'mt-1.5 resize-y']"
          :aria-describedby="missingBack && front.trim() ? 'back-hint' : undefined"
        />
        <p
          v-if="missingBack && front.trim()"
          id="back-hint"
          class="mt-1.5 text-xs text-stone-500 dark:text-stone-400"
        >
          The reverse card asks with the back, so it needs one.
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

        <p
          v-if="losesReverseHistory"
          class="mt-4 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:bg-amber-400/10 dark:text-amber-200"
        >
          Switching to Basic deletes the reverse card and its review history.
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
              <span class="text-sm text-stone-600 dark:text-stone-400">
                Delete
                {{
                  reviewedCards
                    ? `with ${reviewedCards === 1 ? 'its' : 'their'} review history`
                    : 'this card'
                }}?
              </span>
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
            <p v-if="previews.length > 1" class="mb-1.5 text-xs text-stone-500 dark:text-stone-400">
              Card {{ p.template + 1 }} · {{ p.template === 0 ? 'Front → Back' : 'Back → Front' }}
            </p>
            <CardFace :question="p.question" :answer="p.answer" revealed size="sm" />
          </div>
        </div>
      </aside>
    </div>
  </div>
</template>
