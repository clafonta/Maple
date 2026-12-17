<script setup lang="ts">
// A workspace's Repetition page: three sliders for how Study brings cards back in this
// workspace (lib/study applies them). Save keeps them for this workspace; "Use for all
// workspaces…" asks first, then saves them to every workspace. Save turns grey when nothing
// has changed since the last save.
import { computed, ref, watch } from 'vue'
import { RouterLink } from 'vue-router'
import { ArrowLeft, Layers, LoaderCircle } from '@lucide/vue'
import ConfirmDialog from '@/components/ConfirmDialog.vue'
import RangeSlider from '@/components/RangeSlider.vue'
import {
  ApiError,
  errorMessage,
  getWorkspace,
  listWorkspaces,
  setRepetition,
  type Repetition,
  type Workspace,
} from '@/lib/api'
import { authed } from '@/lib/auth'
import { DEFAULT_REPETITION, REPETITION_RANGES } from '@/lib/study'
import { useToast } from '@/lib/toast'

const props = defineProps<{ id: string }>()
const toast = useToast()

const workspace = ref<Workspace | null>(null)
const workspaceCount = ref(0)
const loading = ref(true)
const notFound = ref(false)
const loadError = ref('')

/** What's saved, and what the sliders show. */
const saved = ref<Repetition>({ ...DEFAULT_REPETITION })
const draft = ref<Repetition>({ ...DEFAULT_REPETITION })
const same = (a: Repetition, b: Repetition) =>
  a.againGap === b.againGap && a.knownStreak === b.knownStreak && a.knownRarest === b.knownRarest
const changed = computed(() => !same(draft.value, saved.value))
const isDefault = computed(() => same(draft.value, DEFAULT_REPETITION))

const saving = ref(false)
const saveError = ref('')
const confirmingAll = ref(false)
const allError = ref('')

async function load() {
  loading.value = true
  notFound.value = false
  loadError.value = ''
  try {
    const [w, all] = await Promise.all([
      authed((t) => getWorkspace(t, props.id)),
      authed((t) => listWorkspaces(t)),
    ])
    workspace.value = w.workspace
    workspaceCount.value = all.workspaces.length
    saved.value = { ...w.workspace.repetition }
    draft.value = { ...w.workspace.repetition }
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) notFound.value = true
    else loadError.value = errorMessage(err)
  } finally {
    loading.value = false
  }
}
watch(() => props.id, load, { immediate: true })

async function save(everyWorkspace: boolean) {
  if (saving.value) return
  saving.value = true
  saveError.value = ''
  allError.value = ''
  try {
    const res = await authed((t) => setRepetition(t, props.id, draft.value, everyWorkspace))
    workspace.value = res.workspace
    saved.value = { ...res.workspace.repetition }
    draft.value = { ...res.workspace.repetition }
    confirmingAll.value = false
    toast.success(
      everyWorkspace
        ? `Repetition saved for all ${res.updated} ${res.updated === 1 ? 'workspace' : 'workspaces'}.`
        : `Repetition saved for ${res.workspace.name}.`,
    )
  } catch (err) {
    if (everyWorkspace) allError.value = errorMessage(err)
    else saveError.value = errorMessage(err)
  } finally {
    saving.value = false
  }
}

function askAll() {
  allError.value = ''
  confirmingAll.value = true
}

