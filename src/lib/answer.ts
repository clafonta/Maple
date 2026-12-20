// Checking a typed answer against a card's answer.

import { hasCJK, rubyBase, rubyReading } from './furigana'

export type Verdict = 'correct' | 'close' | 'wrong'

const CJK = '[\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}]'
/** "...", "…", "……" or "⋯": the gaps in a pattern like 不仅...还... or "not only... but also...". */
const ELLIPSIS = /(?:\.{2,}|[…⋯])+/gu
/** A space between two Chinese or Japanese characters, which don't use spaces between words. */
const CJK_SPACE = new RegExp(`(?<=${CJK}) (?=${CJK})`, 'gu')

/**
 * Case, spacing and surrounding punctuation don't count, nor full-width letters (ＡＢＣ, as a
 * Japanese or Chinese keyboard may type them) or half-width katakana. Ellipses don't count
 * either: 不仅还, 不仅 还 and 不仅…还… all match 不仅...还... Curly quotes match straight ones
 * (Newton’s, Newton's), and spaces around = don't count (E=mc2, E = mc²).
 */
export function normalize(text: string): string {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(ELLIPSIS, ' ')
    .replace(/[‘’ʼ]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/\s*=\s*/g, '=')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(CJK_SPACE, '')
    .replace(/^[\s.,;:!?¡¿"'“”‘’「『（]+|[\s.,;:!?"'“”‘’。、」』）…]+$/gu, '')
}

/** Accents off (é → e), but not the marks that make か a different sound (が, ぱ). */
function stripAccents(text: string): string {
  return text
    .normalize('NFD')
    .replace(/(?![\u3099\u309a])\p{M}/gu, '')
    .normalize('NFC')
}

/** Romanization in brackets after Chinese or Japanese, like 你好 (nǐ hǎo) or 猫 (neko). */
const ROMANIZED = /^[\p{Script=Latin}\p{M}\s'’·0-9-]+$/u

/**
 * A slash that lists alternatives: one with a space beside it ("glial cells / glia"), or one
 * between two words of two or more letters ("big/large", "to say/to tell"). Not one in a
 * fraction or a unit (3/5, 1/x, m/s, km/h), where the parts alone aren't the answer.
 */
const LIST_SLASH = /\s\/|\/\s|(?<=\p{L}{2})\/(?=\p{L}{2})/u

/**
 * The answers that count as right: the whole answer, each part of it when it lists several
 * ("to say; to tell", "big, large", "big/large", one per line), and each with any (notes)
 * removed.
 */
export function acceptedAnswers(answer: string): string[] {
  const text = answer.normalize('NFKC') // full-width （；／ as their usual forms
  const parts = [text, ...text.split(new RegExp(`[;\\n]|,(?=\\s)|${LIST_SLASH.source}`, 'u'))]
  const out = new Set<string>()
  for (const part of parts) {
    const variants = [part, part.replace(/\([^)]*\)/g, ' ')]
    // 你好 (nǐ hǎo): the romanization alone counts too.
    if (hasCJK(variants[1]!))
      for (const m of part.matchAll(/\(([^)]*)\)/g)) if (ROMANIZED.test(m[1]!)) variants.push(m[1]!)
    for (const variant of variants) {
      // 食[た]べる: written with the kanji (食べる) or in kana (たべる).
      for (const v of new Set([rubyBase(variant), rubyReading(variant)])) {
        const n = normalize(v)
        if (n) out.add(n)
      }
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

/**
 * Typos allowed for a "close" answer: none for short words, more for longer answers. In
 * Chinese or Japanese one character can be a whole word, so only long answers get one.
 */
function allowedTypos(answer: string): number {
  const length = [...answer].length
  if (hasCJK(answer)) return length < 8 ? 0 : 1
  if (length < 4) return 0
  if (length < 10) return 1
  return 2
}

/**
 * Right, close (only accents or a small typo off) or wrong. Returns the accepted answer it
 * was compared with, for showing the differences.
 */
/** A leading "the" is optional: "Pacific Ocean" for "The Pacific Ocean", and the other way. */
const withoutThe = (text: string) => text.replace(/^the\s+/, '')

export function checkAnswer(typed: string, answer: string): { verdict: Verdict; target: string } {
  const t = withoutThe(normalize(typed))
  const accepted = acceptedAnswers(answer).map(withoutThe)
  const whole = normalize(rubyBase(answer))
  if (!t || !accepted.length) return { verdict: 'wrong', target: whole }
  if (accepted.includes(t)) return { verdict: 'correct', target: t }

  let best = { verdict: 'wrong' as Verdict, target: whole, distance: Infinity }
  for (const a of accepted) {
    if (stripAccents(a) === stripAccents(t)) return { verdict: 'close', target: a }
    const d = levenshtein(t, a)
    if (d < best.distance)
      best = { verdict: d <= allowedTypos(a) ? 'close' : 'wrong', target: a, distance: d }
  }
  return { verdict: best.verdict, target: best.target }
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
