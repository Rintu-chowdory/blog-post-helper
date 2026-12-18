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
functions. Any other host needs either the same `/api/generate` + `/api/models` routes or an
allowlisted origin in the worker.

## Behaviour notes

- Enter generates, `⌘`/`Ctrl` + `Enter` works anywhere.
- The theme follows your OS until you toggle it, then it sticks.
- Settings, the last draft and your five most recent topics survive a reload.
- If the model returns fewer variants than asked for, the app asks once for the missing ones.
- Copy falls back to `execCommand` when the Clipboard API is unavailable or blocked.
