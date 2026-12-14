<script setup lang="ts">
// Import cards from a CSV/TSV file into this deck (docs/anki-interop.md §9).
// The file is read and mapped in the browser; mapped notes go to the API 100 at a time.
import { computed, ref, shallowRef, watch } from 'vue'
import { RouterLink } from 'vue-router'
import { ArrowLeft, CircleAlert, CircleCheck, FileText, LoaderCircle, Upload } from '@lucide/vue'
import {
  ApiError,
  errorMessage,
  getDeck,
  importNotes,
  type CardStyle,
  type Deck,
  type DuplicateMode,
} from '@/lib/api'
import { authed } from '@/lib/auth'
import { clozeNumbers, noteTemplates, STYLE_LABELS } from '@/lib/cards'
import { styleForNotetype } from '@/lib/csvExport'
import {
  DELIMITERS,
  ENCODINGS,
  decode,
  defaultRoles,
  detectDelimiter,
  htmlToText,
  looksLikeHeader,
  mapRows,
  parseCsv,
  readAnkiHeaders,
  type AnkiHeaders,
  type ColumnRole,
  type Delimiter,
  type MappedNote,
} from '@/lib/csv'

const props = defineProps<{ id: string; deckId: string }>()

const MAX_BYTES = 20 * 1024 * 1024
const MAX_ROWS = 10_000
const BATCH = 100

const deck = ref<Deck | null>(null)
const notFound = ref(false)
const deckLink = computed(() => ({ name: 'deck', params: { id: props.id, deckId: props.deckId } }))

watch(
  () => [props.id, props.deckId],
  async () => {
    try {
      deck.value = (await authed((t) => getDeck(t, props.id, props.deckId))).deck
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) notFound.value = true
    }
  },
  { immediate: true },
)

// ------------------------------------------------------------------ file

type Step = 'pick' | 'map' | 'importing' | 'done'
const step = ref<Step>('pick')
const fileName = ref('')
const fileError = ref('')
const bytes = shallowRef<Uint8Array | null>(null)
const encoding = ref('utf-8')
const decodeFailed = ref(false)
const dragging = ref(false)

const text = ref('')
const headers = ref<AnkiHeaders>({})
const headerLines = ref(0)
const body = ref('')

const delimiter = ref<Delimiter | string>(',')
const firstRowIsHeader = ref(false)
const html = ref(false)
const style = ref<CardStyle>('basic')
const duplicates = ref<DuplicateMode>('update')
const roles = ref<ColumnRole[]>([])

async function onFile(file: File | undefined) {
  fileError.value = ''
  if (!file) return
  if (file.size > MAX_BYTES) {
    fileError.value = 'That file is over 20 MB. Split it into smaller files.'
    return
  }
  fileName.value = file.name
  bytes.value = new Uint8Array(await file.arrayBuffer())
  encoding.value = 'utf-8'
  readFile()
}

function readFile() {
  const decoded = bytes.value ? decode(bytes.value, encoding.value) : null
  decodeFailed.value = decoded === null
  if (decoded === null) {
    step.value = 'map'
    return
  }
  text.value = decoded
  const h = readAnkiHeaders(decoded)
  headers.value = h.headers
  headerLines.value = h.headerLines
  body.value = h.body
  const sep = h.headers.separator
  delimiter.value = sep && sep.length === 1 ? sep : detectDelimiter(h.body)
  html.value = h.headers.html ?? false
  const notetype = h.headers.notetype ?? ''
  style.value = /cloze/i.test(notetype)
    ? 'cloze'
    : /revers/i.test(notetype)
      ? 'basic_reversed'
      : 'basic'
  const first = parseCsv(h.body, delimiter.value, 1, 1).rows[0]
  firstRowIsHeader.value = !h.headers.columns && !!first && looksLikeHeader(first.cells)
  resetRoles()
  step.value = 'map'
}

function onDrop(e: DragEvent) {
  dragging.value = false
  void onFile(e.dataTransfer?.files[0])
}

// ------------------------------------------------------------------ parsing and mapping

