import {
  BUILTIN_MODELS,
  CONFIGURED_API_BASE,
  REQUEST_TIMEOUT_MS,
  RETRY_DELAYS_MS,
  WORKER_URL,
} from './config.js'

export class ApiError extends Error {
  constructor(message, { kind = 'error', status = 0, retryable = false } = {}) {
    super(message)
    this.name = 'ApiError'
    this.kind = kind
    this.status = status
    this.retryable = retryable
  }
}

/** Same-origin API route when the site is served by Vercel; null when static. */
export function apiBase(location = globalThis.location) {
  if (CONFIGURED_API_BASE) return CONFIGURED_API_BASE.replace(/\/$/, '')
  if (!location || !/^https?:$/.test(location.protocol)) return null
  return `${location.origin}/api`
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function request(url, options, { timeoutMs = REQUEST_TIMEOUT_MS, fetchImpl = globalThis.fetch } = {}) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)

  try {
    return await fetchImpl(url, { ...options, signal: controller.signal })
  } finally {
    clearTimeout(timer)
  }
}

function describeHttpError(status, payload) {
  const upstream = payload?.error?.message || payload?.message || ''
  if (status === 429) {
    return new ApiError('The model is rate limited right now. Give it a few seconds.', {
      kind: 'rate-limit',
      status,
      retryable: true,
    })
  }
  if (status === 404 && /model/i.test(upstream)) {
    return new ApiError(`That model is no longer available upstream (${upstream}).`, {
      kind: 'model',
      status,
    })
  }
  if (status >= 500) {
    return new ApiError('The proxy had a server error.', { kind: 'server', status, retryable: true })
  }
  return new ApiError(upstream || `Request failed (${status}).`, { kind: 'http', status })
}

function readErrorBody(response) {
  return response
    .clone()
    .json()
    .catch(() => null)
}

/** POST a prompt to the model, retrying transient failures. */
export async function complete({
  prompt,
  model,
  temperature = 0.7,
  fetchImpl = globalThis.fetch,
  retryDelays = RETRY_DELAYS_MS,
  timeoutMs = REQUEST_TIMEOUT_MS,
  location = globalThis.location,
} = {}) {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new ApiError('You appear to be offline.', { kind: 'offline' })
  }

  const body = JSON.stringify({
    model,
    messages: [{ role: 'user', content: prompt }],
    temperature,
  })

  const base = apiBase(location)
  const attempts = []

  if (base) attempts.push({ url: `${base}/generate`, via: 'serverless' })
  attempts.push({ url: WORKER_URL, via: 'direct' })

  let lastError = null

  for (const attempt of attempts) {
    for (let tryIndex = 0; tryIndex <= retryDelays.length; tryIndex += 1) {
      try {
        const response = await request(
          attempt.url,
          { method: 'POST', headers: { 'Content-Type': 'application/json' }, body },
          { timeoutMs, fetchImpl },
        )

        if (!response.ok) {
          const payload = await readErrorBody(response)
          const upstreamError = Boolean(payload?.error?.message || payload?.message)

          // No serverless function on this host (static hosting): try the worker.
          if (
            attempt.via === 'serverless' &&
            (response.status === 404 || response.status === 405) &&
            !upstreamError
          ) {
            lastError = new ApiError('No serverless route here.', {
              kind: 'no-route',
              status: response.status,
            })
            break
          }

          const error = describeHttpError(response.status, payload)
          if (error.retryable && tryIndex < retryDelays.length) {
            await sleep(retryDelays[tryIndex])
            continue
          }
          throw error
        }

        const data = await response.json()
        const text = data?.choices?.[0]?.message?.content?.trim()
        if (!text) {
          throw new ApiError('The model returned an empty reply.', { kind: 'empty', retryable: true })
        }
        return { text, model: data?.model || model, via: attempt.via }
      } catch (error) {
        if (error instanceof ApiError && !error.retryable) throw error
        if (error?.name === 'AbortError') {
          lastError = new ApiError('The request timed out.', { kind: 'timeout', retryable: true })
        } else if (error instanceof ApiError) {
          lastError = error
        } else {
          lastError = new ApiError(
            error?.message || 'The request failed. This is usually CORS or a dropped connection.',
            { kind: 'network', retryable: true },
          )
        }
        if (tryIndex < retryDelays.length) {
          await sleep(retryDelays[tryIndex])
          continue
        }
        break
      }
    }
  }

  throw lastError || new ApiError('Could not reach the model.')
}

/** Fetch the model list from the proxy, falling back to the built-in list. */
export async function fetchModels({ fetchImpl = globalThis.fetch, location = globalThis.location } = {}) {
  const base = apiBase(location)
  const urls = []
  if (base) urls.push(`${base}/models`)
  urls.push(`${WORKER_URL}/models`)

  for (const url of urls) {
    try {
      const response = await request(url, { method: 'GET' }, { timeoutMs: 8000, fetchImpl })
      if (!response.ok) continue
      const data = await response.json()
      const models = (data?.models || []).filter((model) => model?.id)
      if (models.length) return { models, source: 'live' }
    } catch {
      // try the next source
    }
  }

  return { models: BUILTIN_MODELS, source: 'fallback' }
}
