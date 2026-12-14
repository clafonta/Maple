<script setup lang="ts">
import { computed, nextTick, onMounted, ref } from 'vue'
import { LoaderCircle } from '@lucide/vue'

const props = defineProps<{
  submitLabel: string
  initialName?: string
  initialDescription?: string
  /** Shown only when editing: decks are created with the default of 20. */
  initialNewPerDay?: number
  busy?: boolean
  error?: string
}>()

const emit = defineEmits<{
  submit: [fields: { name: string; description: string; newPerDay?: number }]
  cancel: []
}>()

const name = ref(props.initialName ?? '')
const description = ref(props.initialDescription ?? '')
const newPerDay = ref<number | ''>(props.initialNewPerDay ?? 20)
const newPerDayValid = computed(
  () =>
    props.initialNewPerDay === undefined ||
    (typeof newPerDay.value === 'number' &&
      Number.isInteger(newPerDay.value) &&
      newPerDay.value >= 0 &&
      newPerDay.value <= 9999),
)
const nameField = ref<HTMLInputElement>()

onMounted(async () => {
  await nextTick()
  nameField.value?.focus()
  nameField.value?.select()
})

function submit() {
  if (!name.value.trim() || !newPerDayValid.value) return
  emit('submit', {
    name: name.value.trim(),
    description: description.value.trim(),
    ...(props.initialNewPerDay !== undefined ? { newPerDay: newPerDay.value as number } : {}),
  })
}

const field =
  'w-full rounded-xl border border-stone-200 bg-white px-4 py-2.5 text-stone-900 outline-none transition placeholder:text-stone-400 focus:border-butter-500 focus:ring-4 focus:ring-butter-200 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-100 dark:placeholder:text-stone-500 dark:focus:border-butter-400 dark:focus:ring-butter-400/20'
</script>

<template>
  <form novalidate @submit.prevent="submit" @keydown.esc="emit('cancel')">
    <label for="deck-name" class="block text-sm font-medium">Name</label>
    <input
      id="deck-name"
      ref="nameField"
      v-model="name"
      type="text"
      maxlength="100"
      autocomplete="off"
      placeholder="Irregular verbs"
      :class="[field, 'mt-1.5']"
      :aria-invalid="!!error"
    />

    <label for="deck-description" class="mt-4 block text-sm font-medium">
      Description <span class="font-normal text-stone-400 dark:text-stone-500">(optional)</span>
    </label>
    <textarea
      id="deck-description"
      v-model="description"
      rows="2"
      maxlength="280"
      placeholder="What this deck covers"
      :class="[field, 'mt-1.5 resize-none']"
    />

    <template v-if="initialNewPerDay !== undefined">
      <label for="deck-new-per-day" class="mt-4 block text-sm font-medium">
        New cards per day
      </label>
      <div class="mt-1.5 flex items-center gap-3">
        <input
          id="deck-new-per-day"
          v-model.number="newPerDay"
          type="number"
          inputmode="numeric"
          min="0"
          max="9999"
          step="1"
          :class="[field, 'w-28']"
          :aria-invalid="!newPerDayValid"
          aria-describedby="deck-new-per-day-hint"
        />
        <p id="deck-new-per-day-hint" class="text-xs text-stone-500 dark:text-stone-400">
          How many cards you haven't seen before come up each day. Reviews of cards you've started
          aren't limited. 0 pauses new cards.
        </p>
      </div>
      <p
        v-if="!newPerDayValid"
        class="mt-1.5 text-sm text-rose-600 dark:text-rose-400"
        role="alert"
      >
        Use a whole number from 0 to 9,999.
      </p>
    </template>

    <p v-if="error" class="mt-3 text-sm font-medium text-rose-600 dark:text-rose-400" role="alert">
      {{ error }}
    </p>

    <div class="mt-5 flex flex-wrap gap-2">
      <button
        type="submit"
        class="inline-flex items-center justify-center gap-2 rounded-xl bg-butter-400 px-4 py-2.5 font-semibold text-butter-950 shadow-sm transition hover:bg-butter-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-butter-600 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-butter-300 dark:hover:bg-butter-200"
        :disabled="busy || !name.trim() || !newPerDayValid"
      >
        <LoaderCircle v-if="busy" class="size-5 animate-spin" aria-hidden="true" />
        {{ submitLabel }}
      </button>
      <button
        type="button"
        class="rounded-xl px-4 py-2.5 text-sm font-medium text-stone-600 hover:bg-butter-100 dark:text-stone-300 dark:hover:bg-stone-800"
        @click="emit('cancel')"
      >
        Cancel
      </button>
    </div>
  </form>
</template>
