// The fixtures are real Anki packages, made with Anki's own exporter (anki 26.11, see
// fixtures/make-anki-fixtures.py): modern.apkg in Anki's current format, legacy.apkg with
// "Support older Anki versions" on.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { strToU8, zipSync } from 'fflate'
import initSqlJs, { type SqlJsStatic } from 'sql.js'
import { deckName, htmlToText, readAnkiPackage } from '../ankiImport'

let SQL: SqlJsStatic
beforeAll(async () => {
  SQL = await initSqlJs()
})
const fixture = (name: string) =>
  new Uint8Array(readFileSync(join(process.cwd(), 'src/lib/__tests__/fixtures', name)))

describe.each(['anki-modern.apkg', 'anki-legacy.apkg'])('%s', (file) => {
  it('reads decks, card types, text, tags and images', async () => {
    const { decks, extraFields } = await readAnkiPackage(fixture(file), SQL)
    expect(decks.map((d) => [d.name, d.notes.length]).sort()).toEqual([
      ['Geography', 4],
      ['Spanish / Verbs', 2],
    ])
    const verbs = decks.find((d) => d.name === 'Spanish / Verbs')!.notes
    expect(verbs[0]).toMatchObject({ style: 'basic', front: 'hablar', back: 'to speak' })
    expect(verbs[0]!.tags.sort()).toEqual(['spanish', 'verbs'])
    expect(verbs[1]).toMatchObject({ front: 'line one\ntwo & more', back: 'x\ny' })

    const geo = decks.find((d) => d.name === 'Geography')!.notes
    const [flag, cloze, uno, dos] = geo
    expect(flag).toMatchObject({ style: 'basic_reversed', front: '', back: 'France' })
    expect(flag!.frontImage?.type).toBe('image/png')
    expect(flag!.backImage?.type).toBe('image/png')
    const head = new Uint8Array(await flag!.frontImage!.arrayBuffer()).slice(0, 4)
    expect([...head]).toEqual([0x89, 0x50, 0x4e, 0x47]) // a PNG, decompressed
    expect(cloze).toMatchObject({
      style: 'cloze',
      front: '{{c1::Madrid}} is the capital of {{c2::Spain}}',
      back: 'Europe',
    })
    // "Optional reversed": reversed only when Add Reverse has text.
    expect([uno!.style, dos!.style]).toEqual(['basic', 'basic_reversed'])
    expect(extraFields).toBe(0)
  })
})

describe('Anki packages', () => {
  it('refuses files that are not Anki packages', async () => {
    await expect(readAnkiPackage(strToU8('nope'), SQL)).rejects.toThrow(/isn't an Anki/)
    await expect(readAnkiPackage(zipSync({ 'x.txt': strToU8('x') }), SQL)).rejects.toThrow(
      /isn't an Anki/,
    )
    await expect(
      readAnkiPackage(zipSync({ 'collection.anki2': strToU8('not sqlite') }), SQL),
    ).rejects.toThrow(/couldn't be read|damaged/)
  })

  it('turns field HTML into text and finds images', () => {
    expect(
      htmlToText('a<br>b<div>c</div>[sound:x.mp3]<img src="p.jpg"><img src="https://x/y.png">'),
    ).toEqual({ text: 'a\nb\nc', images: ['p.jpg'] })
    expect(htmlToText('<script>alert(1)</script>&lt;tag&gt;').text).toBe('<tag>')
  })

  it('names decks', () => {
    expect(deckName('Lang::Spanish::Verbs')).toBe('Lang / Spanish / Verbs')
    expect(deckName('x'.repeat(150))).toHaveLength(100)
  })
})