const parsed = computed(() =>
  decodeFailed.value
    ? { rows: [], problems: [] }
    : parseCsv(body.value, delimiter.value, headerLines.value + 1),
)
const headerRow = computed(() => (firstRowIsHeader.value ? parsed.value.rows[0] : undefined))
const dataRows = computed(() => parsed.value.rows.slice(firstRowIsHeader.value ? 1 : 0))
const columnCount = computed(() =>
  Math.max(
    headers.value.columns?.length ?? 0,
    ...parsed.value.rows.slice(0, 200).map((r) => r.cells.length),
    0,
  ),
)
const columnNames = computed(() => headerRow.value?.cells ?? headers.value.columns)

function resetRoles() {
  roles.value = defaultRoles(columnCount.value, headers.value, columnNames.value)
}
watch([delimiter, firstRowIsHeader], resetRoles)

function setRole(index: number, role: ColumnRole) {
  // Each role except "ignore" goes to one column: moving it clears the old column.
  const next = roles.value.map((r) => (r === role && role !== 'ignore' ? 'ignore' : r))
  next[index] = role
  roles.value = next
}

const notes = computed<MappedNote[]>(() =>
  mapRows(dataRows.value, roles.value, { html: html.value, extraTags: headers.value.tags }),
)
const tooMany = computed(() => notes.value.length > MAX_ROWS)

/** Problems the API would refuse anyway, shown before importing. */
/** A row's card style: from its note type column when it has one, else the chosen style. */
function rowStyle(n: MappedNote): CardStyle | null {
  if (!n.notetype) return style.value
  return styleForNotetype(n.notetype) ?? null
}

function rowProblem(n: MappedNote): string | null {
  const s = rowStyle(n)
  if (!s) return `Note type “${n.notetype}” isn't supported yet.`
  if (!n.front) return 'Front is empty.'
  if (s === 'cloze' && !clozeNumbers(n.front).length)
    return 'No cloze deletion like {{c1::text}} in the Text column.'
  if (s === 'basic_reversed' && !n.back) return 'Back is empty (a reversed card needs one).'
  if (n.front.length > 5000 || n.back.length > 5000) return 'A field is over 5,000 characters.'
  return null
}
const ready = computed(() => notes.value.filter((n) => !rowProblem(n)))
const cardTotal = computed(() =>
  ready.value.reduce((sum, n) => sum + noteTemplates(rowStyle(n)!, n.front).length, 0),
)
const rowProblems = computed(() => [
  ...parsed.value.problems,
  ...notes.value.flatMap((n) => {
    const p = rowProblem(n)
    return p ? [{ line: n.line, message: p }] : []
  }),
])

const fileNotices = computed(() => {
  const out: string[] = []
  const h = headers.value
  if (h.deck || h.deckColumn !== undefined)
    out.push(`The file names Anki decks; every card goes into ${deck.value?.name ?? 'this deck'}.`)
  if (roles.value.includes('notetype'))
    out.push("Each row's note type sets its card style; rows without one use the style below.")
  return out
})

/** A preview cell as it will be imported (HTML converted when that option is on). */
function cellText(cell: string | undefined): string {
  return html.value ? htmlToText(cell ?? '') : (cell ?? '')
}

const ROLE_LABELS = computed<Record<ColumnRole, string>>(() => ({
  front: style.value === 'cloze' ? 'Text' : 'Front',
  back: style.value === 'cloze' ? 'Back Extra' : 'Back',
  tags: 'Tags',
  guid: 'GUID',
  notetype: 'Note type',
  ignore: 'Ignore',
}))

// ------------------------------------------------------------------ import

const progress = ref(0)
const importError = ref('')
const result = ref({ added: 0, updated: 0, unchanged: 0, skipped: 0 })
const refused = ref<{ line: number; message: string }[]>([])

