import { describe, expect, it } from 'vitest'
import { displayPhone, formatUSPhone, nationalDigits, toE164 } from '../phone'

describe('formatUSPhone', () => {
  it.each([
    ['', ''],
    ['4', '(4'],
    ['415', '(415'],
    ['4155', '(415) 5'],
    ['415555', '(415) 555'],
    ['4155550', '(415) 555-0'],
    ['4155550134', '(415) 555-0134'],
    ['41555501349999', '(415) 555-0134'],
    ['+1 (415) 555-0134', '(415) 555-0134'],
  ])('%s -> %s', (input, expected) => {
    expect(formatUSPhone(input)).toBe(expected)
  })
})

describe('toE164', () => {
  it('accepts complete US numbers in any format', () => {
    expect(toE164('(415) 555-0134')).toBe('+14155550134')
    expect(toE164('1-415-555-0134')).toBe('+14155550134')
  })

  it.each(['', '415555013', '(015) 555-0134', '(415) 155-0134'])('rejects %s', (input) => {
    expect(toE164(input)).toBeNull()
  })
})

it('nationalDigits drops the country code', () => {
  expect(nationalDigits('+14155550134')).toBe('4155550134')
})

it('displayPhone formats E.164 for people', () => {
  expect(displayPhone('+14155550134')).toBe('(415) 555-0134')
})
