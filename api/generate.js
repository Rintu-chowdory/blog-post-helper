import { callWorker, sendJson } from './_worker.js'

/**
 * POST /api/generate
 * Body: { model, messages, temperature }
 * Forwards to the Groq proxy so the browser never talks to it directly.
 */
export default async function handler(req, res) {
  if (req.method === 'OPTIONS') {
    res.statusCode = 204
    res.setHeader('Access-Control-Allow-Origin', '*')
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type')
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS')
    res.end()
    return
  }

  if (req.method !== 'POST') {
    sendJson(res, 405, { error: { message: 'Use POST.' } })
    return
  }

  let payload = req.body
  if (typeof payload === 'string') {
    try {
      payload = JSON.parse(payload)
    } catch {
      sendJson(res, 400, { error: { message: 'Body must be JSON.' } })
      return
    }
  }

  if (!payload?.messages?.length || !payload?.model) {
    sendJson(res, 400, { error: { message: 'model and messages are required.' } })
    return
  }

  try {
    const { status, body } = await callWorker('', {
      method: 'POST',
      body: JSON.stringify({
        model: payload.model,
        messages: payload.messages,
        temperature: payload.temperature ?? 0.7,
      }),
    })
    sendJson(res, status, body)
  } catch (error) {
    const timedOut = error?.name === 'AbortError'
    sendJson(res, timedOut ? 504 : 502, {
      error: { message: timedOut ? 'The model took too long to answer.' : 'Could not reach the model proxy.' },
    })
  }
}
