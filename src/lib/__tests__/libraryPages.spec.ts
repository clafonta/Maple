import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { LIBRARY } from '../library'
import { deckMeta, SHARE_IMAGE, withMeta } from '../libraryPages'

const html = readFileSync('index.html', 'utf8')

describe('Library link previews', () => {
  it("put the deck's name, description and card count in the page's title and tags", () => {
    const deck = LIBRARY.find((d) => d.id === 'capitals-of-europe')!
    const page = withMeta(html, deckMeta(deck))
    expect(page).toContain('<title>Capitals of Europe · Maple Library</title>')
    expect(page).toContain(
      '<meta property="og:title" content="Capitals of Europe · Maple Library" />',
    )
    expect(page).toMatch(/og:description" content="[^"]*25 cards, free to add in Maple\./)
    expect(page).toContain('content="https://getmaple.cards/library/capitals-of-europe"')
    expect(page).toContain(SHARE_IMAGE)
    // Maple's own tags are replaced, not repeated; the rest of the page is untouched.
    expect(page.match(/<title>/g)).toHaveLength(1)
    expect(page.match(/og:title/g)).toHaveLength(1)
    expect(page).toContain('<div id="app"></div>')
  })

  it('escape what decks contain', () => {
    const meta = deckMeta({
      id: 'x',
      topic: 'Math',
      name: 'Less <than> & "quotes"',
      description: '',
      cards: [['1 < 2', 'true']],
    })
    const page = withMeta(html, meta)
    expect(page).toContain('Less &lt;than&gt; &amp; &quot;quotes&quot; · Maple Library')
    expect(meta.description).toBe('1 card, free to add in Maple.')
  })
})
