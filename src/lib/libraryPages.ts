// Link previews for shared Library decks. Messages, Slack and others read a link's HTML
// without running the app, so the build (vite.config.ts) writes dist/library/<id>/index.html
// for each deck: the app's index.html with the deck's name, description and card count in its
// <title> and Open Graph tags. The app itself then loads as usual. Each deck also gets its own
// share image with its name, dist/og/<id>.png (build/shareImages.ts).
//
// Published decks are fetched from the API during the build, so a deck published since the
// last deploy gets its preview with the next one; until then its link shows Maple's own.

import type { LibraryDeck } from './library'

/** Where previews point: the production site (previews of preview links do too). */
export const SITE = 'https://getmaple.cards'
/** Maple's own share image, for the rest of the site and a deck whose image couldn't be made. */
export const SHARE_IMAGE = `${SITE}/brand/share-card.png`

/** Deck ids the build writes files for; anything else gets no page of its own. */
export const PAGE_ID = /^[A-Za-z0-9_-]{1,100}$/

export interface PageMeta {
  title: string
  description: string
  url: string
  image: string
  imageAlt: string
}

const escape = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** What a deck's preview says. */
export function deckMeta(deck: LibraryDeck): PageMeta {
  const count = `${deck.cards.length} ${deck.cards.length === 1 ? 'card' : 'cards'}`
  const about = deck.description.trim()
  return {
    title: `${deck.name} · Maple Library`,
    description: about
      ? `${about} ${count}, free to add in Maple.`
      : `${count}, free to add in Maple.`,
    url: `${SITE}/library/${encodeURIComponent(deck.id)}`,
    image: `${SITE}/og/${encodeURIComponent(deck.id)}.png`,
    imageAlt: `${deck.name}, a Maple Library deck`,
  }
}

/** The page's <title> and the tags for its preview. */
export function metaTags(meta: PageMeta): string {
  const t = escape(meta.title)
  const d = escape(meta.description)
  return [
    `<title>${t}</title>`,
    `<meta name="description" content="${d}" />`,
    `<meta property="og:type" content="website" />`,
    `<meta property="og:site_name" content="Maple" />`,
    `<meta property="og:title" content="${t}" />`,
    `<meta property="og:description" content="${d}" />`,
    `<meta property="og:url" content="${escape(meta.url)}" />`,
    `<meta property="og:image" content="${escape(meta.image)}" />`,
    `<meta property="og:image:width" content="1200" />`,
    `<meta property="og:image:height" content="630" />`,
    `<meta property="og:image:alt" content="${escape(meta.imageAlt)}" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
  ].join('\n    ')
}

const START = '<!-- PREVIEW -->'
const END = '<!-- /PREVIEW -->'

/**
 * index.html with the page's own title and preview: what's between its PREVIEW markers (Maple's
 * own, for every other page) replaced.
 */
export function withMeta(html: string, meta: PageMeta): string {
  const start = html.indexOf(START)
  const end = html.indexOf(END)
  if (start < 0 || end < start) throw new Error('index.html has no <!-- PREVIEW --> block')
  return `${html.slice(0, start)}${START}\n    ${metaTags(meta)}\n    ${html.slice(end)}`
}
