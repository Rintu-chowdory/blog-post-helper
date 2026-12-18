import { callWorker, sendJson } from './_worker.js'

/** GET /api/models — the model list the proxy currently offers. */
export default async function handler(req, res) {
  if (req.method !== 'GET') {
    sendJson(res, 405, { error: { message: 'Use GET.' } })
    return
  }

  try {
    const { status, body } = await callWorker('/models', { method: 'GET' })
    sendJson(res, status, body)
  } catch {
    sendJson(res, 502, { error: { message: 'Could not reach the model proxy.' } })
  }
}
