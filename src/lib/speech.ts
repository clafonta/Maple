// Read a card's answer aloud. Where Amazon Polly has a natural voice for the language, the
// API makes the audio (GET /speech, api/src/maple_api/speech.py: the answer's text is sent);
// otherwise, or when that fails (offline, a daily cap), the browser's own speech (Web Speech
// API) with the best voice the device has. Decks don't say what language they're in, so the
// voice is guessed from the writing: the script for Japanese, Chinese, Korean, Russian, Greek, Arabic, Hebrew, Thai and
// Hindi; for Spanish, French, German, Italian and Portuguese, the common words and letters
// across all of a deck's answers (one answer alone is too short to tell). Anything else, or
// when it's unclear, uses the device's default voice.

import { apiBaseUrl } from './api'
import { hasCJK, rubyReading } from './furigana'
import { DEVICE, voiceFor } from './voices'

const SCRIPTS: [RegExp, string][] = [
  [/[぀-ヿ]/, 'ja-JP'], // kana before Han: Japanese mixes both
  [/[가-힯ᄀ-ᇿ]/, 'ko-KR'],
  [/[一-鿿㐀-䶿]/, 'zh-CN'],
  [/[Ѐ-ӿ]/, 'ru-RU'],
  [/[Ͱ-Ͽ]{2}/, 'el-GR'], // a Greek word, not a lone π, θ or λ in a formula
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
      // Everyday words only Spanish uses.
      'hola',
      'gracias',
      'adiós',
      'buenos',
      'buenas',
      'muy',
      'hoy',
      'ayer',
      'mañana',
      'lunes',
      'domingo',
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
      // Everyday words only Italian uses.
      'grazie',
      'ciao',
      'prego',
      'buongiorno',
      'buonasera',
      'arrivederci',
      'scusi',
      'sì',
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
      // Everyday words only Portuguese uses: a deck of greetings has few of the short ones.
      'obrigado',
      'obrigada',
      'olá',
      'bom',
      'boa',
      'sim',
      'tudo',
      'muito',
      'tchau',
    ],
    // ã and õ are Portuguese's own; ç, ê, â and à it shares with French.
    letters: /[ãõçêâà]/g,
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
    const wordHits = words.filter((w) => set.has(w)).length
    const letterHits = text.match(letters)?.length ?? 0
    // One borrowed name isn't enough: the ü of Türkiye among country names, or the "El Niño"
    // in a weather deck. It takes two common words or two special letters.
    const score = wordHits > 1 || letterHits > 1 ? wordHits + 3 * letterHits : 0
    return { lang, score }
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
export const canSpeak =
  typeof window !== 'undefined' && ('speechSynthesis' in window || typeof Audio !== 'undefined')

// ------------------------------------------------------------------ Polly, through the API

const POLLY_MAX = 300
/** Give up on the API's audio and use the device's voice after this long without sound. */
const POLLY_WAIT_MS = 4000

const primary = (lang: string) => lang.toLowerCase().split(/[-_]/)[0]!

/**
 * The API's audio for `text` in `voice` (a Polly voice id; the language's default when left
 * out), or undefined when Polly doesn't read that language, the text is too long, or the
 * device's own voice was chosen.
 */
export function pollyUrl(text: string, lang?: string, voice?: string): string | undefined {
  const base = apiBaseUrl()
  const choice = voice ?? voiceFor(primary(lang ?? 'en'))
  if (!base || text.length > POLLY_MAX || !choice || choice === DEVICE) return
  const params = new URLSearchParams({ text, ...(lang ? { lang } : {}), voice: choice })
  return `${base}/speech?${params}`
}

let audio: HTMLAudioElement | null = null
/** Bumped by every speak() and stop, so an earlier answer's fallback can't talk over a newer one. */
let turn = 0

/**
 * Say `text`, cutting off anything still being said. `lang` is the deck's (deckLang); `choice`
 * a voice to use instead of the one chosen in Settings (Settings' Try buttons).
 */
export function speak(text: string, lang?: string, choice?: string) {
  if (!canSpeak || !text.trim()) return
  stopSpeaking()
  const voice = speechLang(text) ?? lang
  const url = typeof Audio !== 'undefined' ? pollyUrl(text, voice, choice) : undefined
  if (!url) return deviceSpeak(text, voice)

  const mine = ++turn
  const a = new Audio(url)
  audio = a
  let started = false
  const fallBack = () => {
    if (mine !== turn || started) return
    turn++
    a.pause()
    audio = null
    deviceSpeak(text, voice)
  }
  const timer = setTimeout(fallBack, POLLY_WAIT_MS)
  a.addEventListener('playing', () => ((started = true), clearTimeout(timer)), { once: true })
  a.addEventListener('error', fallBack, { once: true })
  a.play().catch(fallBack)
}

/** Stop speaking. */
export function stopSpeaking() {
  turn++
  if (audio) {
    audio.pause()
    audio = null
  }
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) speechSynthesis.cancel()
}

// ------------------------------------------------------------------ the device's voices

// Apple's novelty voices (Zarvox, Bubbles…) and its older "Eloquence" ones sound robotic.
const ROBOTIC =
  /\b(albert|bad news|bahh|bells|boing|bubbles|cellos|good news|jester|organ|superstar|trinoids|whisper|wobble|zarvox|eddy|flo|grandma|grandpa|reed|rocko|sandy|shelley)\b/i

/** How natural a voice should sound, from its name: higher is better; -Infinity: wrong language. */
export function voiceScore(
  v: Pick<SpeechSynthesisVoice, 'name' | 'lang' | 'default'>,
  lang: string,
): number {
  const vl = v.lang.toLowerCase().replace('_', '-')
  if (primary(vl) !== primary(lang)) return -Infinity
  const name = v.name.toLowerCase()
  let score = vl === lang.toLowerCase() ? 2 : 0
  if (/natural|neural/.test(name)) score += 6 // Edge's online voices
  if (/premium/.test(name)) score += 5 // Apple, downloaded in Settings
  if (/enhanced/.test(name)) score += 4
  if (/google|online|siri/.test(name)) score += 3 // Chrome's voices
  if (/compact/.test(name)) score -= 3
  if (ROBOTIC.test(name)) score -= 10
  if (v.default) score += 0.5
  return score
}

/** The best-sounding installed voice for `lang`, if there is one. */
export function bestVoice<V extends Pick<SpeechSynthesisVoice, 'name' | 'lang' | 'default'>>(
  voices: V[],
  lang: string,
): V | undefined {
  let best: V | undefined
  let bestScore = -Infinity
  for (const v of voices) {
    const score = voiceScore(v, lang)
    if (score > bestScore) [best, bestScore] = [v, score]
  }
  return best
}

// Chrome lists its voices only after a first ask.
if (typeof window !== 'undefined' && 'speechSynthesis' in window) speechSynthesis.getVoices()

function deviceSpeak(text: string, lang?: string) {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return
  const u = new SpeechSynthesisUtterance(text)
  const want = lang ?? navigator.language ?? 'en-US'
  const voice = bestVoice(speechSynthesis.getVoices(), want)
  if (voice) u.voice = voice
  u.lang = voice?.lang ?? want
  u.rate = 0.9 // a little slower than usual, to hear each sound
  speechSynthesis.cancel()
  speechSynthesis.speak(u)
}
