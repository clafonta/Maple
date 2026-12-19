<script setup lang="ts">
import { watch } from 'vue'
import { RouterLink, RouterView, useRoute, useRouter } from 'vue-router'
import { LayoutGrid, Library, Settings } from '@lucide/vue'
import ToastHost from '@/components/ToastHost.vue'
import { useAuth } from '@/lib/auth'

const { state } = useAuth()
const route = useRoute()
const router = useRouter()

// Signed out here or in another tab: leave pages that need an account.
watch(
  () => state.status,
  (status) => {
    if (status === 'signed-out' && route.meta.requiresAuth) router.replace({ name: 'home' })
  },
)
</script>

<template>
  <!-- Study is full screen: no header or footer -->
  <RouterView v-if="route.meta.immersive" />
  <div v-else class="flex min-h-dvh flex-col">
    <header>
      <div class="mx-auto flex max-w-5xl items-center gap-2 px-4 py-4 sm:px-6">
        <RouterLink
          to="/"
          class="flex items-center gap-2.5 rounded-xl font-semibold text-stone-800 dark:text-stone-100"
          aria-label="Maple home"
        >
          <img src="/brand/maple-icon.svg" alt="" class="size-9 dark:hidden" />
          <img src="/brand/maple-icon-dark.svg" alt="" class="hidden size-9 dark:block" />
          <span class="text-xl tracking-tight">Maple</span>
        </RouterLink>
        <nav class="ml-auto flex items-center gap-1" aria-label="Main">
          <RouterLink
            v-if="state.status === 'signed-in' || state.status === 'device'"
            to="/workspaces"
            class="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-medium text-stone-600 transition hover:bg-butter-100 hover:text-stone-900 dark:text-stone-300 dark:hover:bg-stone-800 dark:hover:text-stone-100"
            active-class="bg-butter-100 text-stone-900 dark:bg-stone-800 dark:text-stone-100"
          >
            <LayoutGrid class="size-4" aria-hidden="true" /> Workspaces
          </RouterLink>
          <RouterLink
            to="/library"
            class="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-medium text-stone-600 transition hover:bg-butter-100 hover:text-stone-900 dark:text-stone-300 dark:hover:bg-stone-800 dark:hover:text-stone-100"
            active-class="bg-butter-100 text-stone-900 dark:bg-stone-800 dark:text-stone-100"
          >
            <Library class="size-4" aria-hidden="true" /> Library
          </RouterLink>
          <RouterLink
            to="/settings"
            class="inline-flex size-9 items-center justify-center rounded-full text-stone-500 transition hover:bg-butter-100 hover:text-stone-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-butter-500 dark:text-stone-400 dark:hover:bg-stone-800 dark:hover:text-stone-100"
            active-class="bg-butter-100 text-stone-900 dark:bg-stone-800 dark:text-stone-100"
            aria-label="Settings"
            title="Settings"
          >
            <Settings class="size-[18px]" aria-hidden="true" />
          </RouterLink>
        </nav>
      </div>
    </header>

    <main class="mx-auto w-full max-w-5xl flex-1 px-4 pb-16 sm:px-6">
      <RouterView />
    </main>

    <footer class="border-t border-butter-100 dark:border-stone-800/80">
      <div
        class="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-2 px-4 py-5 text-xs text-stone-500 sm:px-6 dark:text-stone-400"
      >
        <p>Maple · Make it stick</p>
        <nav class="flex flex-wrap gap-x-4 gap-y-1" aria-label="Footer">
          <RouterLink to="/privacy" class="hover:text-stone-800 dark:hover:text-stone-100"
            >Privacy</RouterLink
          >
          <RouterLink to="/terms" class="hover:text-stone-800 dark:hover:text-stone-100"
            >Terms</RouterLink
          >
          <RouterLink to="/status" class="hover:text-stone-800 dark:hover:text-stone-100"
            >System status</RouterLink
          >
        </nav>
      </div>
    </footer>
  </div>
  <!-- Toasts, on every page (Study included) -->
  <ToastHost />
</template>
