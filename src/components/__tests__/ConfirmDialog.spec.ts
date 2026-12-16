import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { mount, type VueWrapper } from '@vue/test-utils'
import { nextTick } from 'vue'
import ConfirmDialog from '../ConfirmDialog.vue'

// jsdom has <dialog> without showModal/close; enough of them to test the component.
beforeAll(() => {
  const proto = HTMLDialogElement.prototype
  proto.showModal ??= function (this: HTMLDialogElement) {
    this.setAttribute('open', '')
  }
  proto.close ??= function (this: HTMLDialogElement) {
    this.removeAttribute('open')
  }
})

let wrapper: VueWrapper | null = null
afterEach(() => wrapper?.unmount())

function mountDialog(props: Record<string, unknown> = {}) {
  wrapper = mount(ConfirmDialog, {
    props: { open: false, title: 'Reset this deck?', confirmLabel: 'Reset deck', ...props },
    slots: { default: 'Every card starts fresh.' },
    attachTo: document.body,
  })
  return wrapper
}

describe('ConfirmDialog', () => {
  it('opens as a modal with Cancel focused, and reports confirm and cancel', async () => {
    const w = mountDialog()
    const dialog = w.get('dialog').element as HTMLDialogElement
    expect(dialog.open).toBe(false)

    await w.setProps({ open: true })
    await nextTick()
    expect(dialog.open).toBe(true)
    expect(w.text()).toContain('Every card starts fresh.')
    expect(document.activeElement?.textContent?.trim()).toBe('Cancel')

    const [cancel, confirm] = w.findAll('button')
    await confirm!.trigger('click')
    expect(w.emitted('confirm')).toHaveLength(1)
    await cancel!.trigger('click')
    expect(w.emitted('cancel')).toHaveLength(1)

    // Escape fires "cancel" on the dialog; it becomes a cancel event for the parent.
    dialog.dispatchEvent(new Event('cancel', { cancelable: true }))
    expect(w.emitted('cancel')).toHaveLength(2)

    await w.setProps({ open: false })
    await nextTick()
    expect(dialog.open).toBe(false)
  })

  it("can't be cancelled while busy", async () => {
    const w = mountDialog({ open: true, busy: true, busyLabel: 'Resetting' })
    await nextTick()
    expect(w.text()).toContain('Resetting')
    dialog(w).dispatchEvent(new Event('cancel', { cancelable: true }))
    await w.findAll('button')[0]!.trigger('click')
    expect(w.emitted('cancel')).toBeUndefined()
  })
})

const dialog = (w: VueWrapper) => w.get('dialog').element as HTMLDialogElement
