import fs from 'node:fs'
import path from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { initApp } from '../src/app.js'
import { STORAGE } from '../src/config.js'

const html = fs.readFileSync(path.resolve(process.cwd(), 'index.html'), 'utf8')
const bodyHtml = html
  .match(/<body>([\s\S]*)<\/body>/)[1]
  .replace(/<script[\s\S]*?<\/script>/g, '')
  .trim()

const jsonResponse = (body, status = 200) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => body,
  text: async () => JSON.stringify(body),
  clone() {
    return this
  },
})

const completion = (content) =>
  jsonResponse({ model: 'openai/gpt-oss-120b', choices: [{ message: { content } }] })

const MODELS = { models: [{ id: 'openai/gpt-oss-120b', label: 'GPT-OSS 120B' }] }

function mockFetch(handlers = {}) {
  const fetchImpl = vi.fn(async (url, options = {}) => {
    if (url.endsWith('/models')) return handlers.models ? handlers.models() : jsonResponse(MODELS)
    if (url.endsWith('/generate')) {
      return handlers.generate ? handlers.generate(options) : completion('{"title":"T","intros":["Body"]}')
    }
    throw new Error(`unexpected url ${url}`)
  })
  globalThis.fetch = fetchImpl
  return fetchImpl
}

async function boot() {
  document.body.innerHTML = bodyHtml
  return initApp()
}

const waitFor = (assertion, timeout = 1500) => vi.waitFor(assertion, { timeout, interval: 10 })

beforeEach(() => {
  localStorage.clear()
  document.body.innerHTML = ''
  document.documentElement.setAttribute('data-mode', 'dark')
  document.documentElement.setAttribute('data-accent', 'teal')
  mockFetch()
})

describe('boot', () => {
  it('renders the generator controls', async () => {
    await boot()
    expect(document.getElementById('generateBtn')).toBeTruthy()
    expect(document.getElementById('topic')).toBeTruthy()
    expect(document.getElementById('outputWrap').innerHTML).toBe('')
  })

  it('fills the model list from the proxy', async () => {
    mockFetch({
      models: () =>
        jsonResponse({ models: [{ id: 'openai/gpt-oss-20b', label: 'GPT-OSS 20B' }] }),
    })
    await boot()
    await waitFor(() => {
      expect(document.getElementById('model').options).toHaveLength(1)
      expect(document.getElementById('model').value).toBe('openai/gpt-oss-20b')
    })
  })

  it('restores the theme from storage', async () => {
    localStorage.setItem(STORAGE.theme, 'light')
    await boot()
    expect(document.documentElement.getAttribute('data-mode')).toBe('light')
    expect(document.getElementById('modeBtn').getAttribute('aria-pressed')).toBe('true')
  })
})

describe('generating', () => {
  it('asks for a draft and renders it', async () => {
    const fetchImpl = mockFetch({
      generate: () =>
        completion('{"title":"Powering your lab","intros":["Ever wondered about the bill? It is worth it."]}'),
    })
    await boot()

    document.getElementById('topic').value = 'home labs'
    document.getElementById('generateBtn').click()

    await waitFor(() => expect(document.querySelector('.draft-card')).toBeTruthy())

    expect(document.querySelector('.draft-title').textContent).toBe('Powering your lab')
    expect(document.querySelector('.draft').textContent).toContain('Ever wondered')
    expect(document.querySelector('.word-count').textContent).toContain('9 words')

    const generateCall = fetchImpl.mock.calls.find(([url]) => url.endsWith('/generate'))
    const body = JSON.parse(generateCall[1].body)
    expect(body.messages[0].content).toContain('"home labs"')
  })

  it('renders three variants when the toggle is on', async () => {
    mockFetch({
      generate: () => completion('{"title":"T","intros":["One","Two","Three"]}'),
    })
    await boot()

    document.getElementById('topic').value = 'labs'
    document.getElementById('variantsToggle').checked = true
    document.getElementById('variantsToggle').dispatchEvent(new Event('change'))
    document.getElementById('generateBtn').click()

    await waitFor(() => expect(document.querySelectorAll('.draft-card')).toHaveLength(3))
    expect(document.getElementById('refineTarget')).toBeTruthy()
  })

  it('tops up when the model returns fewer variants than asked', async () => {
    let call = 0
    const fetchImpl = mockFetch({
      generate: () => {
        call += 1
        return call === 1
          ? completion('{"title":"T","intros":["Only one"]}')
          : completion('{"intros":["Second","Third"]}')
      },
    })
    await boot()

    document.getElementById('topic').value = 'labs'
    document.getElementById('variantsToggle').checked = true
    document.getElementById('variantsToggle').dispatchEvent(new Event('change'))
    document.getElementById('generateBtn').click()

    await waitFor(() => expect(document.querySelectorAll('.draft-card')).toHaveLength(3))
    const generateCalls = fetchImpl.mock.calls.filter(([url]) => url.endsWith('/generate'))
    expect(generateCalls).toHaveLength(2)
    expect(JSON.parse(generateCalls[1][1].body).messages[0].content).toContain('Write 2 more')
    expect(document.querySelectorAll('.draft')[2].textContent).toContain('Third')
  })

  it('ignores an empty topic', async () => {
    const fetchImpl = mockFetch()
    await boot()

    document.getElementById('generateBtn').click()
    expect(fetchImpl.mock.calls.some(([url]) => url.endsWith('/generate'))).toBe(false)
    expect(document.getElementById('topic').getAttribute('aria-invalid')).toBe('true')
  })

  it('shows an error and retries successfully', async () => {
    let attempt = 0
    mockFetch({
      generate: () => {
        attempt += 1
        return attempt === 1
          ? jsonResponse({ error: { message: 'bad request' } }, 400)
          : completion('{"title":"T","intros":["Second attempt"]}')
      },
    })
    await boot()

    document.getElementById('topic').value = 'labs'
    document.getElementById('generateBtn').click()

    await waitFor(() => expect(document.querySelector('.error-box')).toBeTruthy())
    expect(document.querySelector('.error-box').textContent).toContain('Couldn')

    document.querySelector('[data-action="retry"]').click()
    await waitFor(() => expect(document.querySelector('.draft-card')).toBeTruthy())
    expect(document.querySelector('.draft').textContent).toContain('Second attempt')
  })

  it('remembers the topic for the recent list', async () => {
    mockFetch({ generate: () => completion('{"title":"T","intros":["A"]}') })
    await boot()

    document.getElementById('topic').value = 'home labs'
    document.getElementById('generateBtn').click()
    await waitFor(() => expect(document.querySelector('.chip')).toBeTruthy())

    expect(document.querySelector('.chip').textContent).toBe('home labs')
    expect(JSON.parse(localStorage.getItem(STORAGE.topics))).toEqual(['home labs'])
  })

  it('saves the last draft so a reload can restore it', async () => {
    mockFetch({ generate: () => completion('{"title":"Kept","intros":["Saved text"]}') })
    await boot()

    document.getElementById('topic').value = 'labs'
    document.getElementById('generateBtn').click()
    await waitFor(() => expect(document.querySelector('.draft-card')).toBeTruthy())

    expect(JSON.parse(localStorage.getItem(STORAGE.drafts))).toMatchObject({
      title: 'Kept',
      intros: ['Saved text'],
      topic: 'labs',
    })
  })
})

