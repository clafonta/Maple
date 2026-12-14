// Checking a typed answer against a card's answer.

export type Verdict = 'correct' | 'close' | 'wrong'

/** Case, spacing and surrounding punctuation don't count. */
export function normalize(text: string): string {
  return text
    .normalize('NFC')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[\s.,;:!?¡¿"'“”‘’]+|[\s.,;:!?"'“”‘’]+$/g, '')
}

function stripAccents(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '')
}

/**
 * The answers that count as right: the whole answer, each part of it when it lists several
 * ("to say; to tell", "big, large", one per line), and each with any (notes) removed.
 */
export function acceptedAnswers(answer: string): string[] {
  const parts = [answer, ...answer.split(/[;\n/]|,(?=\s)/)]
  const out = new Set<string>()
  for (const part of parts) {
    for (const variant of [part, part.replace(/\([^)]*\)/g, ' ')]) {
      const n = normalize(variant)
      if (n) out.add(n)
    }
  }
  return [...out]
}

/** Edit distance where a swapped pair of letters counts as one typo (optimal string alignment). */
export function levenshtein(a: string, b: string): number {
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) =>
    Array.from({ length: b.length + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)),
  )
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      let v = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + cost)
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1])
        v = Math.min(v, d[i - 2]![j - 2]! + 1)
      d[i]![j] = v
    }
  }
  return d[a.length]![b.length]!
}

/** Typos allowed for a "close" answer: none for short words, more for longer answers. */
function allowedTypos(length: number): number {
  if (length < 4) return 0
  if (length < 10) return 1
  return 2
}

/**
 * Right, close (only accents or a small typo off) or wrong. Returns the accepted answer it
 * was compared with, for showing the differences.
 */
export function checkAnswer(typed: string, answer: string): { verdict: Verdict; target: string } {
  const t = normalize(typed)
  const accepted = acceptedAnswers(answer)
  const whole = normalize(answer)
  if (!t || !accepted.length) return { verdict: 'wrong', target: whole }
  if (accepted.includes(t)) return { verdict: 'correct', target: t }

  let best = { verdict: 'wrong' as Verdict, target: whole, distance: Infinity }
  for (const a of accepted) {
    if (stripAccents(a) === stripAccents(t)) return { verdict: 'close', target: a }
    const d = levenshtein(t, a)
    if (d < best.distance)
      best = { verdict: d <= allowedTypos(a.length) ? 'close' : 'wrong', target: a, distance: d }
  }
  return { verdict: best.verdict, target: best.target }
}

/** FSRS rating for a typed answer: right is Good (Easy when quick), close is Hard, wrong Again. */
export function typedRating(verdict: Verdict, elapsedMs: number, quickMs = 8000): 1 | 2 | 3 | 4 {
  if (verdict === 'wrong') return 1
  if (verdict === 'close') return 2
  return elapsedMs <= quickMs ? 4 : 3
}

export interface DiffPart {
  text: string
  /** same: typed correctly; extra: typed but not in the answer; missing: in the answer, not typed. */
  kind: 'same' | 'extra' | 'missing'
}

/** Character differences between what was typed and the answer, from their longest common subsequence. */
export function diffAnswer(typed: string, answer: string): DiffPart[] {
  const a = [...typed]
  const b = [...answer]
  const m = a.length
  const n = b.length
  const lcs: number[][] = Array.from({ length: m + 1 }, () =>
    Array.from({ length: n + 1 }, () => 0),
  )
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      lcs[i]![j] =
        a[i]!.toLowerCase() === b[j]!.toLowerCase()
          ? lcs[i + 1]![j + 1]! + 1
          : Math.max(lcs[i + 1]![j]!, lcs[i]![j + 1]!)
    }
  }
  const parts: DiffPart[] = []
  const push = (text: string, kind: DiffPart['kind']) => {
    const last = parts[parts.length - 1]
    if (last?.kind === kind) last.text += text
    else parts.push({ text, kind })
  }
  let i = 0
  let j = 0
  while (i < m && j < n) {
    if (a[i]!.toLowerCase() === b[j]!.toLowerCase()) {
      push(b[j]!, 'same')
      i++
      j++
    } else if (lcs[i + 1]![j]! >= lcs[i]![j + 1]!) {
      push(a[i++]!, 'extra')
    } else {
      push(b[j++]!, 'missing')
    }
  }
  while (i < m) push(a[i++]!, 'extra')
  while (j < n) push(b[j++]!, 'missing')
  return parts
}
