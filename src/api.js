import { BUILTIN_MODELS, REQUEST_TIMEOUT_MS, RETRY_DELAYS_MS, WORKER_URL } from './config.js'

/** Groq's public API. It sends `Access-Control-Allow-Origin: *`, so a browser
 * may call it directly when the visitor supplies their own key. */
export const GROQ_URL = 'https://api.groq.com/openai/v1'

export class ApiError extends Error {
  constructor(message, { kind = 'unknown', status = 0, retryable = false, cause } = {}) {
    super(message)
    this.name = 'ApiError'
    this.kind = kind
    this.status = status
    this.retryable = retryable
    this.cause = cause
  }
}

/** Same-origin API when the site runs on a host with serverless functions. */
export function apiBase(loc = globalThis.location) {
  const override = globalThis.BLOG_HELPER_CONFIG?.apiBase
  if (override) return String(override).replace(/\/$/, '')
  const origin = loc?.origin || ''
  if (!origin || origin === 'null' || loc?.protocol === 'file:') return null
  return `${origin}/api`
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** Abort a request that runs past the timeout so the UI never hangs. */
async function timedFetch(fetchImpl, url, init, timeoutMs = REQUEST_TIMEOUT_MS) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    return await fetchImpl(url, { ...init, signal: controller.signal })
  } finally {
    clearTimeout(timer)
  }
}

/** Fetch failures arrive as TypeError/AbortError; give them a useful kind. */
function toNetworkError(error) {
  if (error instanceof ApiError) return error
  const timedOut = error?.name === 'AbortError' || /timeout/i.test(error?.message || '')
  return new ApiError(timedOut ? 'The model took too long to answer.' : 'Could not reach the model.', {
    kind: timedOut ? 'timeout' : 'network',
    retryable: true,
    cause: error,
  })
}

async function readJson(response) {
  const text = await response.text()
  if (!text) return null
  try {
    return JSON.parse(text)
  } catch {
    return { raw: text }
  }
}

function describeHttpError(status, payload) {
  const upstream = payload?.error?.message || payload?.message || ''
  const detail = upstream ? ` ${upstream}` : ''

  if (status === 401 || status === 403) {
    return new ApiError('Groq rejected the API key.', { kind: 'key', status })
  }
  if (status === 429) {
    return new ApiError('Rate limit reached, try again in a moment.', { kind: 'rate', status, retryable: true })
  }
  if (status >= 500) {
    return new ApiError(`The model service is having trouble (${status}).`, { kind: 'server', status, retryable: true })
  }
  if (status === 404 && /model/i.test(upstream)) {
    return new ApiError(`That model is not available.${detail}`, { kind: 'model', status })
  }
  return new ApiError(`Request failed (${status}).${detail}`, { kind: 'http', status })
}

/** Fetch the model list straight from Groq using the visitor's key. */
export async function directModels(apiKey, fetchImpl = globalThis.fetch) {
  const response = await fetchImpl(`${GROQ_URL}/models`, {
    headers: { Authorization: `Bearer ${apiKey}` },
  })
  if (!response.ok) throw describeHttpError(response.status, await readJson(response))
  const payload = await readJson(response)
  return (payload?.data || []).map((model) => ({ id: model.id, label: model.id, desc: '' }))
}

