<script setup lang="ts">
// The frame for the Privacy and Terms pages: a title, the date they last changed, and
// readable text (headings, paragraphs and lists are styled here, not in each page).
defineProps<{ title: string; updated: string }>()
</script>

<template>
  <article
    class="mx-auto max-w-2xl pt-6 pb-8 text-stone-700 sm:pt-10 dark:text-stone-300 [&_a]:font-medium [&_a]:text-butter-800 [&_a]:underline [&_a]:underline-offset-2 dark:[&_a]:text-butter-200 [&_h2]:mt-8 [&_h2]:text-lg [&_h2]:font-semibold [&_h2]:text-stone-900 dark:[&_h2]:text-stone-100 [&_li]:mt-1.5 [&_p]:mt-3 [&_ul]:mt-3 [&_ul]:list-disc [&_ul]:space-y-1 [&_ul]:pl-5"
  >
    <h1 class="text-3xl font-semibold tracking-tight text-stone-900 dark:text-stone-100">
      {{ title }}
    </h1>
    <p class="!mt-2 text-sm text-stone-500 dark:text-stone-400">Last updated {{ updated }}</p>
    <slot />
  </article>
</template>
