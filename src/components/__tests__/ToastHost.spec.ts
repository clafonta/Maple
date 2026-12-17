import { afterEach, describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import ToastHost from '../ToastHost.vue'
import { clearToasts, useToast } from '@/lib/toast'

afterEach(clearToasts)

describe('ToastHost', () => {
  it('lists toasts in a live region, errors as alerts, each with a dismiss button', async () => {
    const w = mount(ToastHost, { global: { stubs: { TransitionGroup: false } } })
    expect(w.get('ol').attributes('aria-live')).toBe('polite')
    const toast = useToast()
    toast.success('Progress reset.')
    toast.error('Could not reset.')
    await nextTick()
    const items = w.findAll('li')
    expect(items.map((i) => [i.text(), i.attributes('role')])).toEqual([
      ['Progress reset.', 'status'],
      ['Could not reset.', 'alert'],
    ])
    await items[0]!.get('button[aria-label="Dismiss"]').trigger('click')
    expect(toast.toasts.map((t) => t.message)).toEqual(['Could not reset.'])
    w.unmount()
  })
})
