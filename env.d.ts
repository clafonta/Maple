/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Amplify Gen 3 backend URL, inlined by vite.config.ts. */
  readonly AMPLIFY_BACKEND_URL: string
  /** Amplify Gen 3 publishable key (safe for browsers), inlined by vite.config.ts. */
  readonly AMPLIFY_BACKEND_PUBLISHABLE_KEY: string
  /** Base URL of the Python API (api/), set per environment with `aws amplifygen3 var set`. */
  readonly VITE_API_URL?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
