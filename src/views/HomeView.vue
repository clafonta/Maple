<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { Database, MonitorSmartphone, Server } from '@lucide/vue'
import StatusCard, { type Status } from '@/components/StatusCard.vue'
import { backend, isBackendConfigured } from '@/lib/backend'
import { apiBaseUrl, getHealth } from '@/lib/api'

const backendStatus = ref<Status>('checking')
const backendDetail = ref<string>()
const apiStatus = ref<Status>('checking')
const apiDetail = ref<string>()

async function checkBackend() {
  if (!isBackendConfigured()) {
    backendStatus.value = 'not-configured'
    backendDetail.value = 'Run the app with `aws amplifygen3 local run`.'
    return
  }
  const { data, error } = await backend().auth.getSession()
  if (error) {
    backendStatus.value = 'error'
    backendDetail.value = 'Could not reach sign-in. See the browser console.'
    console.error(error)
    return
  }
  backendStatus.value = 'ok'
  backendDetail.value = data.session?.user ? `Signed in as ${data.session.user.email}` : 'Signed out'
}

async function checkApi() {
  if (!apiBaseUrl()) {
    apiStatus.value = 'not-configured'
    apiDetail.value = 'Set VITE_API_URL to the Python API URL.'
    return
  }
  try {
    const health = await getHealth()
    apiStatus.value = 'ok'
    apiDetail.value = `${health.service} ${health.version} (${health.environment})`
  } catch (err) {
    apiStatus.value = 'error'
    apiDetail.value = err instanceof Error ? err.message : String(err)
  }
}

onMounted(() => {
  checkBackend().catch((err) => {
    backendStatus.value = 'error'
    backendDetail.value = String(err)
  })
  checkApi()
})
</script>

<template>
  <div>
    <h1 class="text-2xl font-semibold tracking-tight sm:text-3xl">Mochi is up and running</h1>
    <p class="mt-2 max-w-prose text-stone-600">
      This is the project skeleton. Each card checks one part of the stack.
    </p>

    <div class="mt-8 grid gap-4 sm:grid-cols-3">
      <StatusCard title="Web app" :icon="MonitorSmartphone" status="ok" detail="Vue, Vite, Tailwind CSS" />
      <StatusCard
        title="Amplify backend"
        :icon="Database"
        :status="backendStatus"
        :detail="backendDetail"
      />
      <StatusCard title="Python API" :icon="Server" :status="apiStatus" :detail="apiDetail" />
    </div>
  </div>
</template>
