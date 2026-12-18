import { describe, expect, it } from 'vitest'
import { LANGUAGES, LENGTHS, TONES, introPrompt, refinePrompt, toMarkdown } from '../src/prompts.js'

describe('introPrompt', () => {
  it('asks for one intro by default', () => {
    const prompt = introPrompt({ topic: 'home labs', tone: 'casual', length: 100 })
    expect(prompt).toContain('a blog post introduction of about 100 words')
    expect(prompt).toContain('"home labs"')
    expect(prompt).toContain('Tone: casual')
    expect(prompt).toContain('{"title": "...", "intros": ["..."]}')
  })

  it('asks for three intros when variants are on', () => {
    const prompt = introPrompt({ topic: 'x', tone: 'punchy', length: 50, variants: 3 })
    expect(prompt).toContain('3 distinct blog post introductions')
    expect(prompt).toContain('"intros": ["...", "...", "..."]')
  })

  it('switches the language instruction', () => {
    expect(introPrompt({ topic: 'x', tone: 't', length: 50, language: 'German' })).toContain('Write in German')
    expect(introPrompt({ topic: 'x', tone: 't', length: 50, language: 'English' })).toContain('Write in English')
  })

  it('forbids markdown and clichés', () => {
    const prompt = introPrompt({ topic: 'x', tone: 't', length: 50 })
    expect(prompt).toContain('Do not use markdown')
    expect(prompt).toContain('clichés')
  })
})

describe('refinePrompt', () => {
  it('embeds the draft and the instruction', () => {
    const prompt = refinePrompt({ draft: 'Old text', instruction: 'make it punchier' })
    expect(prompt).toContain('"Old text"')
    expect(prompt).toContain('"make it punchier"')
    expect(prompt).toContain('{"intro": "..."}')
  })
})

describe('toMarkdown', () => {
  it('writes a title and one paragraph', () => {
    expect(toMarkdown({ title: 'Hello', intros: ['Body'] })).toBe('# Hello\n\nBody')
  })

  it('labels variants', () => {
    const md = toMarkdown({ title: '', intros: ['A', 'B'] })
    expect(md).toBe('## Variant 1\n\nA\n\n## Variant 2\n\nB')
  })
})

describe('option tables', () => {
  it('exposes five tones and four lengths', () => {
    expect(TONES).toHaveLength(5)
    expect(LENGTHS).toEqual([50, 100, 150, 200])
    expect(LANGUAGES.map((language) => language.id)).toEqual(['en', 'de'])
  })
})
