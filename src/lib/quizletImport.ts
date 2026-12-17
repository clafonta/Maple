// Reading a Quizlet set pasted as text. Quizlet's Export gives "term<sep>definition" rows, with
// a choice of separators: tab or comma between term and definition (or your own), new line or
// semicolon between cards (or your own). Quizlet doesn't export images.
const MAX_FIELD = 5000

export interface QuizletSeparators {
  /** Between term and definition. */
  term: string
  /** Between cards; "\n" also accepts Windows line endings. */
  row: string
}

/** Quizlet's default (tab, new line), or comma when the text has no tabs but commas. */
export function guessSeparators(text: string): QuizletSeparators {
  const lines = text.split(/\r?\n/).filter((l) => l.trim())
  const row = lines.length <= 1 && text.includes(';') ? ';' : '\n'
  const term = text.includes('\t') ? '\t' : text.includes(',') ? ',' : '\t'
  return { term, row }
}

export function parseQuizlet(
  text: string,
  sep: QuizletSeparators,
): { cards: { front: string; back: string }[]; skipped: number } {
  const rows = sep.row === '\n' ? text.split(/\r?\n/) : text.split(sep.row)
  const cards: { front: string; back: string }[] = []
  let skipped = 0
  for (const row of rows) {
    if (!row.trim()) continue
    const at = sep.term ? row.indexOf(sep.term) : -1
    const front = at < 0 ? '' : row.slice(0, at).trim()
    const back = at < 0 ? '' : row.slice(at + sep.term.length).trim()
    if (!front) {
      skipped += 1
      continue
    }
    cards.push({ front: front.slice(0, MAX_FIELD), back: back.slice(0, MAX_FIELD) })
  }
  return { cards, skipped }
}
