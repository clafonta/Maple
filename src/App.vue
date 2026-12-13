<script setup lang="ts">
import { RouterLink, RouterView } from 'vue-router'
import { Layers } from '@lucide/vue'
</script>

<template>
  <div class="min-h-dvh flex flex-col">
    <header class="border-b border-stone-200 bg-white">
      <div class="mx-auto flex max-w-5xl items-center gap-2 px-4 py-3 sm:px-6">
        <RouterLink to="/" class="flex items-center gap-2 font-semibold text-pink-600">
          <Layers class="size-6" aria-hidden="true" />
          <span class="text-lg tracking-tight">Mochi</span>
        </RouterLink>
      </div>
    </header>

    <main class="mx-auto w-full max-w-5xl flex-1 px-4 py-8 sm:px-6">
      <RouterView />
    </main>

    <footer class="border-t border-stone-200 py-4 text-center text-xs text-stone-500">
      Spaced repetition with FSRS · Anki import and export
    </footer>
  </div>
</template>
