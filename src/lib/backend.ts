import { createClient } from '@aws-amplifygen3/backend-client-js'

// One Amplify Gen 3 client for the page: sign-in plus the Postgres Data API.
// Row level security in migrations/ decides what each signed-in user can read.
let client: ReturnType<typeof createClient> | undefined

export function isBackendConfigured(): boolean {
  return Boolean(
    import.meta.env.AMPLIFY_BACKEND_URL && import.meta.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY,
  )
}

export function backend() {
  if (!client) {
    if (!isBackendConfigured()) {
      throw new Error(
        'Amplify backend is not configured. Start the app with `aws amplifygen3 local run`.',
      )
    }
    client = createClient(
      import.meta.env.AMPLIFY_BACKEND_URL,
      import.meta.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY,
    )
  }
  return client
}
