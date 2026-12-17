// Toasts: short messages that confirm something happened, then go away on their own.
// Any page calls useToast().success('...'); ToastHost (mounted once in App.vue) shows them,
// so a toast survives moving to another page. A toast pauses while it's hovered or has
// focus, so there's time to read it, and has a button to close it early.
import { reactive, readonly } from 'vue'

export type ToastTone = 'success' | 'error' | 'info'

export interface Toast {
  id: number
  message: string
  tone: ToastTone
}

/** How long a toast stays, in milliseconds: errors a little longer. */
export const DURATION: Record<ToastTone, number> = { success: 4000, info: 4000, error: 7000 }
/** At most this many at once; a new one pushes out the oldest. */
export const MAX_TOASTS = 3

const state = reactive({ toasts: [] as Toast[] })
const timers = new Map<number, ReturnType<typeof setTimeout>>()
let nextId = 1

function startTimer(toast: Toast) {
  clearTimeout(timers.get(toast.id))
  timers.set(
    toast.id,
    setTimeout(() => dismiss(toast.id), DURATION[toast.tone]),
  )
}

export function dismiss(id: number) {
  clearTimeout(timers.get(id))
  timers.delete(id)
  const at = state.toasts.findIndex((t) => t.id === id)
  if (at !== -1) state.toasts.splice(at, 1)
}

export function show(message: string, tone: ToastTone = 'info'): number {
  const toast: Toast = { id: nextId++, message, tone }
  state.toasts.push(toast)
  while (state.toasts.length > MAX_TOASTS) dismiss(state.toasts[0]!.id)
  startTimer(toast)
  return toast.id
}

/** Stop the clock while the toast is being read (hover or focus). */
export function pause(id: number) {
  clearTimeout(timers.get(id))
  timers.delete(id)
}

/** Start it again, with the full time. */
export function resume(id: number) {
  const toast = state.toasts.find((t) => t.id === id)
  if (toast) startTimer(toast)
}

/** Remove every toast (tests, and signing out). */
export function clearToasts() {
  while (state.toasts.length) dismiss(state.toasts[0]!.id)
}

export function useToast() {
  return {
    toasts: readonly(state.toasts),
    show,
    success: (message: string) => show(message, 'success'),
    error: (message: string) => show(message, 'error'),
    info: (message: string) => show(message, 'info'),
    dismiss,
    pause,
    resume,
  }
}
