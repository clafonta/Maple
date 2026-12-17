import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearToasts, DURATION, MAX_TOASTS, useToast } from '../toast'

beforeEach(() => vi.useFakeTimers())
afterEach(() => {
  clearToasts()
  vi.useRealTimers()
})

describe('toasts', () => {
  it('shows a toast and removes it after its time', () => {
    const toast = useToast()
    toast.success('Saved.')
    expect(toast.toasts.map((t) => [t.message, t.tone])).toEqual([['Saved.', 'success']])
    vi.advanceTimersByTime(DURATION.success - 1)
    expect(toast.toasts).toHaveLength(1)
    vi.advanceTimersByTime(1)
    expect(toast.toasts).toHaveLength(0)
  })

  it('keeps errors longer, and can be dismissed early', () => {
    const toast = useToast()
    const id = toast.error('Something went wrong.')
    vi.advanceTimersByTime(DURATION.success)
    expect(toast.toasts).toHaveLength(1)
    toast.dismiss(id)
    expect(toast.toasts).toHaveLength(0)
  })

  it('pauses while being read, then gets its full time again', () => {
    const toast = useToast()
    const id = toast.info('Heads up.')
    vi.advanceTimersByTime(3000)
    toast.pause(id)
    vi.advanceTimersByTime(60_000)
    expect(toast.toasts).toHaveLength(1)
    toast.resume(id)
    vi.advanceTimersByTime(DURATION.info)
    expect(toast.toasts).toHaveLength(0)
  })

  it(`shows at most ${MAX_TOASTS}, dropping the oldest`, () => {
    const toast = useToast()
    for (const n of [1, 2, 3, 4]) toast.info(`Toast ${n}`)
    expect(toast.toasts.map((t) => t.message)).toEqual(['Toast 2', 'Toast 3', 'Toast 4'])
  })
})
