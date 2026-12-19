// The fixtures are real Anki packages, made with Anki's own exporter (anki 26.11, see
// fixtures/make-anki-fixtures.py): modern.apkg in Anki's current format, legacy.apkg with
// "Support older Anki versions" on.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { strToU8, zipSync } from 'fflate'
import initSqlJs, { type SqlJsStatic } from 'sql.js'
import { deckName, dropEmptyClozes, htmlToText, pickFields, readAnkiPackage } from '../ankiImport'
import { drawOcclusion, occlusionNumbers, parseOcclusions } from '../occlusion'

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
    expect((flag!.frontImage as Blob).type).toBe('image/png')
    expect((flag!.backImage as Blob).type).toBe('image/png')
    const head = new Uint8Array(await (flag!.frontImage as Blob).arrayBuffer()).slice(0, 4)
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

  it('keeps Japanese readings as furigana text', () => {
    expect(htmlToText('<ruby>食<rp>(</rp><rt>た</rt><rp>)</rp></ruby>べる').text).toBe('食[た]べる')
    expect(htmlToText('<ruby><rb>日本</rb><rt>にほん</rt></ruby>').text).toBe('日本[にほん]')
  })

  it('names decks', () => {
    expect(deckName('Lang::Spanish::Verbs')).toBe('Lang / Spanish / Verbs')
    expect(deckName('x'.repeat(150))).toHaveLength(100)
  })
})

describe('note types beyond Basic and Cloze', () => {
  it('picks fields by name, skipping hidden ones', () => {
    // Image Occlusion Enhanced, "Replace" and "Cloze Overlapping" note types from a shared deck.
    expect(pickFields(['ID (hidden)', 'Deck ID', 'Header', 'Image'], false)).toEqual({
      front: 2,
      back: 3,
    })
    expect(pickFields(['Front', 'Replace', 'Answer', 'Deck ID'], false)).toEqual({
      front: 0,
      back: 2,
    })
    expect(pickFields(['Text', 'Replace', 'Answer', 'Deck ID', 'Back Extra'], true)).toEqual({
      front: 0,
      back: 4,
    })
    expect(pickFields(['Text', 'Back Extra'], true)).toEqual({ front: 0, back: 1 })
    expect(pickFields(['Word', 'Meaning', 'Example'], false)).toEqual({ front: 0, back: 1 })
    expect(pickFields(['Kanji', 'Reading'], false)).toEqual({ front: 0, back: 1 })
  })

  it('drops empty cloze deletions', () => {
    expect(dropEmptyClozes('{{c1::a}} b\n{{c4::}}')).toBe('{{c1::a}} b')
    expect(dropEmptyClozes('{{c1::a}} {{c2:: ::hint}}')).toBe('{{c1::a}}')
  })

  it("reads Anki's built-in image occlusion shapes", () => {
    const shapes = parseOcclusions(
      '{{c1::image-occlusion:rect:left=.079:top=.064:width=.0768:height=.0732:oi=1}}<br>' +
        '{{c2::image-occlusion:ellipse:left=.5:top=.5:rx=.1:ry=.05}}' +
        '{{c3::image-occlusion:polygon:points=.1,.1 .2,.1 .15,.2:oi=1}}' +
        '{{c4::image-occlusion:text:left=.1:top=.1:text=Hi}}',
    )
    expect(shapes.map((s) => [s.cloze, s.kind, s.occludeInactive])).toEqual([
      [1, 'rect', true],
      [2, 'ellipse', false],
      [3, 'polygon', true],
    ])
    expect(shapes[0]).toMatchObject({ left: 0.079, top: 0.064, width: 0.0768, height: 0.0732 })
    expect(shapes[1]).toMatchObject({ width: 0.2, height: 0.1 })
    expect(shapes[2]!.points).toEqual([
      [0.1, 0.1],
      [0.2, 0.1],
      [0.15, 0.2],
    ])
    expect(occlusionNumbers(shapes)).toEqual([1, 2, 3])
    expect(typeof drawOcclusion).toBe('function')
  })
})
