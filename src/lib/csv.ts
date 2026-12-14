// Reading CSV/TSV files for card import (docs/anki-interop.md §9), written from RFC 4180
// and Anki's documented text-file headers. Everything here runs in the browser; only the
// mapped notes are sent to the API.

export type Delimiter = ',' | '\t' | ';' | '|'

export const DELIMITERS: { value: Delimiter; label: string }[] = [
  { value: ',', label: 'Comma' },
  { value: '\t', label: 'Tab' },
  { value: ';', label: 'Semicolon' },
  { value: '|', label: 'Pipe' },
]

export const ENCODINGS = [
  { value: 'utf-8', label: 'UTF-8' },
  { value: 'windows-1252', label: 'Western (Windows-1252)' },
  { value: 'utf-16le', label: 'UTF-16 LE' },
  { value: 'utf-16be', label: 'UTF-16 BE' },
  { value: 'shift_jis', label: 'Japanese (Shift JIS)' },
  { value: 'gb18030', label: 'Chinese (GB18030)' },
  { value: 'euc-kr', label: 'Korean (EUC-KR)' },
]

/**
 * Decode file bytes. Never replaces bad bytes silently: returns null when the bytes aren't
 * valid in that encoding, so the user can pick another one. A leading BOM is dropped.
 */
export function decode(bytes: Uint8Array, encoding = 'utf-8'): string | null {
  try {
    return new TextDecoder(encoding, { fatal: true, ignoreBOM: false }).decode(bytes)
  } catch {
    return null
  }
}

// ------------------------------------------------------------------ Anki header lines

export interface AnkiHeaders {
  separator?: Delimiter | string
  html?: boolean
  /** Column names, from #columns. */
  columns?: string[]
  notetype?: string
  deck?: string
  /** Tags added to every note, from #tags. */
  tags?: string[]
  /** 0-based column indexes, from the "... column" headers (which count from 1). */
  notetypeColumn?: number
  deckColumn?: number
  tagsColumn?: number
  guidColumn?: number
}

const NAMED_SEPARATORS: Record<string, string> = {
  comma: ',',
  semicolon: ';',
  tab: '\t',
  space: ' ',
  pipe: '|',
  colon: ':',
}

/**
 * Read Anki's "#key:value" lines at the top of the file. Returns the headers, the text after
 * them, and how many lines they took (so row line numbers match the file).
 */
export function readAnkiHeaders(text: string): {
  headers: AnkiHeaders
  body: string
  headerLines: number
} {
  const headers: AnkiHeaders = {}
  let offset = 0
  let lines = 0
  const columnsRaw: string[] = []
  while (offset < text.length && text[offset] === '#') {
    const end = text.indexOf('\n', offset)
    const line = text.slice(offset, end === -1 ? text.length : end).replace(/\r$/, '')
    const m = /^#([a-z ]+):(.*)$/i.exec(line)
    if (!m) break
    const key = m[1]!.trim().toLowerCase()
    const value = m[2]!
    const index = Number.parseInt(value, 10)
    const column = Number.isInteger(index) && index >= 1 ? index - 1 : undefined
    switch (key) {
      case 'separator': {
        const v = value.trim()
        headers.separator = NAMED_SEPARATORS[v.toLowerCase()] ?? (v.length === 1 ? v : value)
        break
      }
      case 'html':
        headers.html = value.trim().toLowerCase() === 'true'
        break
      case 'columns':
        columnsRaw.push(value)
        break
      case 'notetype':
        headers.notetype = value.trim()
        break
      case 'deck':
        headers.deck = value.trim()
        break
      case 'tags':
        headers.tags = value.split(/\s+/).filter(Boolean)
        break
      case 'notetype column':
        headers.notetypeColumn = column
        break
      case 'deck column':
        headers.deckColumn = column
        break
      case 'tags column':
        headers.tagsColumn = column
        break
      case 'guid column':
        headers.guidColumn = column
        break
      default:
        // Unknown header: keep reading, Anki adds new ones over time.
        break
    }
    lines += 1
    offset = end === -1 ? text.length : end + 1
  }
  // #columns uses the file's separator, which may be declared after it.
  if (columnsRaw.length) {
    const sep = headers.separator && headers.separator.length === 1 ? headers.separator : null
    const raw = columnsRaw[0]!
    const delim = sep ?? detectDelimiter(raw)
    headers.columns = parseCsv(raw, delim).rows[0]?.cells.map((c) => c.trim()) ?? []
  }
  return { headers, body: text.slice(offset), headerLines: lines }
}

