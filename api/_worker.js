/**
 * Shared upstream call for the serverless functions.
 * Vercel runs this on the server, so the worker's restrictive CORS header and
 * the Groq key never reach the browser.
 */
import { WORKER_URL } from '../src/config.js'

export async function callWorker(path = '', init = {}) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 45000)

  try {
    const response = await fetch(`${WORKER_URL}${path}`, {
      ...init,
      signal: controller.signal,
      headers: { 'Content-Type': 'application/json', ...(init.headers || {}) },
    })
    const text = await response.text()
    let body = text
    try {
      body = JSON.parse(text)
    } catch {
      // keep the raw text
    }
    return { status: response.status, body }
  } finally {
    clearTimeout(timer)
  }
}

export function sendJson(res, status, payload) {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  // Public, unauthenticated proxy: any static host may call it.
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type')
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
  res.end(JSON.stringify(payload))
}
