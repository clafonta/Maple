import { fileURLToPath, URL } from 'node:url'

import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import tailwindcss from '@tailwindcss/vite'
import vueDevTools from 'vite-plugin-vue-devtools'

// Amplify Gen 3 sets AMPLIFY_BACKEND_URL and AMPLIFY_BACKEND_PUBLISHABLE_KEY
// for `aws amplifygen3 local run` and for every deployment's build. They have
// no VITE_ prefix, so inline them here. Both are safe in browser code.
//
// Leave server.port unset: `local run` picks a free port and passes it.
// https://vite.dev/config/
export default defineConfig({
  plugins: [vue(), tailwindcss(), vueDevTools()],
  define: {
    'import.meta.env.AMPLIFY_BACKEND_URL': JSON.stringify(process.env.AMPLIFY_BACKEND_URL ?? ''),
    'import.meta.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY': JSON.stringify(
      process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY ?? '',
    ),
  },
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
})
