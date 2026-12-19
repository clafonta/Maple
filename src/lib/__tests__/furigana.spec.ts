import { describe, expect, it } from 'vitest'
import { rubyBase, rubyParts, rubyReading } from '../furigana'

describe('furigana', () => {
  it('splits kanji and their readings', () => {
    expect(rubyParts('食[た]べる')).toEqual([{ text: '食', ruby: 'た' }, { text: 'べる' }])
    expect(rubyParts('私は 日本[にほん]が 好[す]き')).toEqual([
      { text: '私は' },
      { text: '日本', ruby: 'にほん' },
      { text: 'が' },
      { text: '好', ruby: 'す' },
      { text: 'き' },
    ])
  })

  it('keeps a space after English', () => {
    expect(rubyBase('I like 日本[にほん]')).toBe('I like 日本')
  })

  it('leaves other brackets alone', () => {
    expect(rubyParts('array[0]')).toEqual([{ text: 'array[0]' }])
    expect(rubyParts('[...]')).toEqual([{ text: '[...]' }])
    expect(rubyParts('[H+]')).toEqual([{ text: '[H+]' }])
  })

  it('gives the kanji or the kana', () => {
    expect(rubyBase(' 日本語[にほんご]を 話[はな]す')).toBe('日本語を話す')
    expect(rubyReading(' 日本語[にほんご]を 話[はな]す')).toBe('にほんごをはなす')
  })
})
