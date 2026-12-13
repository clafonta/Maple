<script setup lang="ts">
import { RouterLink, RouterView } from 'vue-router'
import ThemeToggle from '@/components/ThemeToggle.vue'
</script>

<template>
  <div class="flex min-h-dvh flex-col">
    <header>
      <div class="mx-auto flex max-w-5xl items-center gap-2 px-4 py-4 sm:px-6">
        <RouterLink
          to="/"
          class="flex items-center gap-2.5 rounded-xl font-semibold text-stone-800 dark:text-stone-100"
          aria-label="Mochi home"
        >
          <img src="/brand/mochi-icon.svg" alt="" class="size-9 dark:hidden" />
          <img src="/brand/mochi-icon-dark.svg" alt="" class="hidden size-9 dark:block" />
          <span class="text-xl tracking-tight">Mochi</span>
        </RouterLink>
        <div class="ml-auto">
          <ThemeToggle />
        </div>
      </div>
    </header>

    <main class="mx-auto w-full max-w-5xl flex-1 px-4 pb-16 sm:px-6">
      <RouterView />
    </main>

    <footer class="border-t border-butter-100 dark:border-stone-800/80">
      <div
        class="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-2 px-4 py-5 text-xs text-stone-500 sm:px-6 dark:text-stone-400"
      >
        <p>Mochi · Make it stick</p>
        <RouterLink to="/status" class="hover:text-stone-800 dark:hover:text-stone-100"
          >System status</RouterLink
        >
      </div>
    </footer>
  </div>
</template>
