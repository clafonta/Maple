// Read a card's answer aloud with the browser's own speech (Web Speech API): nothing is sent
// to Maple. Decks don't say what language they're in, so the voice is guessed from the
// writing: the script for Japanese, Chinese, Korean, Russian, Greek, Arabic, Hebrew, Thai and
// Hindi; for Spanish, French, German, Italian and Portuguese, the common words and letters
// across all of a deck's answers (one answer alone is too short to tell). Anything else, or
// when it's unclear, uses the device's default voice.

import { hasCJK, rubyReading } from './furigana'

const SCRIPTS: [RegExp, string][] = [
  [/[぀-ヿ]/, 'ja-JP'], // kana before Han: Japanese mixes both
  [/[가-힯ᄀ-ᇿ]/, 'ko-KR'],
  [/[一-鿿㐀-䶿]/, 'zh-CN'],
  [/[Ѐ-ӿ]/, 'ru-RU'],
  [/[Ͱ-Ͽ]/, 'el-GR'],
  [/[؀-ۿ]/, 'ar-SA'],
  [/[֐-׿]/, 'he-IL'],
  [/[฀-๿]/, 'th-TH'],
  [/[ऀ-ॿ]/, 'hi-IN'],
]

/** The language to speak `text` in, from its script; undefined: the device's default. */
export function speechLang(text: string): string | undefined {
  return SCRIPTS.find(([re]) => re.test(text))?.[1]
}

// The commonest short words of each language, and letters only it uses (much).
const LATIN: { lang: string; words: string[]; letters: RegExp }[] = [
  {
    lang: 'en-US',
    words: ['the', 'a', 'to', 'of', 'and', 'is', 'in', 'it', 'you', 'that', 'i', 'for', 'on'],
    letters: /(?!)/,
  },
  {
    lang: 'es-ES',
    words: [
      'el',
      'la',
      'los',
      'las',
      'de',
      'que',
      'y',
      'en',
      'un',
      'una',
      'es',
      'por',
      'no',
      'se',
      'lo',
      'me',
      'con',
      'para',
      'te',
      'está',
    ],
    letters: /[ñ¿¡]/g,
  },
  {
    lang: 'fr-FR',
    words: [
      'le',
      'la',
      'les',
      'de',
      'des',
      'et',
      'un',
      'une',
      'est',
      'je',
      'que',
      'pas',
      'en',
      'du',
      'il',
      'vous',
      'tu',
      'ne',
      'au',
      'ce',
    ],
    letters: /[èêëàâçœù]/g,
  },
  {
    lang: 'de-DE',
    words: [
      'der',
      'die',
      'das',
      'und',
      'ist',
      'ich',
      'nicht',
      'ein',
      'eine',
      'zu',
      'den',
      'du',
      'sie',
      'es',
      'mit',
      'auf',
      'ihr',
      'wir',
    ],
    letters: /[äöüß]/g,
  },
  {
    lang: 'it-IT',
    words: [
      'il',
      'lo',
      'la',
      'gli',
      'di',
      'che',
      'e',
      'è',
      'un',
      'una',
      'non',
      'per',
      'sono',
      'mi',
      'ti',
      'del',
      'della',
      'ho',
    ],
    letters: /(?!)/,
  },
  {
    lang: 'pt-BR',
    words: [
      'o',
      'a',
      'os',
      'as',
      'de',
      'que',
      'e',
      'é',
      'um',
      'uma',
      'não',
      'do',
      'da',
      'em',
      'para',
      'com',
      'você',
      'eu',
    ],
    letters: /[ãõ]/g,
  },
]

/**
 * The language to speak a deck's answers in, from all of them together; undefined: the
 * device's default voice (English, or no clear winner).
 */
export function deckLang(answers: string[]): string | undefined {
  const text = answers.join('\n').toLowerCase()
  const script = speechLang(text)
  if (script) return script
  const words = text.match(/[\p{L}']+/gu) ?? []
  const scores = LATIN.map(({ lang, words: common, letters }) => {
    const set = new Set(common)
    return {
      lang,
      score: words.filter((w) => set.has(w)).length + 3 * (text.match(letters)?.length ?? 0),
    }
  }).sort((a, b) => b.score - a.score)
  const [best, next] = scores
  // A clear winner: enough evidence, and well ahead of the runner-up.
  if (!best || best.lang === 'en-US' || best.score < 3 || best.score < 1.5 * (next?.score ?? 0))
    return undefined
  return best.lang
}

/**
 * What to say for an answer: Japanese readings in kana (食[た]べる: たべる), and without the
 * romanization after Chinese or Japanese (你好 (nǐ hǎo): 你好), which the voice would read too.
 */
export function spokenText(answer: string): string {
  const text = rubyReading(answer)
  const bare = text.replace(/\s*[(（][\p{Script=Latin}\p{M}\s'’·0-9-]+[)）]/gu, '')
  return hasCJK(bare) ? bare : text
}

/** Whether this browser can speak. */
export const canSpeak = typeof window !== 'undefined' && 'speechSynthesis' in window

/** Say `text`, cutting off anything still being said; `lang` is the deck's (deckLang). */
export function speak(text: string, lang?: string) {
  if (!canSpeak || !text.trim()) return
  const u = new SpeechSynthesisUtterance(text)
  const voice = speechLang(text) ?? lang
  if (voice) u.lang = voice
  u.rate = 0.9 // a little slower than usual, to hear each sound
  speechSynthesis.cancel()
  speechSynthesis.speak(u)
}

/** Stop speaking. */
export function stopSpeaking() {
  if (canSpeak) speechSynthesis.cancel()
}
