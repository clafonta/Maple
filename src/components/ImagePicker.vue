<script setup lang="ts">
// One optional image for a card side: add, replace or remove it. A picked file is shrunk in
// the browser (lib/images), uploaded at once and checked by the API for content Mochi doesn't
// allow; the note keeps it when saved. v-model is the
// image id; `src` shows the current image (a link from the API, or the picked file).
import { onBeforeUnmount, ref } from 'vue'
import { ImagePlus, LoaderCircle, RefreshCw, X } from '@lucide/vue'
import { checkImage, createImageUpload, errorMessage, uploadImage } from '@/lib/api'
import { authed } from '@/lib/auth'
import { ImageError, prepareImage } from '@/lib/images'

const props = defineProps<{ workspaceId: string; label: string }>()
const id = defineModel<string | null>({ required: true })
const src = defineModel<string | null>('src', { required: true })
const emit = defineEmits<{ busy: [boolean] }>()

const input = ref<HTMLInputElement>()
const uploading = ref(false)
const error = ref('')
let objectUrl: string | null = null

function setPreview(url: string | null) {
  if (objectUrl) URL.revokeObjectURL(objectUrl)
  objectUrl = url?.startsWith('blob:') ? url : null
  src.value = url
}
onBeforeUnmount(() => objectUrl && URL.revokeObjectURL(objectUrl))

async function onPick(e: Event) {
  const file = (e.target as HTMLInputElement).files?.[0]
  ;(e.target as HTMLInputElement).value = '' // picking the same file again still works
  if (!file) return
  error.value = ''
  uploading.value = true
  emit('busy', true)
  try {
    const { blob, type } = await prepareImage(file)
    const { upload } = await authed((t) => createImageUpload(t, props.workspaceId, type))
    await uploadImage(upload, blob)
    await authed((t) => checkImage(t, props.workspaceId, upload.id))
    id.value = upload.id
    setPreview(URL.createObjectURL(blob))
  } catch (err) {
    error.value = err instanceof ImageError ? err.message : errorMessage(err)
  } finally {
    uploading.value = false
    emit('busy', false)
  }
}

function remove() {
  id.value = null
  setPreview(null)
  error.value = ''
}

const button =
  'inline-flex items-center gap-1.5 rounded-lg border border-butter-300 bg-white px-2.5 py-1.5 text-sm font-medium text-stone-700 transition hover:bg-butter-50 disabled:opacity-60 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-200 dark:hover:bg-stone-800'
</script>

<template>
  <div class="mt-2">
    <input
      ref="input"
      type="file"
      accept="image/*"
      class="sr-only"
      tabindex="-1"
      aria-hidden="true"
      @change="onPick"
    />
    <div v-if="src && id" class="flex items-center gap-3">
      <img
        :src="src"
        :alt="`${label} image`"
        class="size-20 rounded-xl border border-stone-200 bg-stone-50 object-contain p-1 dark:border-stone-700 dark:bg-stone-800"
      />
      <div class="flex flex-wrap gap-2">
        <button type="button" :class="button" :disabled="uploading" @click="input?.click()">
          <LoaderCircle v-if="uploading" class="size-4 animate-spin" aria-hidden="true" />
          <RefreshCw v-else class="size-4" aria-hidden="true" />
          Replace
        </button>
        <button type="button" :class="button" :disabled="uploading" @click="remove">
          <X class="size-4" aria-hidden="true" /> Remove
        </button>
      </div>
    </div>
    <button v-else type="button" :class="button" :disabled="uploading" @click="input?.click()">
      <LoaderCircle v-if="uploading" class="size-4 animate-spin" aria-hidden="true" />
      <ImagePlus v-else class="size-4" aria-hidden="true" />
      {{ uploading ? 'Adding image' : `Add ${label.toLowerCase()} image` }}
    </button>
    <p v-if="error" class="mt-1.5 text-sm text-rose-600 dark:text-rose-400" role="alert">
      {{ error }}
    </p>
  </div>
</template>
