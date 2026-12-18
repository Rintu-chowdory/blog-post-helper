/**
 * Local dev server: serves the static files and mounts the same serverless
 * handlers that Vercel runs in production, so `npm run dev` behaves like the
 * deployed site (no CORS problems).
 */
import http from 'node:http'
import fs from 'node:fs/promises'
import path from 'node:path'
import generate from './api/generate.js'
import models from './api/models.js'

const root = process.cwd()
const port = Number(process.env.PORT || 4173)

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
}

const API = {
  '/api/generate': generate,
  '/api/models': models,
}

async function readBody(req) {
  const chunks = []
  for await (const chunk of req) chunks.push(chunk)
  return Buffer.concat(chunks).toString('utf8')
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${port}`)

  const handler = API[url.pathname]
  if (handler) {
    req.body = req.method === 'POST' ? await readBody(req) : undefined
    try {
      await handler(req, res)
    } catch (error) {
      res.statusCode = 500
      res.setHeader('Content-Type', 'application/json; charset=utf-8')
      res.end(JSON.stringify({ error: { message: error.message } }))
    }
    return
  }

  const requested = url.pathname === '/' ? '/index.html' : url.pathname
  const filePath = path.join(root, path.normalize(requested).replace(/^(\.\.[/\\])+/, ''))

  if (!filePath.startsWith(root)) {
    res.statusCode = 403
    res.end('Forbidden')
    return
  }

  try {
    const file = await fs.readFile(filePath)
    res.statusCode = 200
    res.setHeader('Content-Type', TYPES[path.extname(filePath)] || 'application/octet-stream')
    res.setHeader('Cache-Control', 'no-store')
    res.end(file)
  } catch {
    res.statusCode = 404
    res.setHeader('Content-Type', 'text/plain; charset=utf-8')
    res.end('Not found')
  }
})

server.listen(port, '127.0.0.1', () => {
  console.log(`blog-post-helper running at http://127.0.0.1:${port}`)
})