describe('refining', () => {
  it('replaces the draft with the refined text', async () => {
    let calls = 0
    mockFetch({
      generate: () => {
        calls += 1
        return calls === 1
          ? completion('{"title":"T","intros":["First draft"]}')
          : completion('{"intro":"Sharper draft"}')
      },
    })
    await boot()

    document.getElementById('topic').value = 'labs'
    document.getElementById('generateBtn').click()
    await waitFor(() => expect(document.querySelector('.draft-card')).toBeTruthy())

    const input = document.getElementById('refineInput')
    input.value = 'make it punchier'
    document.querySelector('[data-action="refine-run"]').click()

    await waitFor(() => expect(document.querySelector('.draft').textContent).toContain('Sharper draft'))
    expect(calls).toBe(2)
  })
})

describe('copying', () => {
  it('copies a draft and confirms', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.assign(navigator, { clipboard: { writeText } })

    mockFetch({ generate: () => completion('{"title":"T","intros":["Copy me"]}') })
    await boot()

    document.getElementById('topic').value = 'labs'
    document.getElementById('generateBtn').click()
    await waitFor(() => expect(document.querySelector('.draft-card')).toBeTruthy())

    const copyButton = document.querySelector('[data-action="copy"]')
    copyButton.click()

    await waitFor(() => expect(copyButton.textContent).toBe('Copied ✓'))
    expect(writeText).toHaveBeenCalledWith('Copy me')
  })

  it('copies the whole thing as markdown', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.assign(navigator, { clipboard: { writeText } })

    mockFetch({ generate: () => completion('{"title":"Title","intros":["Body"]}') })
    await boot()

    document.getElementById('topic').value = 'labs'
    document.getElementById('generateBtn').click()
    await waitFor(() => expect(document.querySelector('.draft-card')).toBeTruthy())

    document.querySelector('[data-action="copy-markdown"]').click()
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('# Title\n\nBody'))
  })
})

describe('restore', () => {
  it('brings back the last draft with a note', async () => {
    localStorage.setItem(
      STORAGE.drafts,
      JSON.stringify({ title: 'Old title', intros: ['Old text'], topic: 'old topic', model: 'm' }),
    )
    await boot()

    expect(document.querySelector('.draft').textContent).toContain('Old text')
    expect(document.querySelector('.restored-note').textContent).toContain('Restored')
    expect(document.getElementById('topic').value).toBe('old topic')
  })

  it('clears everything with start over', async () => {
    localStorage.setItem(
      STORAGE.drafts,
      JSON.stringify({ title: 'T', intros: ['Old text'], topic: 'x', model: 'm' }),
    )
    await boot()

    document.querySelector('[data-action="reset"]').click()
    expect(document.getElementById('outputWrap').innerHTML).toBe('')
  })
})
