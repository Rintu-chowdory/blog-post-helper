# Blog Post Helper

Give it a topic and it writes an introduction to open your post with. Pick a tone, a length, an
output language and whether you want one take or three, then refine and copy.

Live: https://blog-post-helper.vercel.app

## How it works

```
browser  →  /api/generate  →  Cloudflare Worker  →  Groq
```

The browser never calls Groq directly. The worker in front of it only answers with
`Access-Control-Allow-Origin: https://rintuchowdory.github.io`, so any other origin is blocked by
CORS. The two functions in `api/` forward the request server-side, which sidesteps that entirely
and keeps the endpoint out of the page source.

If the site is opened from a plain static host (no `api/`), the client falls back to calling the
worker directly. That only works from an origin the worker allows.

Models are read from the worker's `/models` endpoint at load time, with a built-in list as
fallback, so a retired model shows up as a choice problem rather than a broken app.

## API key

The page works without any setup through the shared proxy, but that proxy is restricted and may be
down. Open **API key**, paste a Groq key (`gsk_...`) and save: the key is kept in this browser's
localStorage only, and the page then calls `api.groq.com` directly (Groq sends
`Access-Control-Allow-Origin: *`, so the browser may do that). Nothing is committed.

For a deployment with serverless functions (Vercel), set `GROQ_API_KEY` in the project's environment
instead and every visitor shares that key without ever seeing it.

## Run it locally

```bash
npm install
npm run dev          # http://127.0.0.1:4173 — static files + /api handlers
```

`npm run dev` runs `dev-server.mjs`, which serves the page and mounts the same handlers Vercel
runs, so local behaviour matches production.

## Tests

```bash
npm test             # 73 tests
npm run verify       # same, as the gate
```

Coverage: JSON extraction and repair, prompt building, the API client (serverless first, worker
fallback, retries, rate limits, timeouts, offline), storage, the serverless handlers, and the real
`index.html` booted in jsdom with a mocked model.

## Layout

| Path | What it is |
| --- | --- |
| `index.html` | Markup and the no-flash theme script |
| `styles.css` | All styling, terminal theme, light/dark, four accents |
| `src/app.js` | UI wiring: generate, refine, copy, persistence |
| `src/api.js` | Model client: timeouts, retries, error classification |
| `src/prompts.js` | Prompt builders and the option tables |
| `src/parse.js` | Tolerant JSON parsing, word count, escaping |
| `src/storage.js` | localStorage for settings, last draft, recent topics |
| `api/generate.js` | `POST /api/generate` → worker |
| `api/models.js` | `GET /api/models` → worker |
| `dev-server.mjs` | Local server that mounts the handlers |

## Deploy

Vercel picks it up with no configuration: static files from the repo root, `api/*.js` as Node
functions. The functions send `Access-Control-Allow-Origin: *`, so any host may call them.

GitHub Pages serves this repo from `main` at
<https://rintu-chowdory.github.io/blog-post-helper/>, but Pages cannot run functions, so the page
falls back to calling the worker directly. That fallback currently fails: the worker answers with

```
Access-Control-Allow-Origin: https://rintuchowdory.github.io
```

while the real origin is `https://rintu-chowdory.github.io` (with a hyphen). The allowlist value
looks like a typo, so no browser origin matches it. Two ways out, either is enough:

1. Fix the allowed origin in the worker (one line in its CORS headers) and the Pages copy works.
2. Deploy the Vercel project from this repo and use that URL; the `/api` functions make the
   browser same-origin, so no allowlist is involved.

A third option for any static host: point it at a deployed copy of the functions with

```html
<script>window.BLOG_HELPER_CONFIG = { apiBase: 'https://your-app.vercel.app/api' }</script>
```

## Behaviour notes

- Enter generates, `⌘`/`Ctrl` + `Enter` works anywhere.
- The theme follows your OS until you toggle it, then it sticks.
- Settings, the last draft and your five most recent topics survive a reload.
- If the model returns fewer variants than asked for, the app asks once for the missing ones.
- Copy falls back to `execCommand` when the Clipboard API is unavailable or blocked.
