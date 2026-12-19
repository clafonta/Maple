<script setup lang="ts">
// Card text with Japanese readings (食[た]べる) shown over their kanji; see lib/furigana.
import { computed } from 'vue'
import { rubyParts } from '@/lib/furigana'

const props = defineProps<{ text: string }>()
const parts = computed(() => rubyParts(props.text))
</script>

<!-- One line: the parent keeps whitespace (whitespace-pre-wrap) -->
<!-- prettier-ignore -->
<template><template v-for="(p, i) in parts" :key="i"><ruby v-if="p.ruby">{{ p.text }}<rp>(</rp><rt>{{ p.ruby }}</rt><rp>)</rp></ruby><template v-else>{{ p.text }}</template></template></template>