async function directComplete({ prompt, model, apiKey, fetchImpl, retryDelays, timeoutMs }) {
  let lastError = new ApiError('The request could not be made.', { kind: 'network' })

  for (let attempt = 0; attempt <= retryDelays.length; attempt += 1) {
    try {
      const response = await timedFetch(fetchImpl, `${GROQ_URL}/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
        body: JSON.stringify({ model, messages: [{ role: 'user', content: prompt }], temperature: 0.7 }),
      }, timeoutMs)

      if (!response.ok) {
        const error = describeHttpError(response.status, await readJson(response))
        lastError = error
        if (!error.retryable) throw error
        await sleep(retryDelays[attempt] ?? 0)
        continue
      }

      const payload = await readJson(response)
      const text = payload?.choices?.[0]?.message?.content
      if (!text) throw new ApiError('The model replied with an empty message.', { kind: 'empty' })
      return { text, model: payload?.model || model, via: 'groq-direct' }
    } catch (error) {
      if (error instanceof ApiError && !error.retryable) throw error
      lastError = toNetworkError(error)
      await sleep(retryDelays[attempt] ?? 0)
    }
  }

  throw lastError
}

async function proxiedComplete({ prompt, model, fetchImpl, retryDelays, location, timeoutMs }) {
  const base = apiBase(location)
  const attempts = [
    ...(base ? [{ via: 'serverless', url: `${base}/generate` }] : []),
    { via: 'worker', url: WORKER_URL },
  ]
  let lastError = new ApiError('The request could not be made.', { kind: 'network' })

  for (const attempt of attempts) {
    for (let tryIndex = 0; tryIndex <= retryDelays.length; tryIndex += 1) {
      try {
        const response = await timedFetch(fetchImpl, attempt.url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            model,
            messages: [{ role: 'user', content: prompt }],
            temperature: 0.7,
          }),
        }, timeoutMs)

        if (!response.ok) {
          const payload = await readJson(response)
          const looksUpstream = Boolean(payload?.error?.message)
          if ((response.status === 404 || response.status === 405) && attempt.via === 'serverless' && !looksUpstream) {
            lastError = new ApiError('No serverless route here.', { kind: 'no-route', status: response.status })
            break
          }
          const error = describeHttpError(response.status, payload)
          lastError = error
          if (!error.retryable) throw error
          await sleep(retryDelays[tryIndex] ?? 0)
          continue
        }

        const payload = await readJson(response)
        const text = payload?.choices?.[0]?.message?.content
        if (!text) throw new ApiError('The model replied with an empty message.', { kind: 'empty' })
        return { text, model: payload?.model || model, via: attempt.via }
      } catch (error) {
        if (error instanceof ApiError && !error.retryable) throw error
        lastError = toNetworkError(error)
        await sleep(retryDelays[tryIndex] ?? 0)
      }
    }
  }

  throw lastError
}

/**
 * Ask for a completion. With a visitor-supplied key the browser talks to Groq
 * directly; otherwise it goes through the same-origin function or the worker.
 */
export async function complete({
  prompt,
  model,
  apiKey,
  fetchImpl = globalThis.fetch,
  retryDelays = RETRY_DELAYS_MS,
  location,
  timeoutMs = REQUEST_TIMEOUT_MS,
}) {
  if (!prompt?.trim()) throw new ApiError('Nothing to send.', { kind: 'empty' })
  if (apiKey) return directComplete({ prompt, model, apiKey, fetchImpl, retryDelays, timeoutMs })
  return proxiedComplete({ prompt, model, fetchImpl, retryDelays, location, timeoutMs })
}

/** Model list for the selector: Groq directly when a key exists, else the proxy. */
export async function fetchModels({ apiKey, fetchImpl = globalThis.fetch, location } = {}) {
  if (apiKey) {
    try {
      const models = await directModels(apiKey, fetchImpl)
      if (models.length) return { models, source: 'groq' }
    } catch {
      return { models: BUILTIN_MODELS, source: 'fallback' }
    }
  }

  const base = apiBase(location)
  if (base) {
    try {
      const response = await fetchImpl(`${base}/models`)
      if (response.ok) {
        const payload = await readJson(response)
        if (Array.isArray(payload?.models) && payload.models.length) return { models: payload.models, source: 'live' }
      }
    } catch {
      // fall through
    }
  }

  try {
    const response = await fetchImpl(`${WORKER_URL}/models`)
    if (response.ok) {
      const payload = await readJson(response)
      if (Array.isArray(payload?.models) && payload.models.length) return { models: payload.models, source: 'live' }
    }
  } catch {
    // fall through
  }

  return { models: BUILTIN_MODELS, source: 'fallback' }
}
