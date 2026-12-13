<script setup lang="ts">
import { RouterLink } from 'vue-router'
import { SearchX } from '@lucide/vue'
</script>

<template>
  <div class="py-16 text-center">
    <SearchX class="mx-auto size-10 text-stone-400" aria-hidden="true" />
    <h1 class="mt-4 text-xl font-semibold">Page not found</h1>
    <RouterLink
      to="/"
      class="mt-4 inline-block font-medium text-butter-700 underline-offset-4 hover:underline dark:text-butter-300"
      >Back to home</RouterLink
    >
  </div>
</template>