// ------------------------------------------------------------------ delimiter detection

/** Pick the delimiter that splits the first lines most consistently into 2+ columns. */
export function detectDelimiter(text: string): Delimiter {
  const sample = text.slice(0, 64 * 1024)
  let best: Delimiter = ','
  let bestScore = -1
  for (const { value } of DELIMITERS) {
    const rows = parseCsv(sample, value, 1, 20).rows.filter((r) => r.cells.some((c) => c))
    if (!rows.length) continue
    const counts = rows.map((r) => r.cells.length)
    const first = counts[0]!
    if (first < 2) continue
    const consistent = counts.filter((c) => c === first).length / counts.length
    // Prefer consistent splits, then more columns. Tab wins ties: it rarely appears in text.
    const score = consistent * 100 + Math.min(first, 20) + (value === '\t' ? 0.5 : 0)
    if (score > bestScore) {
      bestScore = score
      best = value
    }
  }
  return best
}

// ------------------------------------------------------------------ RFC 4180 parsing

export interface CsvRow {
  /** 1-based line in the file where the row starts. */
  line: number
  cells: string[]
}

export interface CsvProblem {
  line: number
  message: string
}

/**
 * Parse delimited text: quoted fields may contain the delimiter, line breaks and doubled
 * quotes (""). A quote inside an unquoted field is kept as text. An unclosed quote makes
 * that row malformed: it's reported and parsing resumes on the next line.
 */
export function parseCsv(
  text: string,
  delimiter: string,
  firstLine = 1,
  maxRows = Infinity,
): { rows: CsvRow[]; problems: CsvProblem[] } {
  const rows: CsvRow[] = []
  const problems: CsvProblem[] = []
  let i = 0
  let line = firstLine
  const n = text.length

  while (i < n && rows.length < maxRows) {
    const startLine = line
    const startIndex = i
    const cells: string[] = []
    let cell = ''
    let malformed = false

    for (;;) {
      if (i < n && text[i] === '"' && cell === '') {
        // Quoted field.
        i += 1
        let closed = false
        while (i < n) {
          const ch = text[i]!
          if (ch === '"') {
            if (text[i + 1] === '"') {
              cell += '"'
              i += 2
              continue
            }
            i += 1
            closed = true
            break
          }
          if (ch === '\n') line += 1
          cell += ch
          i += 1
        }
        if (!closed) {
          malformed = true
          break
        }
        // Text between the closing quote and the delimiter is kept, leniently.
        while (i < n && text[i] !== delimiter && text[i] !== '\n' && text[i] !== '\r') {
          cell += text[i]
          i += 1
        }
      } else {
        while (i < n && text[i] !== delimiter && text[i] !== '\n' && text[i] !== '\r') {
          cell += text[i]
          i += 1
        }
      }
      cells.push(cell)
      cell = ''
      if (i < n && text[i] === delimiter) {
        i += 1
        continue
      }
      // End of record.
      if (text[i] === '\r') i += 1
      if (text[i] === '\n') i += 1
      line += 1
      break
    }

    if (malformed) {
      problems.push({ line: startLine, message: 'A quote is never closed.' })
      // Resume after the first line break of the bad row.
      const nl = text.indexOf('\n', startIndex)
      i = nl === -1 ? n : nl + 1
      line = startLine + 1
      continue
    }
    // Blank lines aren't rows.
    if (cells.length === 1 && cells[0] === '') continue
    rows.push({ line: startLine, cells })
  }
  return { rows, problems }
}

// ------------------------------------------------------------------ HTML to text

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
}

/** Other named entities (&eacute;, &hellip;), decoded by the browser's own HTML parser.
 * DOMParser documents are inert: nothing in them loads or runs. */
function namedEntity(entity: string): string {
  if (typeof DOMParser === 'undefined') return entity
  return new DOMParser().parseFromString(entity, 'text/html').body.textContent ?? entity
}

/**
 * Turn an HTML field (as Anki exports them) into plain text: line-break tags become line
 * breaks, other tags are dropped and entities are decoded. Nothing is ever rendered as HTML.
 */
