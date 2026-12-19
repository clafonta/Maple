// Japanese readings over kanji (furigana), written the way Anki writes them: the reading in
// brackets after the kanji, 食[た]べる or 日本語[にほんご]. A space before the kanji only marks
// where they start (Anki's " 日本[にほん]") and isn't shown, unless English comes before it.
// Only kanji followed by kana in brackets count, so "array[0]" or a cloze's "[...]" stay as
// they are. Cards show the reading over the kanji; typed answers count with either.

const KANJI = '\\u3400-\\u4dbf\\u4e00-\\u9fff\\uf900-\\ufaff々〆ヵヶ'
const KANA = '\\u3040-\\u30ff'
const RUBY = new RegExp(`(\\s?)([${KANJI}]+)\\[([${KANA}ー・ ]+)\\]`, 'gu')
const CJK = new RegExp(`[${KANJI}${KANA}\\u3000-\\u303f\\uac00-\\ud7af]`, 'u')

export interface RubyPart {
  text: string
  /** The reading shown over `text`. */
  ruby?: string
}

/** Whether `text` holds Chinese, Japanese or Korean characters. */
export function hasCJK(text: string): boolean {
  return CJK.test(text)
}

/** The space before a reading's kanji is markup, unless it follows non-CJK text ("I like 日本[にほん]"). */
function keepSpace(text: string, index: number, space: string): string {
  return space && index > 0 && !CJK.test(text[index - 1]!) ? space : ''
}

/** Text split into plain runs and kanji with their reading. */
export function rubyParts(text: string): RubyPart[] {
  const parts: RubyPart[] = []
  let last = 0
  for (const m of text.matchAll(RUBY)) {
    const before = text.slice(last, m.index) + keepSpace(text, m.index, m[1]!)
    if (before) parts.push({ text: before })
    parts.push({ text: m[2]!, ruby: m[3]!.trim() })
    last = m.index + m[0].length
  }
  if (last < text.length) parts.push({ text: text.slice(last) })
  return parts
}

/** The text with the readings left out: 食べる. */
export function rubyBase(text: string): string {
  return text.replace(
    RUBY,
    (_, space: string, base: string, _r, i: number) => keepSpace(text, i, space) + base,
  )
}

/** The text read out, the readings in place of their kanji: たべる. */
export function rubyReading(text: string): string {
  return text.replace(
    RUBY,
    (_, space: string, _b, reading: string, i: number) =>
      keepSpace(text, i, space) + reading.trim(),
  )
}
