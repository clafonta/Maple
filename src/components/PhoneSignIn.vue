<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { ArrowLeft, ArrowRight, LoaderCircle, MessageSquareText } from '@lucide/vue'
import { authStart, authVerify, errorMessage, type StartResult } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { displayPhone, formatUSPhone, toE164 } from '@/lib/phone'

const RESEND_SECONDS = 30

/** Put the cursor in the phone field right away (the form was asked for). */
const props = defineProps<{ autofocus?: boolean }>()

const { completeSignIn } = useAuth()

const step = ref<'phone' | 'code'>('phone')
const phoneInput = ref('')
const code = ref('')
const pending = ref<StartResult | null>(null)
const busy = ref(false)
const error = ref('')
const resendIn = ref(0)
const codeField = ref<HTMLInputElement>()
const phoneField = ref<HTMLInputElement>()

let timer: ReturnType<typeof setInterval> | undefined

const phoneE164 = computed(() => toE164(phoneInput.value))
const codeReady = computed(() => /^\d{6,8}$/.test(code.value))

function onPhoneInput(e: Event) {
  phoneInput.value = formatUSPhone((e.target as HTMLInputElement).value)
  error.value = ''
}

function onCodeInput(e: Event) {
  code.value = (e.target as HTMLInputElement).value.replace(/\D/g, '').slice(0, 8)
  error.value = ''
}

function startResendTimer() {
  clearInterval(timer)
  resendIn.value = RESEND_SECONDS
  timer = setInterval(() => {
    resendIn.value -= 1
    if (resendIn.value <= 0) clearInterval(timer)
  }, 1000)
}

async function sendCode() {
  if (!phoneE164.value) {
    error.value = 'Enter a 10-digit US phone number.'
    return
  }
  busy.value = true
  error.value = ''
  try {
    pending.value = await authStart(phoneE164.value)
    code.value = ''
    step.value = 'code'
    startResendTimer()
    await nextTick()
    codeField.value?.focus()
  } catch (err) {
    error.value = errorMessage(err)
  } finally {
    busy.value = false
  }
}

async function verify() {
  if (!pending.value || !codeReady.value) return
  busy.value = true
  error.value = ''
  try {
    completeSignIn(await authVerify(pending.value, code.value))
  } catch (err) {
    error.value = errorMessage(err)
    code.value = ''
    codeField.value?.focus()
  } finally {
    busy.value = false
  }
}

async function changeNumber() {
  step.value = 'phone'
  pending.value = null
  code.value = ''
  error.value = ''
  clearInterval(timer)
  await nextTick()
  phoneField.value?.focus()
}

onMounted(() => {
  if (props.autofocus) phoneField.value?.focus()
})
onBeforeUnmount(() => clearInterval(timer))

const field =
  'w-full rounded-xl border border-stone-200 bg-white px-4 py-3 text-lg text-stone-900 shadow-xs outline-none transition placeholder:text-stone-400 focus:border-butter-500 focus:ring-4 focus:ring-butter-200 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-100 dark:placeholder:text-stone-500 dark:focus:border-butter-400 dark:focus:ring-butter-400/20'
const primary =
  'inline-flex w-full items-center justify-center gap-2 rounded-xl bg-butter-400 px-4 py-3 font-semibold text-butter-950 shadow-sm transition hover:bg-butter-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-butter-600 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-butter-300 dark:hover:bg-butter-200'
</script>

