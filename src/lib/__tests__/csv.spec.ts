import { describe, expect, it } from 'vitest'
import {
  decode,
  defaultRoles,
  detectDelimiter,
  htmlToText,
  looksLikeHeader,
  mapRows,
  parseCsv,
  readAnkiHeaders,
} from '../csv'

const bytes = (s: string) => new TextEncoder().encode(s)

describe('decode', () => {
  it('drops a UTF-8 BOM', () => {
    expect(decode(new Uint8Array([0xef, 0xbb, 0xbf, ...bytes('a,b')]))).toBe('a,b')
  })
  it('refuses invalid UTF-8 instead of replacing characters', () => {
    const latin1 = new Uint8Array([0x63, 0x61, 0x66, 0xe9]) // "café" in Windows-1252
    expect(decode(latin1)).toBeNull()
    expect(decode(latin1, 'windows-1252')).toBe('café')
  })
})

describe('parseCsv', () => {
  it('handles quotes, doubled quotes and line breaks inside quotes', () => {
    const { rows, problems } = parseCsv('a,"b, c"\r\n"say ""hi""","two\nlines"\n\nlast,x\n', ',')
    expect(problems).toEqual([])
    expect(rows).toEqual([
      { line: 1, cells: ['a', 'b, c'] },
      { line: 2, cells: ['say "hi"', 'two\nlines'] },
      { line: 5, cells: ['last', 'x'] },
    ])
  })
  it('keeps quotes inside unquoted fields, and empty fields', () => {
    expect(parseCsv('5" tall,,x', ',').rows[0]!.cells).toEqual(['5" tall', '', 'x'])
  })
  it('reports an unclosed quote by line and keeps going', () => {
    const { rows, problems } = parseCsv('ok,1\n"broken,2\nfine,3', ',')
    expect(problems).toEqual([{ line: 2, message: 'A quote is never closed.' }])
    expect(rows.map((r) => r.cells[0])).toEqual(['ok', 'fine'])
  })
  it('splits on tabs and semicolons', () => {
    expect(parseCsv('a\tb', '\t').rows[0]!.cells).toEqual(['a', 'b'])
    expect(parseCsv('a;b', ';').rows[0]!.cells).toEqual(['a', 'b'])
  })
})

describe('detectDelimiter', () => {
  it.each([
    ['hablar,to speak\ncomer,to eat', ','],
    ['hablar\tto speak, talk\ncomer\tto eat', '\t'],
    ['hablar;to speak, talk\ncomer;to eat', ';'],
    ['a|b|c\nd|e|f', '|'],
  ])('%j -> %j', (text, delim) => {
    expect(detectDelimiter(text)).toBe(delim)
  })
})

describe('readAnkiHeaders', () => {
  it('reads Anki header lines and counts them', () => {
    const text = [
      '#separator:tab',
      '#html:true',
      '#tags:spanish verbs',
      '#columns:Front\tBack\tTags',
      '#notetype:Basic (and reversed card)',
      '#deck:Spanish::Verbs',
      '#guid column:1',
      '#notetype column:2',
      'x\tBasic\thablar',
    ].join('\n')
    const { headers, body, headerLines } = readAnkiHeaders(text)
    expect(headers).toEqual({
      separator: '\t',
      html: true,
      tags: ['spanish', 'verbs'],
      columns: ['Front', 'Back', 'Tags'],
      notetype: 'Basic (and reversed card)',
      deck: 'Spanish::Verbs',
      guidColumn: 0,
      notetypeColumn: 1,
    })
    expect(body).toBe('x\tBasic\thablar')
    expect(headerLines).toBe(8)
  })
  it('stops at a line that is not a header', () => {
    expect(readAnkiHeaders('#hashtag front,back').headerLines).toBe(0)
  })
})

describe('column roles', () => {
  it('uses Anki column headers, then names, then the first free columns', () => {
    expect(defaultRoles(4, { guidColumn: 0, notetypeColumn: 1 })).toEqual([
      'guid',
      'notetype',
      'front',
      'back',
    ])
    expect(defaultRoles(3, {}, ['Tags', 'Answer', 'Question'])).toEqual(['tags', 'back', 'front'])
    expect(defaultRoles(1, {})).toEqual(['front'])
  })
  it('spots header rows', () => {
    expect(looksLikeHeader(['Front', 'Back'])).toBe(true)
    expect(looksLikeHeader(['hablar', 'to speak'])).toBe(false)
  })
})

describe('mapRows', () => {
  const rows = [{ line: 3, cells: ['<b>hablar</b>', 'to speak<br>to talk', 'verbs  ar', 'g1'] }]
  it('maps columns, converts HTML and adds header tags', () => {
    expect(
      mapRows(rows, ['front', 'back', 'tags', 'guid'], { html: true, extraTags: ['spanish'] }),
    ).toEqual([
      {
        line: 3,
        front: 'hablar',
        back: 'to speak\nto talk',
        tags: ['spanish', 'verbs', 'ar'],
        guid: 'g1',
      },
    ])
  })
  it('keeps HTML as text when off, and leaves tags undefined without a tags column', () => {
    const [note] = mapRows(rows, ['front', 'back', 'ignore', 'ignore'], { html: false })
    expect(note).toEqual({ line: 3, front: '<b>hablar</b>', back: 'to speak<br>to talk' })
  })
})

it('htmlToText decodes entities and drops scripts', () => {
  expect(htmlToText('caf&eacute; &amp; t&#233; &#x1F600;<script>x()</script><div>a</div>b')).toBe(
    'café & té 😀a\nb',
  )
})
