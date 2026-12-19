// Writing a deck's cards as a plain CSV file, for a backup or a spreadsheet: UTF-8,
// comma-separated, RFC 4180 quoting, a first row of column names, then one row per note:
// Deck, Front, Back, Tags (separated by spaces).

import type { Note } from './api'

export interface ExportOptions {
  /** Prefix cells that spreadsheets would run as formulas with an apostrophe. */
  spreadsheetSafe: boolean
}

export interface ExportDeck {
  name: string
  notes: Note[]
}

export const COLUMNS = ['Deck', 'Front', 'Back', 'Tags']

/** Spreadsheets treat cells starting with these as formulas. */
const FORMULA_START = /^[=+\-@\t\r]/

export function csvCell(value: string, spreadsheetSafe = false): string {
  const v = spreadsheetSafe && FORMULA_START.test(value) ? `'${value}` : value
  return /[",\r\n]|^\s|\s$/.test(v) ? `"${v.replace(/"/g, '""')}"` : v
}

export function buildCsv(decks: ExportDeck[], options: ExportOptions): string {
  const lines = [COLUMNS.join(',')]
  for (const deck of decks) {
    for (const note of deck.notes) {
      const row = [deck.name, note.fields.front, note.fields.back, note.tags.join(' ')]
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
  return `${base || 'maple-cards'}.csv`
}

/** Save text as a file through the browser. A BOM helps Excel read UTF-8. */
export function download(text: string, name: string, bom = false): void {
  saveBlob(new Blob([bom ? '﻿' : '', text], { type: 'text/csv;charset=utf-8' }), name)
}

/** Save a file through the browser. */
export function saveBlob(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
