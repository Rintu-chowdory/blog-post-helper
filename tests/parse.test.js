import { describe, expect, it } from 'vitest'
import {
  countWords,
  escapeHtml,
  escapeMultiline,
  findJsonObject,
  parseReply,
  stripFences,
  toDrafts,
} from '../src/parse.js'

describe('stripFences', () => {
  it('removes json fences', () => {
    expect(stripFences('```json\n{"a":1}\n```')).toBe('{"a":1}')
    expect(stripFences('```\n{"a":1}\n```')).toBe('{"a":1}')
  })

  it('leaves plain json alone', () => {
    expect(stripFences('{"a":1}')).toBe('{"a":1}')
  })
})

describe('findJsonObject', () => {
  it('returns the first balanced object', () => {
    expect(findJsonObject('Sure! {"title":"x"} hope that helps')).toBe('{"title":"x"}')
  })

  it('handles nested objects', () => {
    expect(findJsonObject('{"a":{"b":1},"c":2}')).toBe('{"a":{"b":1},"c":2}')
  })

  it('ignores braces inside strings', () => {
    expect(findJsonObject('{"a":"use } here","b":2}')).toBe('{"a":"use } here","b":2}')
  })

  it('ignores escaped quotes', () => {
    const source = '{"a":"say \\"hi\\" }","b":1}'
    expect(findJsonObject(source)).toBe(source)
  })

  it('returns null when there is no object', () => {
    expect(findJsonObject('no json here')).toBeNull()
  })
})

describe('parseReply', () => {
  it('parses a fenced object with preamble', () => {
    const raw = 'Here you go:\n```json\n{"title":"T","intros":["A"]}\n```'
    expect(parseReply(raw)).toEqual({ title: 'T', intros: ['A'] })
  })

  it('repairs trailing commas', () => {
    expect(parseReply('{"title":"T","intros":["A",],}')).toEqual({ title: 'T', intros: ['A'] })
  })

  it('returns null for prose', () => {
    expect(parseReply('just a sentence')).toBeNull()
  })

  it('returns null for empty input', () => {
    expect(parseReply('')).toBeNull()
    expect(parseReply(null)).toBeNull()
  })
})

describe('toDrafts', () => {
  it('reads title and intros', () => {
    expect(toDrafts('{"title":"T","intros":["A","B"]}')).toEqual({ title: 'T', intros: ['A', 'B'] })
  })

  it('accepts a single intro field', () => {
    expect(toDrafts('{"intro":"A"}')).toEqual({ title: '', intros: ['A'] })
  })

  it('keeps prose when the model ignores the JSON request', () => {
    const result = toDrafts('A short intro about home labs.')
    expect(result.intros).toEqual(['A short intro about home labs.'])
  })

  it('drops empty entries and trims', () => {
    expect(toDrafts('{"intros":["  A  ","","   "]}')).toEqual({ title: '', intros: ['A'] })
  })

  it('returns nothing for an empty reply', () => {
    expect(toDrafts('')).toEqual({ title: '', intros: [] })
  })
})

describe('countWords', () => {
  it('counts words', () => {
    expect(countWords('one two three')).toBe(3)
    expect(countWords('  spaced   out  ')).toBe(2)
    expect(countWords('')).toBe(0)
  })
})

describe('escaping', () => {
  it('escapes html', () => {
    expect(escapeHtml('<img src=x onerror="alert(1)">')).toBe(
      '&lt;img src=x onerror=&quot;alert(1)&quot;&gt;',
    )
  })

  it('keeps line breaks as <br>', () => {
    expect(escapeMultiline('a\nb')).toBe('a<br>b')
  })
})
