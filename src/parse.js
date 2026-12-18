/**
 * Turning whatever the model returned into usable drafts.
 * Models like to wrap JSON in fences or add a sentence of preamble, so the
 * parser looks for the first balanced object instead of trusting the payload.
 */

/** Remove ```json fences and stray backticks. */
export function stripFences(text) {
  return String(text)
    .replace(/^\s*```[a-zA-Z]*\s*/g, '')
    .replace(/\s*```\s*$/g, '')
    .trim()
}

/**
 * Find the first balanced {...} block, ignoring braces inside strings.
 * Returns null when the text contains no object.
 */
export function findJsonObject(text) {
  const source = String(text)
  const start = source.indexOf('{')
  if (start === -1) return null

  let depth = 0
  let inString = false
  let escaped = false

  for (let i = start; i < source.length; i += 1) {
    const char = source[i]

    if (inString) {
      if (escaped) escaped = false
      else if (char === '\\') escaped = true
      else if (char === '"') inString = false
      continue
    }

    if (char === '"') inString = true
    else if (char === '{') depth += 1
    else if (char === '}') {
      depth -= 1
      if (depth === 0) return source.slice(start, i + 1)
    }
  }

  return null
}

/** Trailing commas are the most common way a model breaks JSON. */
function repairJson(text) {
  return text.replace(/,\s*([}\]])/g, '$1')
}

/** Parse the model's reply into an object, or null when that is impossible. */
export function parseReply(raw) {
  if (!raw || typeof raw !== 'string') return null

  const candidates = [stripFences(raw), findJsonObject(raw), findJsonObject(stripFences(raw))]
    .filter(Boolean)
    .map(repairJson)

  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(candidate)
      if (parsed && typeof parsed === 'object') return parsed
    } catch {
      // try the next candidate
    }
  }

  return null
}

/** Normalise the model payload into { title, intros: string[] }. */
export function toDrafts(raw, { expected = 1 } = {}) {
  const parsed = parseReply(raw)

  if (!parsed) {
    // The model ignored the JSON request; keep the prose rather than losing it.
    const text = stripFences(String(raw || '')).trim()
    if (!text) return { title: '', intros: [] }
    return { title: '', intros: [text] }
  }

  const title = typeof parsed.title === 'string' ? parsed.title.trim() : ''

  let intros = parsed.intros ?? parsed.introductions ?? parsed.drafts ?? parsed.intro
  if (typeof intros === 'string') intros = [intros]
  if (!Array.isArray(intros)) intros = []

  intros = intros
    .map((item) => (typeof item === 'string' ? item.trim() : ''))
    .filter(Boolean)
    .slice(0, Math.max(expected, 3))

  return { title, intros }
}

export function countWords(text) {
  return String(text).trim().split(/\s+/).filter(Boolean).length
}

/** Escape for safe insertion into innerHTML. */
export function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

/** Escape and keep line breaks, which the model often includes. */
export function escapeMultiline(value) {
  return escapeHtml(value).replace(/\r?\n/g, '<br>')
}
