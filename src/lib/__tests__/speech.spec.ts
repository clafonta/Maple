import { describe, expect, it, vi } from 'vitest'
import { bestVoice, deckLang, pollyUrl, speechLang, spokenText, voiceScore } from '../speech'

describe('speechLang', () => {
  it('picks a voice from the script', () => {
    expect(speechLang('ありがとう')).toBe('ja-JP')
    expect(speechLang('日本語を話す')).toBe('ja-JP') // kana with Han: Japanese
    expect(speechLang('你好')).toBe('zh-CN')
    expect(speechLang('안녕하세요')).toBe('ko-KR')
    expect(speechLang('спасибо')).toBe('ru-RU')
    expect(speechLang('ευχαριστώ')).toBe('el-GR')
    expect(speechLang('شكرا')).toBe('ar-SA')
    expect(speechLang('תודה')).toBe('he-IL')
  })

  it('leaves Latin text to the default voice', () => {
    expect(speechLang('to speak')).toBeUndefined()
    expect(speechLang('¿Dónde está?')).toBeUndefined()
  })
})

describe('deckLang', () => {
  it('tells Latin-script languages apart from all the answers', () => {
    expect(
      deckLang(['Me alegro de que estés aquí.', 'acostumbrarse', 'En cuanto llegue, te llamo.']),
    ).toBe('es-ES')
    expect(deckLang(['Je ne sais pas.', 'le chat est noir', 'ça va'])).toBe('fr-FR')
    expect(deckLang(['Ich weiß nicht.', 'das ist gut', 'die Straße'])).toBe('de-DE')
    // Greetings, with ç and ê that French uses too.
    expect(deckLang(['Olá / Oi', 'Bom dia', 'Obrigado', 'Com licença', 'Você fala inglês?'])).toBe(
      'pt-BR',
    )
    expect(deckLang(['Eu não sei.', 'você está bem', 'a cidade é bonita'])).toBe('pt-BR')
    expect(deckLang(['Ciao', 'Grazie', 'Per favore', 'Buongiorno', 'Arrivederci'])).toBe('it-IT')
    expect(deckLang(['ありがとう', 'すみません'])).toBe('ja-JP')
  })

  it('keeps the default voice for English or too little to go on', () => {
    expect(deckLang(['the cat is on the mat', 'to speak', 'I think that it is'])).toBeUndefined()
    expect(deckLang(['Paris', 'Mitochondria'])).toBeUndefined()
    // One accented name among English ones isn't German.
    expect(deckLang(['Canada', 'Mexico', 'Turkey / Türkiye', 'Japan'])).toBeUndefined()
    expect(deckLang(['Cirrus', 'Tornado', 'El Niño', 'The jet stream'])).toBeUndefined()
    // Greek letters in formulas aren't Greek.
    expect(deckLang(['πr²', 'v = fλ', 'sin θ ÷ cos θ'])).toBeUndefined()
    expect(deckLang(['Καλημέρα', 'Ευχαριστώ'])).toBe('el-GR')
    expect(deckLang([])).toBeUndefined()
  })
})

describe('spokenText', () => {
  it('reads readings and skips romanization', () => {
    expect(spokenText('食[た]べる')).toBe('たべる')
    expect(spokenText('谢谢 (xièxie)')).toBe('谢谢')
    expect(spokenText('usted (formal)')).toBe('usted (formal)')
  })
})

describe('device voices', () => {
  const v = (name: string, lang: string, isDefault = false) => ({ name, lang, default: isDefault })

  it('prefer natural, premium and enhanced voices over compact and novelty ones', () => {
    const voices = [
      v('Tingting (Compact)', 'zh-CN', true),
      v('Tingting (Enhanced)', 'zh-CN'),
      v('Google 普通话（中国大陆）', 'zh-CN'),
      v('Microsoft Xiaoxiao Online (Natural) - Chinese (Mainland)', 'zh-CN'),
      v('Samantha', 'en-US'),
    ]
    expect(bestVoice(voices, 'zh-CN')?.name).toContain('Natural')
    expect(bestVoice(voices.slice(0, 2), 'zh-CN')?.name).toBe('Tingting (Enhanced)')
    expect(bestVoice([v('Zarvox', 'en-US'), v('Samantha', 'en-US')], 'en-US')?.name).toBe(
      'Samantha',
    )
  })

  it('only use voices for the language, any region, the exact one first', () => {
    expect(voiceScore(v('Samantha', 'en-US'), 'ja-JP')).toBe(-Infinity)
    expect(bestVoice([v('Paulina', 'es-MX'), v('Monica', 'es_ES')], 'es-ES')?.name).toBe('Monica')
    expect(bestVoice([v('Paulina', 'es-MX')], 'es-ES')?.name).toBe('Paulina')
    expect(bestVoice([v('Samantha', 'en-US')], 'ko-KR')).toBeUndefined()
  })
})

describe('pollyUrl', () => {
  it('is only for the languages Polly reads, and short answers', () => {
    vi.stubEnv('VITE_API_URL', 'https://api.example.com/')
    expect(pollyUrl('你好', 'zh-CN')).toBe(
      'https://api.example.com/speech?text=%E4%BD%A0%E5%A5%BD&lang=zh-CN&voice=Zhiyu',
    )
    expect(pollyUrl('hello')).toBe('https://api.example.com/speech?text=hello&voice=Ruth')
    expect(pollyUrl('hola', 'es-ES', 'Lucia')).toContain('voice=Lucia')
    expect(pollyUrl('hola', 'es-ES', 'device')).toBeUndefined()
    expect(pollyUrl('Привет', 'ru-RU')).toBeUndefined()
    expect(pollyUrl('a'.repeat(301), 'en-US')).toBeUndefined()
    vi.stubEnv('VITE_API_URL', '')
    expect(pollyUrl('hello', 'en-US')).toBeUndefined()
    vi.unstubAllEnvs()
  })
})
