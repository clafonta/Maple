import { afterEach, describe, expect, it } from 'vitest'
import { mount, type VueWrapper } from '@vue/test-utils'
import { nextTick } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import OverflowMenu from '../OverflowMenu.vue'

const router = createRouter({
  history: createMemoryHistory(),
  routes: [
    { path: '/', component: { template: '<div />' } },
    { path: '/import', name: 'import', component: { template: '<div />' } },
    { path: '/export', name: 'export', component: { template: '<div />' } },
  ],
})

let wrapper: VueWrapper | null = null
afterEach(() => wrapper?.unmount())

async function mountMenu() {
  wrapper = mount(OverflowMenu, {
    props: {
      label: 'More deck actions',
      items: [
        { label: 'Import cards', to: { name: 'import' } },
        { label: 'Export cards', to: { name: 'export' } },
      ],
    },
    global: { plugins: [router] },
    attachTo: document.body,
  })
  await router.isReady()
  return wrapper
}

const items = () => [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')]

describe('OverflowMenu', () => {
  it('opens on click with the items, focusing the first, and closes on a second click', async () => {
    const w = await mountMenu()
    const button = w.get('button[aria-haspopup="menu"]')
    expect(button.attributes('aria-label')).toBe('More deck actions')
    expect(button.attributes('aria-expanded')).toBe('false')
    expect(items()).toHaveLength(0)

    await button.trigger('click')
    await nextTick()
    expect(button.attributes('aria-expanded')).toBe('true')
    expect(items().map((i) => i.textContent?.trim())).toEqual(['Import cards', 'Export cards'])
    expect(items()[0]!.getAttribute('href')).toBe('/import')
    expect(document.activeElement).toBe(items()[0])

    await button.trigger('click')
    expect(button.attributes('aria-expanded')).toBe('false')
  })

  it('moves with the arrow keys and closes on Escape, back on the button', async () => {
    const w = await mountMenu()
    const button = w.get('button')
    await button.trigger('keydown', { key: 'ArrowUp' })
    await nextTick()
    expect(document.activeElement).toBe(items()[1]) // ArrowUp opens on the last item
    const menu = w.get('[role="menu"]')
    await menu.trigger('keydown', { key: 'ArrowDown' })
    expect(document.activeElement).toBe(items()[0]) // wraps around
    await menu.trigger('keydown', { key: 'End' })
    expect(document.activeElement).toBe(items()[1])
    await menu.trigger('keydown', { key: 'Escape' })
    expect(button.attributes('aria-expanded')).toBe('false')
    expect(document.activeElement).toBe(button.element)
  })

  it('closes when clicking outside or choosing an item', async () => {
    const w = await mountMenu()
    const button = w.get('button')
    await button.trigger('click')
    await nextTick()
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    await nextTick()
    expect(button.attributes('aria-expanded')).toBe('false')

    await button.trigger('click')
    await nextTick()
    items()[1]!.click()
    await nextTick()
    expect(button.attributes('aria-expanded')).toBe('false')
  })
})

describe('OverflowMenu actions', () => {
  it('runs an action item, after a divider when it is a danger item', async () => {
    let ran = 0
    wrapper = mount(OverflowMenu, {
      props: {
        items: [
          { label: 'Import cards', to: { name: 'import' } },
          { label: 'Reset progress', onSelect: () => ran++, danger: true },
        ],
      },
      global: { plugins: [router] },
      attachTo: document.body,
    })
    await router.isReady()
    const button = wrapper.get('button[aria-haspopup="menu"]')
    await button.trigger('click')
    await nextTick()
    expect(document.querySelectorAll('[role="separator"]')).toHaveLength(1)
    const reset = items()[1]!
    expect(reset.tagName).toBe('BUTTON')
    reset.click()
    await nextTick()
    expect(ran).toBe(1)
    expect(button.attributes('aria-expanded')).toBe('false')
  })
})