// ------------------------------------------------------------------ what each value means
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`
const gapText = computed(() => `after ${plural(draft.value.againGap, 'card', 'cards')}`)
const gapHint = computed(
  () =>
    `When you tap Again, the card comes back after ${plural(draft.value.againGap, 'other card', 'other cards')}.`,
)
const streakText = computed(() => `${draft.value.knownStreak} in a row`)
const streakHint = computed(
  () =>
    `After ${draft.value.knownStreak} right answers in a row, a card counts as known and starts showing up less often. A miss starts the count again.`,
)
const rarestText = computed(() =>
  draft.value.knownRarest === 1 ? 'every round' : `1 round in ${draft.value.knownRarest}`,
)
const rarestHint = computed(() =>
  draft.value.knownRarest === 1
    ? 'Known cards still show up every round.'
    : `Known cards show up less and less, but at least 1 round in ${draft.value.knownRarest}.`,
)
const summary = computed(() => [
  `Missed cards come back ${gapText.value}.`,
  `A card counts as known after ${streakText.value}.`,
  `Known cards show up ${draft.value.knownRarest === 1 ? 'every round' : `at least ${rarestText.value}`}.`,
])

const secondaryButton =
  'inline-flex items-center justify-center gap-2 rounded-xl border border-butter-300 bg-white px-4 py-2.5 font-semibold text-stone-800 transition hover:bg-butter-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-butter-600 disabled:cursor-not-allowed disabled:opacity-50 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-100 dark:hover:bg-stone-800'
</script>

<template>
  <div class="pt-6">
    <RouterLink
      :to="{ name: 'workspace', params: { id } }"
      class="inline-flex items-center gap-1 text-sm text-stone-500 hover:text-stone-800 dark:text-stone-400 dark:hover:text-stone-100"
    >
      <ArrowLeft class="size-4" aria-hidden="true" />
      {{ workspace?.name ?? 'Back' }}
    </RouterLink>

    <div v-if="loading" class="mt-16 flex justify-center">
      <LoaderCircle class="size-6 animate-spin text-butter-600" aria-label="Loading" />
    </div>

    <div v-else-if="notFound" class="py-16 text-center">
      <h1 class="text-xl font-semibold">Not found</h1>
      <p class="mt-2 text-stone-600 dark:text-stone-400">
        It doesn't exist, or it belongs to another account.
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

    <form v-else-if="workspace" class="max-w-xl" @submit.prevent="save(false)">
      <h1 class="mt-3 text-3xl font-semibold tracking-tight">Repetition</h1>
      <p class="mt-2 text-stone-600 dark:text-stone-400">
        Set your spaced repetition preferences, the industry-standard term for flashcard algorithms.
        They decide how soon and how often cards come back while you study the decks in
        <strong class="font-semibold text-stone-800 dark:text-stone-200">{{
          workspace.name
        }}</strong>.
      </p>

      <div
        class="mt-6 space-y-7 rounded-2xl border border-butter-200 bg-white/80 p-5 sm:p-6 dark:border-stone-800 dark:bg-stone-900/70"
      >
        <RangeSlider
          v-model="draft.againGap"
          label="Missed cards come back"
          :min="REPETITION_RANGES.againGap[0]"
          :max="REPETITION_RANGES.againGap[1]"
          :value-text="gapText"
          :hint="gapHint"
          min-label="Sooner"
          max-label="Later"
        />
        <RangeSlider
          v-model="draft.knownStreak"
          label="A card counts as known after"
          :min="REPETITION_RANGES.knownStreak[0]"
          :max="REPETITION_RANGES.knownStreak[1]"
          :value-text="streakText"
          :hint="streakHint"
          min-label="Fewer right answers"
          max-label="More"
        />
        <RangeSlider
          v-model="draft.knownRarest"
          label="Known cards still show up"
          :min="REPETITION_RANGES.knownRarest[0]"
          :max="REPETITION_RANGES.knownRarest[1]"
          :value-text="rarestText"
          :hint="rarestHint"
          min-label="Every round"
          max-label="Rarely"
        />
      </div>

      <p
        v-if="saveError"
        class="mt-4 rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-700 dark:bg-rose-950/30 dark:text-rose-300"
        role="alert"
      >
        {{ saveError }}
      </p>

      <div class="mt-6 flex flex-wrap items-center gap-3">
        <button
          type="submit"
          :disabled="!changed || saving"
          class="inline-flex items-center justify-center gap-2 rounded-xl bg-butter-400 px-5 py-2.5 font-semibold text-butter-950 shadow-sm transition hover:bg-butter-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-butter-600 disabled:cursor-not-allowed disabled:bg-stone-200 disabled:text-stone-500 disabled:shadow-none dark:bg-butter-300 dark:hover:bg-butter-200 dark:disabled:bg-stone-800 dark:disabled:text-stone-500"
        >
          <LoaderCircle
            v-if="saving && !confirmingAll"
            class="size-4 animate-spin"
            aria-hidden="true"
          />
          {{ saving && !confirmingAll ? 'Saving' : 'Save' }}
        </button>
        <button type="button" :class="secondaryButton" :disabled="saving" @click="askAll">
          <Layers class="size-4" aria-hidden="true" />
          Use for all workspaces…
        </button>
        <button
          type="button"
          class="text-sm font-medium text-stone-600 underline-offset-4 hover:underline disabled:cursor-not-allowed disabled:no-underline disabled:opacity-50 dark:text-stone-400"
          :disabled="isDefault || saving"
          @click="draft = { ...DEFAULT_REPETITION }"
        >
          Reset to defaults
        </button>
      </div>

      <ConfirmDialog
        :open="confirmingAll"
        title="Use these settings for every workspace?"
        confirm-label="Use for all workspaces"
        busy-label="Saving"
        :icon="Layers"
        tone="primary"
        :busy="saving"
        :error="allError"
        @confirm="save(true)"
        @cancel="confirmingAll = false"
      >
        <p>
          All {{ plural(workspaceCount, 'workspace', 'workspaces') }} you have will use these
          settings, replacing their own:
        </p>
        <ul
          class="mt-3 list-disc space-y-1 rounded-xl bg-stone-50 py-3 pr-4 pl-8 dark:bg-stone-800/60"
        >
          <li v-for="line in summary" :key="line">{{ line }}</li>
        </ul>
        <p class="mt-3">You can still change any workspace on its own afterwards.</p>
      </ConfirmDialog>
    </form>
  </div>
</template>
