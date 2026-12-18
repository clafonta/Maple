<script setup lang="ts">
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import { ArrowLeft, LoaderCircle } from '@lucide/vue'
import AccountCard from '@/components/AccountCard.vue'
import DeviceCard from '@/components/DeviceCard.vue'
import PhoneSignIn from '@/components/PhoneSignIn.vue'
import { useAuth } from '@/lib/auth'

const { state, startDevice } = useAuth()
const router = useRouter()
/** Using Mochi on this device, and asked to sign in. */
const signingIn = ref(false)

function withoutAccount() {
  startDevice()
  void router.push('/workspaces')
}
</script>

<template>
  <div>
    <section class="grid items-center gap-10 pt-6 sm:pt-12 lg:grid-cols-[1.15fr_1fr] lg:gap-16">
      <div>
        <p
          class="inline-flex items-center gap-2 rounded-full bg-butter-100 px-3 py-1 text-xs font-medium text-butter-800 ring-1 ring-butter-200 dark:bg-butter-400/10 dark:text-butter-200 dark:ring-butter-400/20"
        >
          <span class="size-1.5 rounded-full bg-butter-500" aria-hidden="true" />
          Make it stick
        </p>
        <h1 class="mt-5 text-4xl font-semibold tracking-tight text-balance sm:text-5xl">
          Remember what matters,
          <span class="relative isolate whitespace-nowrap">
            <span
              class="absolute inset-x-0 bottom-1 -z-10 h-3 rounded-full bg-butter-300/70 sm:h-4 dark:bg-butter-400/30"
              aria-hidden="true"
            />
            a little each day.
          </span>
        </h1>
        <p class="mt-5 max-w-prose text-lg text-pretty text-stone-600 dark:text-stone-300">
          Mochi is a soft, simple flashcard app. Add what you're learning, study whenever you like,
          and Mochi puts the cards you miss first.
        </p>
      </div>

      <div class="w-full max-w-md justify-self-center lg:justify-self-end">
        <div
          v-if="state.status === 'loading'"
          class="flex h-64 items-center justify-center rounded-3xl border border-butter-200 bg-white/60 dark:border-stone-800 dark:bg-stone-900/60"
        >
          <LoaderCircle class="size-6 animate-spin text-butter-600" aria-label="Loading" />
        </div>
        <AccountCard v-else-if="state.status === 'signed-in'" />
        <DeviceCard
          v-else-if="state.status === 'device' && !signingIn"
          @sign-in="signingIn = true"
        />
        <template v-else>
          <PhoneSignIn />
          <p class="mt-4 text-center text-sm text-stone-500 dark:text-stone-400">
            <button
              v-if="state.status === 'device'"
              type="button"
              class="inline-flex items-center gap-1 font-medium text-stone-600 underline-offset-4 hover:text-stone-900 hover:underline dark:text-stone-300 dark:hover:text-stone-100"
              @click="signingIn = false"
            >
              <ArrowLeft class="size-4" aria-hidden="true" /> Keep using this device only
            </button>
            <template v-else>
              No phone number?
              <button
                type="button"
                class="font-medium text-butter-700 underline-offset-4 hover:underline dark:text-butter-300"
                @click="withoutAccount"
              >
                Use Mochi on this device only
              </button>
            </template>
          </p>
        </template>
      </div>
    </section>

    <!-- What studying looks like: the same screen on a laptop and on a phone -->
    <section class="relative mt-16 mb-10 sm:mt-24" aria-label="Mochi on a laptop and a phone">
      <figure
        class="w-full overflow-hidden rounded-2xl border border-butter-200 bg-white shadow-xl shadow-butter-900/5 sm:w-[86%] dark:border-stone-800 dark:bg-stone-900 dark:shadow-black/30"
      >
        <div
          class="flex items-center gap-1.5 border-b border-butter-100 px-4 py-2.5 dark:border-stone-800"
          aria-hidden="true"
        >
          <span class="size-2.5 rounded-full bg-stone-200 dark:bg-stone-700" />
          <span class="size-2.5 rounded-full bg-stone-200 dark:bg-stone-700" />
          <span class="size-2.5 rounded-full bg-stone-200 dark:bg-stone-700" />
          <span
            class="mx-auto rounded-md bg-butter-50 px-3 py-0.5 text-xs text-stone-400 dark:bg-stone-800 dark:text-stone-500"
            >mochinow.com</span
          >
        </div>
        <!-- One image per theme; the hidden one isn't downloaded (lazy). -->
        <img
          src="/screens/study-desktop.jpg"
          width="2560"
          height="1600"
          alt="Studying in a web browser: the card asks for “Water” in Spanish, with four answers to choose from."
          class="block h-auto w-full dark:hidden"
          loading="lazy"
          decoding="async"
        />
        <img
          src="/screens/study-desktop-dark.jpg"
          width="2560"
          height="1600"
          alt="Studying in a web browser: the card asks for “Water” in Spanish, with four answers to choose from."
          class="hidden h-auto w-full dark:block"
          loading="lazy"
          decoding="async"
        />
      </figure>
      <figure
        class="absolute -right-1 -bottom-10 w-[27%] max-w-[15rem] rounded-[1.4rem] border-4 sm:right-0 sm:rounded-[2rem] sm:border-[6px] border-stone-900 bg-stone-900 shadow-2xl sm:w-[24%] dark:border-stone-700"
      >
        <!-- One image per theme; the hidden one isn't downloaded (lazy). -->
        <img
          src="/screens/study-phone.jpg"
          width="780"
          height="1688"
          alt="The same study screen on a phone, asking for “The dog”."
          class="block h-auto w-full rounded-[1.1rem] sm:rounded-[1.6rem] dark:hidden"
          loading="lazy"
          decoding="async"
        />
        <img
          src="/screens/study-phone-dark.jpg"
          width="780"
          height="1688"
          alt="The same study screen on a phone, asking for “The dog”."
          class="h-auto w-full rounded-[1.1rem] sm:rounded-[1.6rem] hidden dark:block"
          loading="lazy"
          decoding="async"
        />
      </figure>
    </section>
  </div>
</template>
