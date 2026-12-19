<script setup lang="ts">
// One card as studied: the question, and with `revealed` the answer. Front/back cards show
// the answer under the question; cloze cards replace the text with the revealed version
// and show Back Extra under it. Plain text only (Vue escapes it), with line breaks kept.
import RubyText from '@/components/RubyText.vue'
import type { TextPart } from '@/lib/cards'

withDefaults(
  defineProps<{
    question: TextPart[]
    answer: TextPart[]
    cloze?: boolean
    extra?: string
    revealed?: boolean
    size?: 'sm' | 'lg'
    questionImage?: string
    answerImage?: string
  }>(),
  {
    cloze: false,
    extra: '',
    revealed: false,
    size: 'lg',
    questionImage: undefined,
    answerImage: undefined,
  },
)

const MARK: Record<NonNullable<TextPart['mark']>, string> = {
  blank:
    'rounded-md bg-butter-100 px-1.5 font-semibold text-butter-800 dark:bg-butter-400/15 dark:text-butter-200',
  reveal:
    'rounded-md bg-sky-50 px-1.5 font-semibold text-sky-700 dark:bg-sky-400/15 dark:text-sky-200',
}
</script>

<template>
  <div
    class="flex flex-col justify-center rounded-3xl border border-butter-200 bg-white text-center shadow-[0_10px_40px_-12px_rgb(212_155_11/0.25)] dark:border-stone-800 dark:bg-stone-900 dark:shadow-none"
    :class="size === 'lg' ? 'min-h-72 p-8 sm:p-12' : 'min-h-36 p-5'"
  >
    <img
      v-if="questionImage"
      :src="questionImage"
      alt=""
      class="mx-auto w-auto object-contain"
      :class="size === 'lg' ? 'mb-4 max-h-52' : 'mb-3 max-h-28'"
    />
    <p
      v-if="(cloze && revealed ? answer : question).length || !questionImage"
      class="break-words whitespace-pre-wrap text-stone-900 dark:text-stone-100"
      :class="size === 'lg' ? 'text-2xl leading-relaxed sm:text-3xl' : 'text-lg'"
    >
      <template v-if="(cloze && revealed ? answer : question).length">
        <span
          v-for="(part, i) in cloze && revealed ? answer : question"
          :key="i"
          :class="part.mark ? MARK[part.mark] : ''"
          ><RubyText :text="part.text"
        /></span>
      </template>
      <span v-else class="text-stone-300 dark:text-stone-600">(empty)</span>
    </p>
    <template v-if="revealed && (!cloze || extra || answerImage)">
      <hr
        class="mx-auto border-butter-200 dark:border-stone-700"
        :class="size === 'lg' ? 'my-6 w-2/3' : 'my-3 w-1/2'"
      />
      <img
        v-if="answerImage"
        :src="answerImage"
        alt=""
        class="mx-auto w-auto object-contain"
        :class="size === 'lg' ? 'mb-4 max-h-52' : 'mb-3 max-h-28'"
      />
      <p
        v-if="(cloze ? extra : answer.length) || !answerImage"
        class="break-words whitespace-pre-wrap text-stone-700 dark:text-stone-300"
        :class="size === 'lg' ? 'text-xl sm:text-2xl' : 'text-base'"
      >
        <template v-if="cloze"><RubyText :text="extra" /></template>
        <template v-else-if="answer.length">
          <span v-for="(part, i) in answer" :key="i"><RubyText :text="part.text" /></span>
        </template>
        <span v-else class="text-stone-300 dark:text-stone-600">(empty)</span>
      </p>
    </template>
  </div>
</template>
