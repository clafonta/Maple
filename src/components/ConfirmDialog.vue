<script setup lang="ts">
// A modal that asks the user to confirm something they can't take back. Built on <dialog>
// with showModal(), so focus stays inside, the page behind is inert, and Escape cancels.
// Cancel has focus first, so a stray Enter doesn't confirm. While busy it can't be closed.
import { nextTick, ref, useId, watch, type Component } from 'vue'
import { LoaderCircle } from '@lucide/vue'

const props = withDefaults(
  defineProps<{
    open: boolean
    title: string
    confirmLabel: string
    busyLabel?: string
    icon?: Component
    busy?: boolean
    error?: string
    /** danger (red) for things that can't be undone, like deleting; primary (yellow) otherwise. */
    tone?: 'danger' | 'primary'
  }>(),
  { busyLabel: 'Working', icon: undefined, error: '', tone: 'danger' },
)
const emit = defineEmits<{ confirm: []; cancel: [] }>()

/** Unique per dialog, so two on one page don't share ids. */
const uid = useId()
const dialog = ref<HTMLDialogElement | null>(null)
const cancelButton = ref<HTMLButtonElement | null>(null)

watch(
  () => props.open,
  async (open) => {
    await nextTick()
    const d = dialog.value
    if (!d) return
    if (open && !d.open) {
      d.showModal()
      cancelButton.value?.focus()
    } else if (!open && d.open) d.close()
  },
  { immediate: true },
)

function cancel() {
  if (!props.busy) emit('cancel')
}

/** Escape: the browser would close the dialog itself; let the parent decide instead. */
function onCancelEvent(e: Event) {
  e.preventDefault()
  cancel()
}

/** A click on the dimmed backdrop lands on the <dialog> itself. */
function onClick(e: MouseEvent) {
  if (e.target === dialog.value) cancel()
}
</script>

<template>
  <dialog
    ref="dialog"
    class="m-auto w-[calc(100%-2rem)] max-w-sm rounded-3xl border border-stone-200 bg-white p-0 text-stone-900 shadow-2xl backdrop:bg-stone-950/40 backdrop:backdrop-blur-[2px] dark:border-stone-700 dark:bg-stone-900 dark:text-stone-100 dark:backdrop:bg-black/60"
    :aria-labelledby="`${uid}-title`"
    :aria-describedby="`${uid}-body`"
    @cancel="onCancelEvent"
    @click="onClick"
  >
    <div v-if="open" class="p-6">
      <span
        v-if="icon"
        class="mb-4 flex size-12 items-center justify-center rounded-2xl"
        :class="
          props.tone === 'danger'
            ? 'bg-rose-50 text-rose-600 dark:bg-rose-400/10 dark:text-rose-300'
            : 'bg-butter-100 text-butter-700 dark:bg-butter-400/10 dark:text-butter-300'
        "
      >
        <component :is="icon" class="size-6" aria-hidden="true" />
      </span>
      <h2 :id="`${uid}-title`" class="text-lg font-semibold">{{ title }}</h2>
      <div :id="`${uid}-body`" class="mt-2 text-sm text-stone-600 dark:text-stone-300">
        <slot />
      </div>
      <p
        v-if="error"
        class="mt-3 text-sm font-medium text-rose-600 dark:text-rose-400"
        role="alert"
      >
        {{ error }}
      </p>
      <div class="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <button
          ref="cancelButton"
          type="button"
          :disabled="busy"
          class="rounded-xl px-4 py-2.5 font-semibold text-stone-700 hover:bg-stone-100 disabled:opacity-50 dark:text-stone-200 dark:hover:bg-stone-800"
          @click="cancel"
        >
          Cancel
        </button>
        <button
          type="button"
          :disabled="busy"
          class="inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 font-semibold shadow-sm disabled:opacity-70"
          :class="
            props.tone === 'danger'
              ? 'bg-rose-600 text-white hover:bg-rose-500 dark:bg-rose-500 dark:hover:bg-rose-400'
              : 'bg-butter-400 text-butter-950 hover:bg-butter-300 dark:bg-butter-300 dark:hover:bg-butter-200'
          "
          @click="emit('confirm')"
        >
          <LoaderCircle v-if="busy" class="size-5 animate-spin" aria-hidden="true" />
          {{ busy ? busyLabel : confirmLabel }}
        </button>
      </div>
    </div>
  </dialog>
</template>