async function runImport() {
  const rows = ready.value
  if (!rows.length || tooMany.value) return
  step.value = 'importing'
  progress.value = 0
  importError.value = ''
  result.value = { added: 0, updated: 0, unchanged: 0, skipped: 0 }
  refused.value = []
  // Each request has one card style: batch consecutive rows of the same style.
  const batches: { style: CardStyle; rows: MappedNote[] }[] = []
  for (const row of rows) {
    const s = rowStyle(row)!
    const last = batches[batches.length - 1]
    if (last && last.style === s && last.rows.length < BATCH) last.rows.push(row)
    else batches.push({ style: s, rows: [row] })
  }
  let sent = 0
  for (const { style: batchStyle, rows: batch } of batches) {
    try {
      const res = await authed((t) =>
        importNotes(t, props.id, props.deckId, {
          style: batchStyle,
          duplicates: duplicates.value,
          notes: batch.map(({ front, back, tags, guid }) => ({ front, back, tags, guid })),
        }),
      )
      result.value.added += res.added
      result.value.updated += res.updated
      result.value.unchanged += res.unchanged
      result.value.skipped += res.skipped
      for (const e of res.errors) {
        refused.value.push({
          line: batch[e.index]!.line,
          message: errorMessage(new ApiError(e.error, 400)),
        })
      }
    } catch (err) {
      // Stop here; rows already sent stay imported, and importing again updates them.
      importError.value = `${errorMessage(err)} Stopped at line ${batch[0]!.line}; rows before it were imported.`
      break
    }
    sent += batch.length
    progress.value = sent
  }
  step.value = 'done'
}

const log = computed(() => [...rowProblems.value, ...refused.value].sort((a, b) => a.line - b.line))

function startOver() {
  step.value = 'pick'
  bytes.value = null
  fileName.value = ''
  text.value = ''
}

const select =
  'rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-sm outline-none focus:border-butter-500 focus:ring-4 focus:ring-butter-200 dark:border-stone-700 dark:bg-stone-900 dark:focus:ring-butter-400/20'
