<script setup lang="ts">
// Where toasts appear: bottom center, above the phone's home bar, over everything else.
// The list is a polite live region that's always on the page, so screen readers announce
// each new toast; errors are announced at once (role="alert").
import { CircleAlert, CircleCheck, Info, X } from '@lucide/vue'
import { useToast, type ToastTone } from '@/lib/toast'

const { toasts, dismiss, pause, resume } = useToast()

const ICON = { success: CircleCheck, error: CircleAlert, info: Info }
const TONE: Record<ToastTone, string> = {
  success: 'text-emerald-500 dark:text-emerald-400',
  error: 'text-rose-500 dark:text-rose-400',
  info: 'text-sky-500 dark:text-sky-400',
}
</script>

<template>
  <section
    aria-label="Notifications"
    class="pointer-events-none fixed inset-x-0 bottom-[max(1rem,env(safe-area-inset-bottom))] z-50 flex justify-center px-4"
  >
    <TransitionGroup
      tag="ol"
      aria-live="polite"
      class="flex w-full max-w-sm flex-col gap-2"
      enter-active-class="transition duration-200 ease-out motion-reduce:transition-none"
      enter-from-class="translate-y-3 opacity-0"
      leave-active-class="transition duration-150 ease-in motion-reduce:transition-none"
      leave-to-class="opacity-0"
    >
      <li
        v-for="toast in toasts"
        :key="toast.id"
        :role="toast.tone === 'error' ? 'alert' : 'status'"
        class="pointer-events-auto flex items-start gap-3 rounded-2xl bg-stone-900 px-4 py-3 text-sm text-white shadow-lg ring-1 ring-black/5 dark:bg-stone-100 dark:text-stone-900"
        @mouseenter="pause(toast.id)"
        @mouseleave="resume(toast.id)"
        @focusin="pause(toast.id)"
        @focusout="resume(toast.id)"
      >
        <component
          :is="ICON[toast.tone]"
          class="mt-0.5 size-5 shrink-0"
          :class="TONE[toast.tone]"
          aria-hidden="true"
        />
        <p class="min-w-0 flex-1 py-0.5">{{ toast.message }}</p>
        <button
          type="button"
          class="-m-1 shrink-0 rounded-lg p-1 text-stone-400 hover:bg-white/10 hover:text-white dark:text-stone-500 dark:hover:bg-black/5 dark:hover:text-stone-900"
          aria-label="Dismiss"
          @click="dismiss(toast.id)"
        >
          <X class="size-4" aria-hidden="true" />
        </button>
      </li>
    </TransitionGroup>
  </section>
</template>
