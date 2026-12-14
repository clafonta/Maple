// Writing notes as CSV (docs/anki-interop.md §9): UTF-8, comma-separated, RFC 4180 quoting,
// one row per note: GUID, note type, deck, tags, then the fields. Anki header lines tell
// Anki (and Mochi's importer) what each column is.

import type { CardStyle, Note } from './api'

/** Anki's names for its built-in note types, matching Mochi's card styles. */
export const NOTETYPE_NAMES: Record<CardStyle, string> = {
  basic: 'Basic',
  basic_reversed: 'Basic (and reversed card)',
  cloze: 'Cloze',
}

/** A note type name from a file back to a card style (anything unknown stays undefined). */
export function styleForNotetype(name: string): CardStyle | undefined {
  const n = name.trim().toLowerCase()
  if (!n) return undefined
  if (n.includes('cloze')) return 'cloze'
  if (n.includes('revers')) return 'basic_reversed'
  if (n.startsWith('basic')) return 'basic'
  return undefined
}

export interface ExportOptions {
  /** Anki "#key:value" header lines (default); otherwise a row of column names. */
  ankiHeaders: boolean
  /** Prefix cells that spreadsheets would run as formulas with an apostrophe. */
  spreadsheetSafe: boolean
}

export interface ExportDeck {
  /** Anki deck name: "Workspace::Deck". */
  ankiName: string
  notes: Note[]
}

const COLUMNS = ['GUID', 'Note type', 'Deck', 'Tags', 'Front', 'Back']

/** Spreadsheets treat cells starting with these as formulas. */
const FORMULA_START = /^[=+\-@\t\r]/

export function csvCell(value: string, spreadsheetSafe = false): string {
  const v = spreadsheetSafe && FORMULA_START.test(value) ? `'${value}` : value
  return /[",\r\n]|^\s|\s$/.test(v) ? `"${v.replace(/"/g, '""')}"` : v
}

/** Anki deck names use "::" between levels; a name can't contain it itself. */
export function ankiDeckName(workspace: string, deck: string): string {
  const clean = (s: string) => s.replace(/::/g, ':').trim()
  return `${clean(workspace)}::${clean(deck)}`
}

export function buildCsv(decks: ExportDeck[], options: ExportOptions): string {
  const lines: string[] = []
  if (options.ankiHeaders) {
    lines.push(
      '#separator:Comma',
      '#html:false',
      `#columns:${COLUMNS.join(',')}`,
      '#guid column:1',
      '#notetype column:2',
      '#deck column:3',
      '#tags column:4',
    )
  } else {
    lines.push(COLUMNS.join(','))
  }
  for (const deck of decks) {
    for (const note of deck.notes) {
      // Notes imported from Anki keep their GUID; Mochi's own notes use their ID, which
      // Mochi's importer also matches, so re-importing updates instead of duplicating.
      const row = [
        note.guid ?? note.id,
        NOTETYPE_NAMES[note.style],
        deck.ankiName,
        note.tags.join(' '),
        note.fields.front,
        note.fields.back,
      ]
      lines.push(row.map((c) => csvCell(c, options.spreadsheetSafe)).join(','))
    }
  }
  // RFC 4180 line endings.
  return lines.join('\r\n') + '\r\n'
}

/** A file name from a deck or workspace name. */
export function fileName(name: string): string {
  const base = [...name]
    // Control characters and the ones Windows refuses in file names.
    .map((ch) => (ch.charCodeAt(0) < 32 || '\\/:*?"<>|'.includes(ch) ? ' ' : ch))
    .join('')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80)
  return `${base || 'mochi-cards'}.csv`
}

/** Save text as a file through the browser. A BOM helps Excel read UTF-8. */
export function download(text: string, name: string, bom = false): void {
  const blob = new Blob([bom ? '﻿' : '', text], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
