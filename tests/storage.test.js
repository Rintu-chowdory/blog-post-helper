import { beforeEach, describe, expect, it } from 'vitest'
import { STORAGE } from '../src/config.js'
import {
  loadAccent,
  loadDrafts,
  loadSettings,
  loadTheme,
  loadTopics,
  rememberTopic,
  saveAccent,
  saveDrafts,
  saveSettings,
  saveTheme,
} from '../src/storage.js'

const defaults = { tone: 'casual', length: 100, variants: false, language: 'en', model: 'm' }

beforeEach(() => {
  localStorage.clear()
})

describe('settings', () => {
  it('returns defaults when nothing is stored', () => {
    expect(loadSettings(defaults)).toEqual(defaults)
  })

  it('round-trips and merges unknown defaults', () => {
    saveSettings({ ...defaults, tone: 'punchy', variants: true })
    expect(loadSettings({ ...defaults, extra: 'kept' })).toEqual({
      ...defaults,
      extra: 'kept',
      tone: 'punchy',
      variants: true,
    })
  })

  it('survives corrupt json', () => {
    localStorage.setItem(STORAGE.settings, '{not json')
    expect(loadSettings(defaults)).toEqual(defaults)
  })
})

describe('drafts', () => {
  it('returns null when empty', () => {
    expect(loadDrafts()).toBeNull()
  })

  it('round-trips drafts', () => {
    saveDrafts({ title: 'T', intros: ['A', 'B'], topic: 'x', model: 'm' })
    expect(loadDrafts()).toEqual({ title: 'T', intros: ['A', 'B'], topic: 'x', model: 'm' })
  })

  it('ignores drafts without intros', () => {
    localStorage.setItem(STORAGE.drafts, JSON.stringify({ title: 'T', intros: [] }))
    expect(loadDrafts()).toBeNull()
  })
})

describe('recent topics', () => {
  it('keeps the newest first and de-duplicates', () => {
    let topics = rememberTopic('alpha', [])
    topics = rememberTopic('beta', topics)
    topics = rememberTopic('alpha', topics)
    expect(topics).toEqual(['alpha', 'beta'])
  })

  it('caps the list at five', () => {
    let topics = []
    ;['a', 'b', 'c', 'd', 'e', 'f'].forEach((topic) => {
      topics = rememberTopic(topic, topics)
    })
    expect(topics).toHaveLength(5)
    expect(loadTopics()[0]).toBe('f')
  })

  it('ignores blank topics', () => {
    expect(rememberTopic('   ', ['a'])).toEqual(['a'])
  })
})

describe('theme', () => {
  it('persists mode and accent', () => {
    saveTheme('light')
    saveAccent('rose')
    expect(loadTheme()).toBe('light')
    expect(loadAccent()).toBe('rose')
  })

  it('returns null before anything is stored', () => {
    expect(loadTheme()).toBeNull()
    expect(loadAccent()).toBeNull()
  })
})
