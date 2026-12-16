<script setup lang="ts">
// A "more actions" button (vertical ellipsis) that opens a short menu of links and actions.
// Keyboard: Enter/Space/ArrowDown opens and focuses the first item; arrows, Home and End move
// between items; Escape closes and returns focus to the button. Clicking outside closes it.
import { nextTick, onBeforeUnmount, ref, watch, type Component } from 'vue'
import { RouterLink, type RouteLocationRaw } from 'vue-router'
import { EllipsisVertical } from '@lucide/vue'

export interface MenuItem {
  label: string
  /** A link... */
  to?: RouteLocationRaw
  /** ...or an action. */
  onSelect?: () => void
  icon?: Component
  /** Shown in red, after a divider: for actions that discard something. */
  danger?: boolean
}

const props = withDefaults(defineProps<{ items: MenuItem[]; label?: string }>(), {
  label: 'More actions',
})

const open = ref(false)
const root = ref<HTMLElement | null>(null)
const button = ref<HTMLButtonElement | null>(null)
const menu = ref<HTMLElement | null>(null)

function menuItems(): HTMLElement[] {
  return [...(menu.value?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])]
}

async function show(focus: 'first' | 'last' = 'first') {
  open.value = true
  await nextTick()
  const items = menuItems()
  ;(focus === 'first' ? items[0] : items[items.length - 1])?.focus()
}

function close(returnFocus = false) {
  open.value = false
  if (returnFocus) button.value?.focus()
}

function onButtonKey(e: KeyboardEvent) {
  if (e.key === 'ArrowDown') {
    e.preventDefault()
    void show('first')
  } else if (e.key === 'ArrowUp') {
    e.preventDefault()
    void show('last')
  }
}

function onMenuKey(e: KeyboardEvent) {
  const items = menuItems()
  const at = items.indexOf(document.activeElement as HTMLElement)
  const move: Record<string, number> = {
    ArrowDown: (at + 1) % items.length,
    ArrowUp: (at - 1 + items.length) % items.length,
    Home: 0,
    End: items.length - 1,
  }
  if (e.key in move) {
    e.preventDefault()
    items[move[e.key]!]?.focus()
  } else if (e.key === 'Escape') {
    e.preventDefault()
    close(true)
  } else if (e.key === 'Tab') {
    close()
  }
}

function select(item: MenuItem) {
  close(!item.to)
  item.onSelect?.()
}

const itemClass =
  'flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm font-medium outline-none'
const tone = (item: MenuItem) =>
  item.danger
    ? 'text-rose-700 hover:bg-rose-50 focus-visible:bg-rose-50 dark:text-rose-300 dark:hover:bg-rose-400/10 dark:focus-visible:bg-rose-400/10'
    : 'text-stone-700 hover:bg-butter-100 focus-visible:bg-butter-100 dark:text-stone-200 dark:hover:bg-stone-800 dark:focus-visible:bg-stone-800'

function onOutside(e: PointerEvent) {
  if (root.value && !root.value.contains(e.target as Node)) close()
}

watch(open, (isOpen) => {
  if (isOpen) document.addEventListener('pointerdown', onOutside)
  else document.removeEventListener('pointerdown', onOutside)
})
onBeforeUnmount(() => document.removeEventListener('pointerdown', onOutside))
</script>

<template>
  <div ref="root" class="relative">
    <button
      ref="button"
      type="button"
      class="rounded-lg p-1.5 text-stone-500 hover:bg-butter-100 hover:text-stone-800 aria-expanded:bg-butter-100 aria-expanded:text-stone-800 dark:text-stone-400 dark:hover:bg-stone-800 dark:hover:text-stone-100 dark:aria-expanded:bg-stone-800 dark:aria-expanded:text-stone-100"
      aria-haspopup="menu"
      :aria-expanded="open"
      :aria-label="props.label"
      :title="props.label"
      @click="open ? close() : show()"
      @keydown="onButtonKey"
    >
      <EllipsisVertical class="size-5" aria-hidden="true" />
    </button>
    <Transition
      enter-active-class="transition duration-100 ease-out motion-reduce:transition-none"
      enter-from-class="scale-95 opacity-0"
      leave-active-class="transition duration-75 ease-in motion-reduce:transition-none"
      leave-to-class="scale-95 opacity-0"
    >
      <div
        v-if="open"
        ref="menu"
        role="menu"
        :aria-label="props.label"
        class="absolute top-full right-0 z-20 mt-1 min-w-44 origin-top-right rounded-xl border border-stone-200 bg-white p-1 shadow-lg dark:border-stone-700 dark:bg-stone-900"
        @keydown="onMenuKey"
      >
        <template v-for="(item, i) in props.items" :key="item.label">
          <div
            v-if="item.danger && i > 0 && !props.items[i - 1]!.danger"
            role="separator"
            class="my-1 h-px bg-stone-100 dark:bg-stone-800"
          />
          <RouterLink
            v-if="item.to"
            :to="item.to"
            role="menuitem"
            tabindex="-1"
            :class="[itemClass, tone(item)]"
            @click="select(item)"
          >
            <component
              :is="item.icon"
              v-if="item.icon"
              class="size-4 opacity-70"
              aria-hidden="true"
            />
            {{ item.label }}
          </RouterLink>
          <button
            v-else
            type="button"
            role="menuitem"
            tabindex="-1"
            :class="[itemClass, tone(item)]"
            @click="select(item)"
          >
            <component
              :is="item.icon"
              v-if="item.icon"
              class="size-4 opacity-70"
              aria-hidden="true"
            />
            {{ item.label }}
          </button>
        </template>
      </div>
    </Transition>
  </div>
</template>