<template>
  <section
    class="rounded-3xl border border-butter-200 bg-white/80 p-6 shadow-[0_10px_40px_-12px_rgb(212_155_11/0.25)] backdrop-blur sm:p-8 dark:border-stone-800 dark:bg-stone-900/80 dark:shadow-none"
    aria-labelledby="signin-title"
  >
    <form v-if="step === 'phone'" novalidate @submit.prevent="sendCode">
      <h2 id="signin-title" class="text-xl font-semibold tracking-tight">Sign in</h2>
      <p class="mt-1 text-sm text-stone-500 dark:text-stone-400">
        Sign in or create an account with your phone number. No password needed.
      </p>

      <label for="phone" class="mt-6 block text-sm font-medium">Phone number</label>
      <div class="relative mt-2">
        <span
          class="pointer-events-none absolute inset-y-0 left-4 flex items-center text-lg text-stone-400 dark:text-stone-500"
          aria-hidden="true"
          >+1</span
        >
        <input
          id="phone"
          ref="phoneField"
          :value="phoneInput"
          type="tel"
          inputmode="tel"
          autocomplete="tel-national"
          placeholder="(555) 555-5555"
          :class="[field, 'pl-11']"
          :aria-invalid="!!error"
          aria-describedby="phone-help"
          @input="onPhoneInput"
        />
      </div>
      <p id="phone-help" class="mt-2 text-xs text-stone-500 dark:text-stone-400">
        US numbers only for now. We'll text you a 6-digit code; message and data rates may apply.
      </p>

      <p
        v-if="error"
        class="mt-4 text-sm font-medium text-rose-600 dark:text-rose-400"
        role="alert"
      >
        {{ error }}
      </p>

      <button type="submit" :class="[primary, 'mt-6']" :disabled="busy || !phoneE164">
        <LoaderCircle v-if="busy" class="size-5 animate-spin" aria-hidden="true" />
        <template v-else>
          Text me a code
          <ArrowRight class="size-5" aria-hidden="true" />
        </template>
      </button>
    </form>

    <form v-else novalidate @submit.prevent="verify">
      <button
        type="button"
        class="-ml-1 inline-flex items-center gap-1 rounded-lg px-1 text-sm text-stone-500 hover:text-stone-800 dark:text-stone-400 dark:hover:text-stone-100"
        @click="changeNumber"
      >
        <ArrowLeft class="size-4" aria-hidden="true" /> Change number
      </button>

      <div class="mt-4 flex items-start gap-3">
        <span
          class="flex size-10 shrink-0 items-center justify-center rounded-full bg-butter-100 text-butter-700 dark:bg-butter-400/15 dark:text-butter-300"
        >
          <MessageSquareText class="size-5" aria-hidden="true" />
        </span>
        <div>
          <h2 id="signin-title" class="text-xl font-semibold tracking-tight">Check your texts</h2>
          <p class="mt-1 text-sm text-stone-500 dark:text-stone-400">
            We sent a code to
            <span class="font-medium whitespace-nowrap text-stone-700 dark:text-stone-200">{{
              pending ? displayPhone(pending.phone) : ''
            }}</span>.
          </p>
        </div>
      </div>

      <label for="code" class="mt-6 block text-sm font-medium">Verification code</label>
      <input
        id="code"
        ref="codeField"
        :value="code"
        type="text"
        inputmode="numeric"
        autocomplete="one-time-code"
        pattern="[0-9]*"
        maxlength="8"
        placeholder="123456"
        :class="[field, 'mt-2 text-center font-mono text-2xl tracking-[0.4em]']"
        :aria-invalid="!!error"
        @input="onCodeInput"
      />

      <p
        v-if="error"
        class="mt-4 text-sm font-medium text-rose-600 dark:text-rose-400"
        role="alert"
      >
        {{ error }}
      </p>

      <button type="submit" :class="[primary, 'mt-6']" :disabled="busy || !codeReady">
        <LoaderCircle v-if="busy" class="size-5 animate-spin" aria-hidden="true" />
        <template v-else>Continue</template>
      </button>

      <p class="mt-4 text-center text-sm text-stone-500 dark:text-stone-400">
        <template v-if="resendIn > 0">You can send a new code in {{ resendIn }}s.</template>
        <button
          v-else
          type="button"
          class="font-medium text-butter-700 underline-offset-4 hover:underline disabled:opacity-50 dark:text-butter-300"
          :disabled="busy"
          @click="sendCode"
        >
          Send a new code
        </button>
      </p>
    </form>
  </section>
</template>
