import { describe, expect, it } from 'vitest'
import { deckLang, speechLang, spokenText } from '../speech'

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
    expect(deckLang(['Eu não sei.', 'você está bem', 'a cidade é bonita'])).toBe('pt-BR')
    expect(deckLang(['ありがとう', 'すみません'])).toBe('ja-JP')
  })

  it('keeps the default voice for English or too little to go on', () => {
    expect(deckLang(['the cat is on the mat', 'to speak', 'I think that it is'])).toBeUndefined()
    expect(deckLang(['Paris', 'Mitochondria'])).toBeUndefined()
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
