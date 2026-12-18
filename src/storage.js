import { STORAGE } from './config.js'

const safeParse = (value, fallback) => {
  if (!value) return fallback
  try {
    return JSON.parse(value)
  } catch {
    return fallback
  }
}

function storage() {
  try {
    return globalThis.localStorage || null
  } catch {
    return null
  }
}

export function loadSettings(defaults) {
  const store = storage()
  const saved = safeParse(store?.getItem(STORAGE.settings), {})
  const settings = { ...defaults }
  Object.keys(defaults).forEach((key) => {
    if (saved[key] !== undefined && saved[key] !== null) settings[key] = saved[key]
  })
  return settings
}

export function saveSettings(settings) {
  try {
    storage()?.setItem(STORAGE.settings, JSON.stringify(settings))
  } catch {
    // storage full or blocked: not worth interrupting the user
  }
}

export function loadDrafts() {
  const saved = safeParse(storage()?.getItem(STORAGE.drafts), null)
  if (!saved || !Array.isArray(saved.intros) || !saved.intros.length) return null
  return {
    title: typeof saved.title === 'string' ? saved.title : '',
    intros: saved.intros.filter((intro) => typeof intro === 'string' && intro.trim()),
    topic: typeof saved.topic === 'string' ? saved.topic : '',
    model: typeof saved.model === 'string' ? saved.model : '',
  }
}

export function saveDrafts(drafts) {
  try {
    storage()?.setItem(STORAGE.drafts, JSON.stringify(drafts))
  } catch {
    // ignore
  }
}

export function loadTopics() {
  const saved = safeParse(storage()?.getItem(STORAGE.topics), [])
  return Array.isArray(saved) ? saved.filter((topic) => typeof topic === 'string').slice(0, 5) : []
}

export function rememberTopic(topic, existing = []) {
  const cleaned = String(topic || '').trim()
  if (!cleaned) return existing
  const next = [cleaned, ...existing.filter((item) => item.toLowerCase() !== cleaned.toLowerCase())].slice(0, 5)
  try {
    storage()?.setItem(STORAGE.topics, JSON.stringify(next))
  } catch {
    // ignore
  }
  return next
}

export function loadTheme() {
  return storage()?.getItem(STORAGE.theme) || null
}

export function saveTheme(mode) {
  try {
    storage()?.setItem(STORAGE.theme, mode)
  } catch {
    // ignore
  }
}

export function loadAccent() {
  return storage()?.getItem(STORAGE.accent) || null
}

export function saveAccent(accent) {
  try {
    storage()?.setItem(STORAGE.accent, accent)
  } catch {
    // ignore
  }
}

export function loadApiKey() {
  try {
    return storage()?.getItem(STORAGE.apiKey) || ''
  } catch {
    return ''
  }
}

export function saveApiKey(key) {
  try {
    if (key) storage()?.setItem(STORAGE.apiKey, key)
    else storage()?.removeItem(STORAGE.apiKey)
  } catch {
    // ignore quota/privacy-mode failures
  }
}
