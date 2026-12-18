/**
 * Endpoint and model defaults.
 *
 * The Cloudflare Worker in front of Groq only answers with
 * `Access-Control-Allow-Origin: https://rintuchowdory.github.io`, so a browser
 * on any other domain is blocked by CORS. The bundled serverless function in
 * `api/` forwards requests server-side to avoid that; the direct URL below is
 * only the fallback for static hosting (e.g. GitHub Pages).
 */
export const WORKER_URL = 'https://groq-proxy.chowdoryrintu.workers.dev'

/** Used when the worker's /models endpoint cannot be reached. */
export const BUILTIN_MODELS = [
  { id: 'openai/gpt-oss-120b', label: 'GPT-OSS 120B', desc: 'Flagship quality, open-weight' },
  { id: 'openai/gpt-oss-20b', label: 'GPT-OSS 20B', desc: 'Fast & light' },
  { id: 'qwen/qwen3.8-27b', label: 'Qwen3 27B', desc: 'Strong reasoning' },
]

/**
 * A static host (e.g. GitHub Pages) has no /api routes. Set
 * `window.BLOG_HELPER_CONFIG = { apiBase: 'https://your-app.vercel.app/api' }`
 * in the page to send requests to a deployed copy of the functions instead.
 */
export const CONFIGURED_API_BASE = globalThis.BLOG_HELPER_CONFIG?.apiBase || null

export const DEFAULT_MODEL = 'openai/gpt-oss-120b'

export const REQUEST_TIMEOUT_MS = 45000
export const RETRY_DELAYS_MS = [800, 2000]

export const STORAGE = {
  theme: 'bph.theme',
  accent: 'bph.accent',
  settings: 'bph.settings',
  drafts: 'bph.last-drafts',
  topics: 'bph.recent-topics',
  apiKey: 'bph.api-key',
}
