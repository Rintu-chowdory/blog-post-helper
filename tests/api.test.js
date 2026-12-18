import { describe, expect, it, vi } from 'vitest'
import { ApiError, apiBase, complete, fetchModels } from '../src/api.js'
import { BUILTIN_MODELS, DEFAULT_MODEL, WORKER_URL } from '../src/config.js'

const location = { origin: 'https://blog-post-helper.vercel.app', protocol: 'https:' }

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
  jsonResponse({ model: DEFAULT_MODEL, choices: [{ message: { content } }] })

describe('apiBase', () => {
  it('uses the same-origin api route over http(s)', () => {
    expect(apiBase(location)).toBe('https://blog-post-helper.vercel.app/api')
  })

  it('returns null on static hosting', () => {
    expect(apiBase({ origin: 'null', protocol: 'file:' })).toBeNull()
    expect(apiBase(null)).toBeNull()
  })
})

describe('apiBase override', () => {
  it('honours a configured api base for static hosts', async () => {
    globalThis.BLOG_HELPER_CONFIG = { apiBase: 'https://helper.vercel.app/api/' }
    vi.resetModules()
    const fresh = await import('../src/api.js')
    expect(fresh.apiBase(location)).toBe('https://helper.vercel.app/api')
    delete globalThis.BLOG_HELPER_CONFIG
    vi.resetModules()
  })
})

describe('complete', () => {
  it('calls Groq directly when a key is supplied', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(completion('with key'))
    const result = await complete({ prompt: 'p', model: DEFAULT_MODEL, apiKey: 'gsk_test', fetchImpl })
    expect(fetchImpl).toHaveBeenCalledTimes(1)
    expect(fetchImpl.mock.calls[0][0]).toBe('https://api.groq.com/openai/v1/chat/completions')
    expect(fetchImpl.mock.calls[0][1].headers.Authorization).toBe('Bearer gsk_test')
    expect(result).toMatchObject({ text: 'with key', via: 'groq-direct' })
  })

  it('reports a rejected key without retrying', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({ error: { message: 'Invalid API Key' } }, 401))
    await expect(complete({ prompt: 'p', model: DEFAULT_MODEL, apiKey: 'bad', fetchImpl })).rejects.toMatchObject({
      kind: 'key',
    })
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })

  it('posts to the serverless route first', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(completion('hello'))
    const result = await complete({ prompt: 'p', model: DEFAULT_MODEL, fetchImpl, location })

    expect(fetchImpl).toHaveBeenCalledTimes(1)
    expect(fetchImpl.mock.calls[0][0]).toBe('https://blog-post-helper.vercel.app/api/generate')
    expect(JSON.parse(fetchImpl.mock.calls[0][1].body)).toMatchObject({
      model: DEFAULT_MODEL,
      messages: [{ role: 'user', content: 'p' }],
    })
    expect(result).toEqual({ text: 'hello', model: DEFAULT_MODEL, via: 'serverless' })
  })

  it('falls back to the worker when there is no serverless route', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ error: 'Not found' }, 404))
      .mockResolvedValueOnce(completion('from worker'))

    const result = await complete({ prompt: 'p', model: DEFAULT_MODEL, fetchImpl, location })
    expect(fetchImpl.mock.calls[1][0]).toBe(WORKER_URL)
    expect(result.text).toBe('from worker')
    expect(result.via).toBe('worker')
  })

  it('skips the serverless route entirely on static hosts', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(completion('static'))
    const result = await complete({
      prompt: 'p',
      model: DEFAULT_MODEL,
      fetchImpl,
      location: { origin: 'null', protocol: 'file:' },
    })
    expect(fetchImpl.mock.calls[0][0]).toBe(WORKER_URL)
    expect(result.text).toBe('static')
  })

  it('retries a rate limit and then succeeds', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ error: { message: 'slow down' } }, 429))
      .mockResolvedValueOnce(completion('second try'))

    const result = await complete({
      prompt: 'p',
      model: DEFAULT_MODEL,
      fetchImpl,
      retryDelays: [0],
      location,
    })
    expect(fetchImpl).toHaveBeenCalledTimes(2)
    expect(result.text).toBe('second try')
  })

  it('explains a retired model instead of retrying', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(jsonResponse({ error: { message: 'The model `x` does not exist' } }, 404))

    await expect(
      complete({ prompt: 'p', model: 'x', fetchImpl, retryDelays: [0], location }),
    ).rejects.toMatchObject({ kind: 'model' })
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })

  it('turns a network failure into a CORS hint', async () => {
    const fetchImpl = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'))
    await expect(
      complete({ prompt: 'p', model: DEFAULT_MODEL, fetchImpl, retryDelays: [], location }),
    ).rejects.toMatchObject({ kind: 'network' })
  })

  it('reports timeouts', async () => {
    const fetchImpl = vi.fn().mockImplementation(
      (_url, options) =>
        new Promise((_resolve, reject) => {
          options.signal.addEventListener('abort', () => {
            const error = new Error('aborted')
            error.name = 'AbortError'
            reject(error)
          })
        }),
    )

    await expect(
      complete({ prompt: 'p', model: DEFAULT_MODEL, fetchImpl, timeoutMs: 10, retryDelays: [], location }),
    ).rejects.toMatchObject({ kind: 'timeout' })
  })

  it('rejects an empty reply', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({ choices: [{ message: { content: '' } }] }))
    await expect(
      complete({ prompt: 'p', model: DEFAULT_MODEL, fetchImpl, retryDelays: [], location }),
    ).rejects.toMatchObject({ kind: 'empty' })
  })

  it('marks rate limits as retryable', () => {
    const error = new ApiError('slow down', { kind: 'rate-limit', retryable: true })
    expect(error.retryable).toBe(true)
    expect(error.name).toBe('ApiError')
  })
})

describe('fetchModels', () => {
  it('reads the live list from the api route', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      jsonResponse({ models: [{ id: 'openai/gpt-oss-120b', label: 'GPT-OSS 120B' }] }),
    )
    const result = await fetchModels({ fetchImpl, location })
    expect(result.source).toBe('live')
    expect(result.models[0].id).toBe('openai/gpt-oss-120b')
  })

  it('lists models straight from Groq with a key', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      jsonResponse({ data: [{ id: 'openai/gpt-oss-120b' }, { id: 'qwen/qwen3.8-27b' }] }),
    )
    const result = await fetchModels({ apiKey: 'gsk_test', fetchImpl })
    expect(result.source).toBe('groq')
    expect(result.models.map((m) => m.id)).toEqual(['openai/gpt-oss-120b', 'qwen/qwen3.8-27b'])
    expect(fetchImpl.mock.calls[0][1].headers.Authorization).toBe('Bearer gsk_test')
  })

  it('falls back to the built-in list', async () => {
    const fetchImpl = vi.fn().mockRejectedValue(new TypeError('offline'))
    const result = await fetchModels({ fetchImpl, location })
    expect(result).toEqual({ models: BUILTIN_MODELS, source: 'fallback' })
  })
})
