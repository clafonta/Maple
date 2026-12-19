import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath, URL } from 'node:url'

import { defineConfig, type Plugin } from 'vite'
import vue from '@vitejs/plugin-vue'
import tailwindcss from '@tailwindcss/vite'
import vueDevTools from 'vite-plugin-vue-devtools'

// Amplify Gen 3 sets AMPLIFY_BACKEND_URL and AMPLIFY_BACKEND_PUBLISHABLE_KEY
// for `aws amplifygen3 local run` and for every deployment's build. They have
// no VITE_ prefix, so inline them here. Both are safe in browser code.
//
// Leave server.port unset: `local run` picks a free port and passes it.
/**
 * After the build, a page and a share image per Library deck, for link previews
 * (src/lib/libraryPages.ts, build/shareImages.ts):
 * the built-in decks, and the published ones the API has now. If the API can't be reached, the
 * built-in decks still get theirs.
 */
function libraryPages(): Plugin {
  let apiUrl: string | undefined
  return {
    name: 'maple-library-pages',
    apply: 'build',
    configResolved(config) {
      apiUrl = config.env.VITE_API_URL
    },
    async closeBundle() {
      const { LIBRARY, withPublished } = await import('./src/lib/library')
      const { deckMeta, PAGE_ID, SHARE_IMAGE, withMeta } = await import('./src/lib/libraryPages')
      const { shareImage } = await import('./build/shareImages')
      let decks = LIBRARY
      if (apiUrl) {
        try {
          const res = await fetch(`${apiUrl.replace(/\/+$/, '')}/library`, {
            signal: AbortSignal.timeout(10_000),
          })
          if (res.ok) decks = withPublished((await res.json()).decks)
          else console.warn(`Library pages: GET /library answered ${res.status}`)
        } catch (err) {
          console.warn(`Library pages: published decks left out (${(err as Error).message})`)
        }
      }
      const dist = fileURLToPath(new URL('./dist/', import.meta.url))
      const html = await readFile(`${dist}index.html`, 'utf8')
      await mkdir(`${dist}og`, { recursive: true })
      let pages = 0
      for (const deck of decks) {
        if (!PAGE_ID.test(deck.id)) {
          console.warn(`Library pages: skipped deck id ${JSON.stringify(deck.id)}`)
          continue
        }
        const meta = deckMeta(deck)
        try {
          const png = await shareImage({
            name: deck.name,
            topic: deck.topic,
            cardCount: deck.cards.length,
          })
          await writeFile(`${dist}og/${deck.id}.png`, png)
        } catch (err) {
          console.warn(`Library pages: no image for ${deck.id} (${(err as Error).message})`)
          meta.image = SHARE_IMAGE
        }
        const dir = `${dist}library/${deck.id}`
        await mkdir(dir, { recursive: true })
        await writeFile(`${dir}/index.html`, withMeta(html, meta))
        pages++
      }
      console.log(`Library pages: ${pages} decks, each with its share image`)
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [vue(), tailwindcss(), vueDevTools(), libraryPages()],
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
