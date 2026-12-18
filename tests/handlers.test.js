import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import generate from '../api/generate.js'
import models from '../api/models.js'

const jsonResponse = (body, status = 200) => ({
  ok: status >= 200 && status < 300,
  status,
  text: async () => JSON.stringify(body),
})

function fakeRes() {
  const res = {
    statusCode: 0,
    headers: {},
    body: '',
    setHeader(key, value) {
      this.headers[key] = value
    },
    end(chunk) {
      this.body = chunk || ''
    },
  }
  return res
}

const readJson = (res) => JSON.parse(res.body)

beforeEach(() => {
  globalThis.fetch = vi.fn()
  delete process.env.GROQ_API_KEY
  delete process.env.GROQ_API_KEY_4
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('POST /api/generate', () => {
  it('forwards the prompt upstream and returns the completion', async () => {
    globalThis.fetch.mockResolvedValue(
      jsonResponse({ model: 'openai/gpt-oss-120b', choices: [{ message: { content: 'hi' } }] }),
    )

    const req = {
      method: 'POST',
      body: JSON.stringify({
        model: 'openai/gpt-oss-120b',
        messages: [{ role: 'user', content: 'p' }],
        temperature: 0.7,
      }),
    }
    const res = fakeRes()

    await generate(req, res)

    expect(res.statusCode).toBe(200)
    expect(readJson(res).choices[0].message.content).toBe('hi')
    const [url, init] = globalThis.fetch.mock.calls[0]
    expect(url).toBe('https://groq-proxy.chowdoryrintu.workers.dev')
    expect(JSON.parse(init.body)).toMatchObject({ model: 'openai/gpt-oss-120b', temperature: 0.7 })
  })

  it('rejects a body without model or messages', async () => {
    const res = fakeRes()
    await generate({ method: 'POST', body: JSON.stringify({ model: 'x' }) }, res)
    expect(res.statusCode).toBe(400)
    expect(readJson(res).error.message).toContain('messages')
  })

  it('passes upstream failures through', async () => {
    globalThis.fetch.mockResolvedValue(
      jsonResponse({ error: { message: 'model gone' } }, 404),
    )
    const res = fakeRes()
    await generate(
      { method: 'POST', body: JSON.stringify({ model: 'x', messages: [{ role: 'user', content: 'p' }] }) },
      res,
    )
    expect(res.statusCode).toBe(404)
    expect(readJson(res).error.message).toBe('model gone')
  })

  it('reports an unreachable proxy', async () => {
    globalThis.fetch.mockRejectedValue(new TypeError('fetch failed'))
    const res = fakeRes()
    await generate(
      { method: 'POST', body: JSON.stringify({ model: 'x', messages: [{ role: 'user', content: 'p' }] }) },
      res,
    )
    expect(res.statusCode).toBe(502)
    expect(readJson(res).error.message).toContain('proxy')
  })

  it('answers the preflight with permissive CORS headers', async () => {
    const res = fakeRes()
    await generate({ method: 'OPTIONS' }, res)
    expect(res.statusCode).toBe(204)
    expect(res.headers['Access-Control-Allow-Origin']).toBe('*')
    expect(res.headers['Access-Control-Allow-Methods']).toContain('POST')
  })

  it('refuses other methods', async () => {
    const res = fakeRes()
    await generate({ method: 'GET' }, res)
    expect(res.statusCode).toBe(405)
  })
})

describe('GET /api/models', () => {
  it('returns the upstream model list', async () => {
    globalThis.fetch.mockResolvedValue(jsonResponse({ models: [{ id: 'openai/gpt-oss-120b' }] }))
    const res = fakeRes()
    await models({ method: 'GET' }, res)
    expect(res.statusCode).toBe(200)
    expect(res.headers['Access-Control-Allow-Origin']).toBe('*')
    expect(readJson(res).models[0].id).toBe('openai/gpt-oss-120b')
    expect(globalThis.fetch.mock.calls[0][0]).toBe(
      'https://groq-proxy.chowdoryrintu.workers.dev/models',
    )
  })

  it('reports an unreachable proxy', async () => {
    globalThis.fetch.mockRejectedValue(new Error('boom'))
    const res = fakeRes()
    await models({ method: 'GET' }, res)
    expect(res.statusCode).toBe(502)
  })
})