export function htmlToText(html: string): string {
  return html
    .replace(/<\s*br\s*\/?>/gi, '\n')
    .replace(/<\/\s*(div|p|li|h[1-6]|tr)\s*>/gi, '\n')
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '')
    .replace(/<[^>]*>/g, '')
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, ref: string) => {
      if (ref[0] === '#') {
        const code =
          ref[1] === 'x' || ref[1] === 'X'
            ? Number.parseInt(ref.slice(2), 16)
            : Number.parseInt(ref.slice(1), 10)
        return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole
      }
      return ENTITIES[ref.toLowerCase()] ?? namedEntity(whole)
    })
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

// ------------------------------------------------------------------ column mapping

export type ColumnRole = 'front' | 'back' | 'tags' | 'guid' | 'notetype' | 'ignore'

const NAME_ROLES: Record<string, ColumnRole> = {
  front: 'front',
  question: 'front',
  term: 'front',
  word: 'front',
  text: 'front',
  back: 'back',
  answer: 'back',
  definition: 'back',
  meaning: 'back',
  translation: 'back',
  'back extra': 'back',
  extra: 'back',
  tags: 'tags',
  tag: 'tags',
  guid: 'guid',
  'note type': 'notetype',
  notetype: 'notetype',
}

export function roleForName(name: string): ColumnRole | undefined {
  return NAME_ROLES[name.trim().toLowerCase()]
}

/** True when a first row looks like column names rather than a card. */
export function looksLikeHeader(cells: string[]): boolean {
  const roles = cells.map(roleForName).filter(Boolean)
  return roles.includes('front') && roles.length >= Math.min(2, cells.length)
}

/**
 * Default role for each column: Anki's "... column" headers first, then column names
 * (#columns or a header row), then the first two remaining columns as Front and Back.
 */
export function defaultRoles(
  columnCount: number,
  headers: AnkiHeaders,
  names?: string[],
): ColumnRole[] {
  const roles: ColumnRole[] = Array.from({ length: columnCount }, () => 'ignore')
  const fixed = new Set<number>()
  const set = (i: number | undefined, role: ColumnRole) => {
    if (i !== undefined && i < columnCount) {
      roles[i] = role
      fixed.add(i)
    }
  }
  set(headers.guidColumn, 'guid')
  set(headers.tagsColumn, 'tags')
  set(headers.notetypeColumn, 'notetype')
  set(headers.deckColumn, 'ignore')

  const taken = new Set<ColumnRole>(roles.filter((r) => r !== 'ignore'))
  if (names) {
    names.forEach((name, i) => {
      const role = roleForName(name)
      if (!fixed.has(i) && i < columnCount && role && !taken.has(role)) {
        roles[i] = role
        fixed.add(i)
        taken.add(role)
      }
    })
  }
  for (const role of ['front', 'back'] as const) {
    if (taken.has(role)) continue
    const free = roles.findIndex((r, i) => r === 'ignore' && !fixed.has(i))
    if (free === -1) break
    roles[free] = role
    fixed.add(free)
    taken.add(role)
  }
  return roles
}

export interface MappedNote {
  line: number
  front: string
  back: string
  /** Undefined when the file has no tags, so updates keep a note's existing tags. */
  tags?: string[]
  guid?: string
  /** The row's note type, from a note type column ("Basic", "Cloze"...). */
  notetype?: string
}

/** Apply the column roles to the rows. */
export function mapRows(
  rows: CsvRow[],
  roles: ColumnRole[],
  options: { html: boolean; extraTags?: string[] },
): MappedNote[] {
  const col = (role: ColumnRole) => roles.indexOf(role)
  const [f, b, t, g, nt] = [col('front'), col('back'), col('tags'), col('guid'), col('notetype')]
  const clean = (s: string | undefined) => {
    const v = (s ?? '').replace(/\r\n?/g, '\n')
    return (options.html ? htmlToText(v) : v).trim()
  }
  const extra = options.extraTags ?? []
  return rows.map((r) => {
    const note: MappedNote = {
      line: r.line,
      front: f === -1 ? '' : clean(r.cells[f]),
      back: b === -1 ? '' : clean(r.cells[b]),
    }
    if (t !== -1 || extra.length) {
      const own = t === -1 ? [] : (r.cells[t] ?? '').split(/\s+/).filter(Boolean)
      note.tags = [...extra, ...own]
    }
    if (g !== -1 && r.cells[g]?.trim()) note.guid = r.cells[g]!.trim()
    if (nt !== -1 && r.cells[nt]?.trim()) note.notetype = r.cells[nt]!.trim()
    return note
  })
}