const segment = (on: boolean) =>
  on
    ? 'bg-butter-200 text-butter-950 dark:bg-butter-300'
    : 'text-stone-600 hover:text-stone-900 dark:text-stone-400 dark:hover:text-stone-100'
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

    <div v-if="notFound" class="py-16 text-center">
      <h1 class="text-xl font-semibold">Deck not found</h1>
    </div>

    <template v-else>
      <h1 class="mt-4 text-2xl font-semibold tracking-tight">Import cards</h1>
      <p class="mt-1 text-stone-600 dark:text-stone-400">
        From a CSV or tab-separated file, such as a spreadsheet or Anki's “Notes in Plain Text”
        export.
      </p>

      <!-- Step 1: pick a file -->
      <label
        v-if="step === 'pick'"
        class="mt-6 flex cursor-pointer flex-col items-center rounded-3xl border-2 border-dashed px-6 py-14 text-center transition has-[:focus-visible]:ring-4 has-[:focus-visible]:ring-butter-200"
        :class="
          dragging
            ? 'border-butter-500 bg-butter-50 dark:bg-butter-400/10'
            : 'border-butter-300 bg-white/50 hover:bg-white dark:border-stone-700 dark:bg-stone-900/40 dark:hover:bg-stone-900'
        "
        @dragover.prevent="dragging = true"
        @dragleave="dragging = false"
        @drop.prevent="onDrop"
      >
        <span
          class="flex size-12 items-center justify-center rounded-2xl bg-butter-100 text-butter-700 dark:bg-butter-400/10 dark:text-butter-300"
        >
          <Upload class="size-6" aria-hidden="true" />
        </span>
        <span class="mt-4 font-semibold">Choose a file or drop it here</span>
        <span class="mt-1 text-sm text-stone-500 dark:text-stone-400">
          .csv, .tsv or .txt, up to 20 MB
        </span>
        <input
          type="file"
          accept=".csv,.tsv,.txt,text/csv,text/tab-separated-values,text/plain"
          class="sr-only"
          @change="onFile(($event.target as HTMLInputElement).files?.[0])"
        />
      </label>
      <p v-if="fileError" class="mt-3 text-sm text-rose-600 dark:text-rose-400" role="alert">
        {{ fileError }}
      </p>

      <!-- Step 2: map columns -->
      <template v-if="step === 'map'">
        <div class="mt-6 flex flex-wrap items-center gap-3 text-sm">
          <span
            class="inline-flex items-center gap-2 rounded-xl bg-white px-3 py-2 font-medium dark:bg-stone-900"
          >
            <FileText class="size-4 text-butter-600" aria-hidden="true" />{{ fileName }}
          </span>
          <button
            type="button"
            class="text-stone-500 underline-offset-4 hover:underline"
            @click="startOver"
          >
            Choose another file
          </button>
        </div>

        <div
          v-if="decodeFailed"
          class="mt-4 max-w-xl rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-900 dark:border-amber-900/50 dark:bg-amber-400/10 dark:text-amber-100"
          role="alert"
        >
          <p class="font-medium">
            This file isn't valid {{ ENCODINGS.find((e) => e.value === encoding)?.label }}.
          </p>
          <p class="mt-1">Choose the encoding it was saved in:</p>
          <select v-model="encoding" :class="[select, 'mt-3']" @change="readFile">
            <option v-for="e in ENCODINGS" :key="e.value" :value="e.value">{{ e.label }}</option>
          </select>
        </div>

        <template v-else>
          <ul
            v-if="fileNotices.length"
            class="mt-4 space-y-1 text-sm text-stone-600 dark:text-stone-400"
          >
            <li v-for="n in fileNotices" :key="n" class="flex gap-2">
              <CircleAlert class="mt-0.5 size-4 shrink-0 text-amber-500" aria-hidden="true" />{{
                n
              }}
            </li>
          </ul>

          <div class="mt-6 grid gap-x-8 gap-y-5 sm:grid-cols-2 lg:grid-cols-4">
            <label class="block text-sm font-medium">
              Separator
              <select v-model="delimiter" :class="[select, 'mt-1.5 block w-full']">
                <option v-for="d in DELIMITERS" :key="d.value" :value="d.value">
                  {{ d.label }}
                </option>
                <option v-if="!DELIMITERS.some((d) => d.value === delimiter)" :value="delimiter">
                  “{{ delimiter }}” (from the file)
                </option>
              </select>
            </label>

            <fieldset>
              <legend class="text-sm font-medium">Card style</legend>
              <div
                class="mt-1.5 inline-flex rounded-xl border border-stone-200 bg-white p-1 dark:border-stone-700 dark:bg-stone-900"
              >
                <label
                  v-for="s in ['basic', 'basic_reversed', 'cloze'] as const"
                  :key="s"
                  class="cursor-pointer rounded-lg px-2.5 py-1 text-sm font-medium transition has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-butter-400"
                  :class="segment(style === s)"
                >
                  <input v-model="style" type="radio" name="style" :value="s" class="sr-only" />
                  {{ STYLE_LABELS[s] }}
                </label>
              </div>
            </fieldset>

            <fieldset class="lg:col-span-2">
              <legend class="text-sm font-medium">When a card is already in the deck</legend>
              <div
                class="mt-1.5 inline-flex rounded-xl border border-stone-200 bg-white p-1 dark:border-stone-700 dark:bg-stone-900"
              >
                <label
                  v-for="d in [
                    { value: 'update', label: 'Update it' },
                    { value: 'skip', label: 'Skip it' },
                    { value: 'add', label: 'Import anyway' },
                  ] as const"
                  :key="d.value"
                  class="cursor-pointer rounded-lg px-2.5 py-1 text-sm font-medium transition has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-butter-400"
                  :class="segment(duplicates === d.value)"
                >
                  <input
                    v-model="duplicates"
                    type="radio"
                    name="duplicates"
                    :value="d.value"
                    class="sr-only"
                  />
                  {{ d.label }}
                </label>
              </div>
              <p class="mt-1.5 text-xs text-stone-500 dark:text-stone-400">
                Matched by GUID, or else by the same front and style. Updating keeps review
                progress.
              </p>
            </fieldset>
          </div>

          <div class="mt-5 flex flex-wrap gap-x-6 gap-y-2 text-sm">
            <label class="inline-flex items-center gap-2">
              <input v-model="firstRowIsHeader" type="checkbox" class="size-4 accent-butter-500" />
              First row is column names
            </label>
            <label class="inline-flex items-center gap-2">
              <input v-model="html" type="checkbox" class="size-4 accent-butter-500" />
              Fields contain HTML (convert it to plain text)
            </label>
          </div>

          <!-- Column mapping and preview -->
          <div
            class="mt-6 overflow-x-auto rounded-2xl border border-butter-100 bg-white/70 dark:border-stone-800 dark:bg-stone-900/60"
          >
            <table class="w-full min-w-max text-left text-sm">
              <thead>
                <tr class="border-b border-butter-100 dark:border-stone-800">
                  <th
                    v-for="(role, i) in roles"
                    :key="i"
                    scope="col"
                    class="px-3 py-2.5 align-bottom font-normal"
                  >
                    <span
                      v-if="columnNames?.[i]"
                      class="mb-1 block truncate text-xs text-stone-500 dark:text-stone-400"
                      >{{ columnNames[i] }}</span
                    >
                    <label class="sr-only" :for="`col-${i}`">Column {{ i + 1 }} is</label>
                    <select
                      :id="`col-${i}`"
                      :value="role"
                      :class="[select, role === 'ignore' ? 'text-stone-400' : 'font-medium']"
                      @change="setRole(i, ($event.target as HTMLSelectElement).value as ColumnRole)"
                    >
                      <option v-for="(label, r) in ROLE_LABELS" :key="r" :value="r">
                        {{ label }}
                      </option>
                    </select>
                  </th>
                </tr>
              </thead>
              <tbody class="divide-y divide-butter-50 dark:divide-stone-800/70">
                <tr v-for="row in dataRows.slice(0, 5)" :key="row.line">
                  <td
                    v-for="(_, i) in roles"
                    :key="i"
                    class="max-w-64 truncate px-3 py-2"
                    :class="
                      roles[i] === 'ignore'
                        ? 'text-stone-400 dark:text-stone-600'
                        : 'text-stone-800 dark:text-stone-200'
                    "
                    :title="cellText(row.cells[i])"
                  >
                    {{ cellText(row.cells[i]) }}
                  </td>
                </tr>
              </tbody>
            </table>
            <p
              v-if="dataRows.length > 5"
              class="border-t border-butter-100 px-3 py-2 text-xs text-stone-500 dark:border-stone-800"
            >
              and {{ (dataRows.length - 5).toLocaleString() }} more rows
            </p>
          </div>

          <p
            v-if="!roles.includes('front')"
            class="mt-3 text-sm text-rose-600 dark:text-rose-400"
            role="alert"
          >
            Choose the column for the {{ ROLE_LABELS.front }}.
          </p>
          <p v-if="tooMany" class="mt-3 text-sm text-rose-600 dark:text-rose-400" role="alert">
            This file has {{ notes.length.toLocaleString() }} rows. Import up to
            {{ MAX_ROWS.toLocaleString() }} at a time by splitting the file.
          </p>

          <details v-if="rowProblems.length" class="mt-4 text-sm">
            <summary class="cursor-pointer text-amber-700 dark:text-amber-300">
              {{ rowProblems.length.toLocaleString() }}
              {{ rowProblems.length === 1 ? 'row' : 'rows' }} will be skipped
            </summary>
            <ul
              class="mt-2 max-h-48 space-y-0.5 overflow-y-auto text-stone-600 dark:text-stone-400"
            >
              <li v-for="p in rowProblems.slice(0, 500)" :key="p.line + p.message">
                Line {{ p.line }}: {{ p.message }}
              </li>
            </ul>
          </details>

          <div class="mt-6 flex flex-wrap items-center gap-3">
            <button
              type="button"
              :disabled="!ready.length || tooMany || !roles.includes('front')"
              class="inline-flex items-center gap-2 rounded-xl bg-butter-400 px-4 py-2.5 font-semibold text-butter-950 shadow-sm transition hover:bg-butter-300 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-butter-300 dark:hover:bg-butter-200"
              @click="runImport"
            >
              <Upload class="size-4" aria-hidden="true" />
              Import {{ ready.length.toLocaleString() }}
              {{ ready.length === 1 ? 'note' : 'notes' }}
            </button>
            <span class="text-sm text-stone-500 dark:text-stone-400">
              {{ cardTotal.toLocaleString() }} {{ cardTotal === 1 ? 'card' : 'cards' }}
            </span>
          </div>
        </template>
      </template>

      <!-- Step 3: importing -->
      <div v-if="step === 'importing'" class="mt-8 max-w-xl" role="status">
        <p class="flex items-center gap-2 font-medium">
          <LoaderCircle class="size-4 animate-spin text-butter-600" aria-hidden="true" />
          Importing {{ progress.toLocaleString() }} of {{ ready.length.toLocaleString() }}…
        </p>
        <div class="mt-3 h-2 overflow-hidden rounded-full bg-butter-100 dark:bg-stone-800">
          <div
            class="h-full rounded-full bg-butter-400 transition-all"
            :style="{ width: `${(progress / ready.length) * 100}%` }"
          />
        </div>
      </div>

      <!-- Step 4: result -->
      <div v-if="step === 'done'" class="mt-8 max-w-xl">
        <div
          class="rounded-2xl border p-5"
          :class="
            importError
              ? 'border-amber-200 bg-amber-50 dark:border-amber-900/50 dark:bg-amber-400/10'
              : 'border-emerald-200 bg-emerald-50 dark:border-emerald-900/50 dark:bg-emerald-400/10'
          "
        >
          <p class="flex items-center gap-2 font-semibold">
            <CircleCheck
              v-if="!importError"
              class="size-5 text-emerald-600 dark:text-emerald-400"
              aria-hidden="true"
            />
            <CircleAlert v-else class="size-5 text-amber-600" aria-hidden="true" />
            {{ importError ? 'Import stopped' : 'Import finished' }}
          </p>
          <ul class="mt-2 space-y-0.5 text-sm text-stone-700 dark:text-stone-300">
            <li>{{ result.added.toLocaleString() }} added</li>
            <li v-if="result.updated">{{ result.updated.toLocaleString() }} updated</li>
            <li v-if="result.unchanged">
              {{ result.unchanged.toLocaleString() }} already up to date
            </li>
            <li v-if="result.skipped">
              {{ result.skipped.toLocaleString() }} skipped as duplicates
            </li>
            <li v-if="log.length">{{ log.length.toLocaleString() }} rows not imported</li>
          </ul>
          <p v-if="importError" class="mt-3 text-sm text-amber-800 dark:text-amber-200">
            {{ importError }}
          </p>
        </div>

        <details v-if="log.length" class="mt-4 text-sm" open>
          <summary class="cursor-pointer font-medium">Rows not imported</summary>
          <ul class="mt-2 max-h-64 space-y-0.5 overflow-y-auto text-stone-600 dark:text-stone-400">
            <li v-for="p in log.slice(0, 1000)" :key="p.line + p.message">
              Line {{ p.line }}: {{ p.message }}
            </li>
          </ul>
        </details>

        <div class="mt-6 flex gap-3">
          <RouterLink
            :to="deckLink"
            class="rounded-xl bg-butter-400 px-4 py-2.5 font-semibold text-butter-950 shadow-sm hover:bg-butter-300 dark:bg-butter-300 dark:hover:bg-butter-200"
          >
            Go to the deck
          </RouterLink>
          <button
            type="button"
            class="rounded-xl px-4 py-2.5 font-medium text-stone-700 hover:bg-butter-100 dark:text-stone-300 dark:hover:bg-stone-800"
            @click="startOver"
          >
            Import another file
          </button>
        </div>
      </div>
    </template>
  </div>
</template>
