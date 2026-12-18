import { ApiError, complete, fetchModels } from './api.js'
import { DEFAULT_MODEL, STORAGE } from './config.js'
import { countWords, escapeHtml, escapeMultiline, toDrafts } from './parse.js'
import { LANGUAGES, TONES, languageLine, introPrompt, refinePrompt, toMarkdown } from './prompts.js'
import {
  loadAccent,
  loadApiKey,
  loadDrafts,
  loadSettings,
  loadTheme,
  loadTopics,
  rememberTopic,
  saveAccent,
  saveApiKey,
  saveDrafts,
  saveSettings,
  saveTheme,
} from './storage.js'

const DEFAULTS = {
  tone: TONES[0].value,
  length: 100,
  variants: false,
  language: 'en',
  model: DEFAULT_MODEL,
}

const formatSeconds = (ms) => `${(ms / 1000).toFixed(1)}s`

export function initApp(doc = document) {
  const el = (id) => doc.getElementById(id)

  const topicInput = el('topic')
  const toneSelect = el('tone')
  const lengthSelect = el('length')
  const languageSelect = el('language')
  const modelSelect = el('model')
  const variantsToggle = el('variantsToggle')
  const btn = el('generateBtn')
  const outputWrap = el('outputWrap')
  const modeBtn = el('modeBtn')
  const swatches = Array.from(doc.querySelectorAll('.swatch'))
  const recentWrap = el('recentTopics')
  const keyInput = el('apiKey')
  const keySave = el('saveKey')
  const keyForget = el('forgetKey')
  const keyStatus = el('keyStatus')

  if (!topicInput || !btn || !outputWrap) return null

  const state = {
    settings: loadSettings(DEFAULTS),
    preferredModel: null,
    drafts: { title: '', intros: [], topic: '' },
    lastAction: null,
    busy: false,
    startedAt: 0,
    modelLabel: '',
    apiKey: loadApiKey(),
    recent: loadTopics(),
  }

  // ---------- theme ----------

  const applyMode = (mode) => {
    doc.documentElement.setAttribute('data-mode', mode)
    modeBtn.setAttribute('aria-pressed', String(mode === 'light'))
    modeBtn.textContent = mode === 'light' ? '◑ mode' : '◐ mode'
    saveTheme(mode)
  }

  const applyAccent = (accent) => {
    doc.documentElement.setAttribute('data-accent', accent)
    swatches.forEach((swatch) => swatch.setAttribute('aria-pressed', String(swatch.dataset.c === accent)))
    saveAccent(accent)
  }

  const initialMode =
    loadTheme() ||
    (globalThis.matchMedia?.('(prefers-color-scheme: light)').matches ? 'light' : 'dark')
  applyMode(initialMode)
  applyAccent(loadAccent() || 'teal')

  modeBtn?.addEventListener('click', () => {
    applyMode(doc.documentElement.getAttribute('data-mode') === 'light' ? 'dark' : 'light')
  })

  swatches.forEach((swatch) => {
    swatch.addEventListener('click', () => applyAccent(swatch.dataset.c))
  })

  // ---------- settings ----------

  const applySettings = () => {
    const { settings } = state
    if (toneSelect) toneSelect.value = settings.tone
    if (lengthSelect) lengthSelect.value = String(settings.length)
    if (languageSelect) languageSelect.value = settings.language
    if (variantsToggle) variantsToggle.checked = Boolean(settings.variants)
    if (modelSelect) modelSelect.value = settings.model
  }

  const readSettings = () => {
    state.preferredModel = modelSelect?.value || state.preferredModel
    state.settings = {
      tone: toneSelect?.value || DEFAULTS.tone,
      length: Number(lengthSelect?.value) || DEFAULTS.length,
      language: languageSelect?.value || DEFAULTS.language,
      variants: Boolean(variantsToggle?.checked),
      model: modelSelect?.value || DEFAULTS.model,
    }
    saveSettings(state.settings)
  }

  applySettings()

  ;[toneSelect, lengthSelect, languageSelect, variantsToggle, modelSelect].forEach((control) => {
    control?.addEventListener('change', readSettings)
  })

  // ---------- api key ----------

  const renderKeyState = () => {
    const hasKey = Boolean(state.apiKey)
    if (keyStatus) {
      keyStatus.textContent = hasKey ? 'using your key · direct to Groq' : 'no key · using the shared proxy'
      keyStatus.dataset.state = hasKey ? 'ok' : 'muted'
    }
    if (keyInput) {
      keyInput.value = hasKey ? '••••••••••••' : ''
      keyInput.placeholder = hasKey ? 'saved in this browser' : 'gsk_…'
    }
    if (keyForget) keyForget.hidden = !hasKey
  }

  const useKey = (key) => {
    state.apiKey = key
    saveApiKey(key)
    renderKeyState()
    refreshModels()
  }

  keySave?.addEventListener('click', () => {
    const typed = keyInput?.value.trim() || ''
    if (!typed || typed.startsWith('•')) {
      if (keyInput) keyInput.focus()
      return
    }
    useKey(typed)
  })

  keyInput?.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault()
      keySave?.click()
    }
  })

  keyForget?.addEventListener('click', () => {
    useKey('')
    if (keyInput) keyInput.value = ''
  })

  // ---------- models ----------

  const fillModels = (models, source) => {
    if (!modelSelect || !models.length) return
    const current = state.preferredModel || state.settings.model
    modelSelect.innerHTML = models
      .map((model) => `<option value="${escapeHtml(model.id)}">${escapeHtml(model.label || model.id)}</option>`)
      .join('')
    const hasCurrent = models.some((model) => model.id === current)
    modelSelect.value = hasCurrent ? current : models[0].id
    state.settings.model = modelSelect.value
    state.preferredModel = modelSelect.value
    modelSelect.title = source === 'live' ? 'Model list from the proxy' : 'Built-in model list'
    saveSettings(state.settings)
  }

  const refreshModels = () => {
    fetchModels({ apiKey: state.apiKey })
      .then(({ models, source }) => fillModels(models, source))
      .catch(() => {})
  }

  fillModels([{ id: DEFAULTS.model, label: 'GPT-OSS 120B' }], 'fallback')
  renderKeyState()
  refreshModels()

  // ---------- recent topics ----------

  const renderRecent = () => {
    if (!recentWrap) return
    if (!state.recent.length) {
      recentWrap.innerHTML = ''
      recentWrap.hidden = true
      return
    }
    recentWrap.hidden = false
    recentWrap.innerHTML = `
      <span class="recent-label">recent</span>
      ${state.recent
        .map(
          (topic) =>
            `<button class="chip" type="button" data-topic="${escapeHtml(topic)}">${escapeHtml(topic)}</button>`,
        )
        .join('')}
    `
  }

  recentWrap?.addEventListener('click', (event) => {
    const chip = event.target.closest('[data-topic]')
    if (!chip) return
    topicInput.value = chip.dataset.topic
    topicInput.focus()
  })

  renderRecent()

  // ---------- output rendering ----------

  const setBusy = (isBusy, label = 'Writing') => {
    state.busy = isBusy
    btn.disabled = isBusy
    topicInput.disabled = isBusy
    btn.setAttribute('aria-busy', String(isBusy))
    btn.textContent = isBusy ? `${label}…` : 'Generate →'
  }

  const renderStatus = (text, { spinner = false } = {}) => {
    outputWrap.innerHTML = `
      <div class="output-label"><span>generating</span><span class="line"></span></div>
      <div class="status" role="status">${spinner ? '<div class="spinner"></div>' : ''}${escapeHtml(text)}</div>
    `
  }

  const renderDrafts = () => {
    const { title, intros } = state.drafts
    const targetOptions =
      intros.length > 1
        ? `<option value="all">all variants</option>${intros
            .map((_, index) => `<option value="${index}">variant ${index + 1}</option>`)
            .join('')}`
        : ''

    const cards = intros
      .map((intro, index) => {
        const words = countWords(intro)
        return `
          <article class="draft-card" data-index="${index}">
            <div class="draft">${escapeMultiline(intro)}<span class="cursor"></span></div>
            <div class="draft-footer">
              <span class="word-count">${words} words${intros.length > 1 ? ` · variant ${index + 1}` : ''}</span>
              <span class="draft-actions">
                <button class="small-btn" type="button" data-action="copy" data-index="${index}">Copy</button>
                <button class="small-btn" type="button" data-action="refine" data-index="${index}">Refine</button>
              </span>
            </div>
          </article>
        `
      })
      .join('')

    const meta = [state.drafts.model, state.drafts.elapsed ? `${state.drafts.elapsed}` : '']
      .filter(Boolean)
      .join(' · ')

    outputWrap.innerHTML = `
      <div class="output-label"><span>introduction</span><span class="line"></span></div>
      ${title ? `<p class="draft-title">${escapeHtml(title)}</p>` : ''}
      ${cards}
      <div class="refine-row">
        ${targetOptions ? `<select id="refineTarget" aria-label="Which variant to refine">${targetOptions}</select>` : ''}
        <input id="refineInput" type="text" placeholder="refine, e.g. 'make it punchier'" aria-label="Refinement instruction">
        <button class="small-btn" type="button" data-action="refine-run">Refine →</button>
      </div>
      <div class="output-meta">
        <span>${escapeHtml(meta)}</span>
        <span class="output-meta-actions">
          <button class="small-btn" type="button" data-action="copy-markdown">Copy as Markdown</button>
          <button class="small-btn" type="button" data-action="reset">Start over</button>
        </span>
      </div>
    `

    doc.getElementById('refineInput')?.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault()
        runRefine()
      }
    })
  }

  const renderError = (error) => {
    const message = error?.message || 'Something went wrong.'
    const hint =
      error?.kind === 'network'
        ? 'The request never reached the model. This host is not on the proxy allowlist (CORS), so only a deployment with the /api functions can call it.'
        : error?.kind === 'rate-limit'
          ? 'Free Groq tiers are per-minute limited.'
          : ''
    outputWrap.innerHTML = `
      <div class="output-label"><span>error</span><span class="line"></span></div>
      <div class="error-box" role="alert">
        <p>Couldn't generate a draft: ${escapeHtml(message)}</p>
        ${hint ? `<p class="error-hint">${escapeHtml(hint)}</p>` : ''}
        <button class="small-btn" type="button" data-action="retry">Try again</button>
      </div>
    `
  }

  // ---------- actions ----------

  const rememberDrafts = () => {
    saveDrafts({
      title: state.drafts.title,
      intros: state.drafts.intros,
      topic: state.drafts.topic,
      model: state.drafts.model,
    })
  }

  async function generateIntro() {
    const topic = topicInput.value.trim()
    if (!topic) {
      topicInput.focus()
      topicInput.setAttribute('aria-invalid', 'true')
      return
    }
    topicInput.removeAttribute('aria-invalid')

    readSettings()
    const { tone, length, variants, language, model } = state.settings
    const variantCount = variants ? 3 : 1

    state.lastAction = { type: 'generate' }
    state.drafts.topic = topic
    state.drafts.model = model
    state.startedAt = Date.now()

    setBusy(true, 'Writing')
    renderStatus(
      `writing ${variantCount > 1 ? `${variantCount} takes` : 'an introduction'} on "${topic}"…`,
      { spinner: true },
    )

    try {
      const prompt = introPrompt({ topic, tone, length, variants: variantCount, language: languageValue(language) })
      const { text, model: usedModel } = await complete({ prompt, model, apiKey: state.apiKey })
      let { title, intros } = toDrafts(text, { expected: variantCount })

      if (!intros.length) throw new Error('The model replied without any text.')

      // Models sometimes return fewer variants than asked for; top up once.
      if (intros.length < variantCount) {
        const missing = variantCount - intros.length
        const topUp = [
          `You returned ${intros.length} of ${variantCount} blog post introductions about "${topic}".`,
          `Write ${missing} more, each about ${length} words, tone: ${tone}. ${languageLine(language)}`,
          'They must differ from these:',
          ...intros.map((intro, index) => `(${index + 1}) ${intro}`),
          `Return ONLY valid JSON: {"intros": [${Array(missing).fill('"..."').join(', ')}]}`,
        ].join('\n')

        try {
          const second = await complete({ prompt: topUp, model, apiKey: state.apiKey })
          const extra = toDrafts(second.text, { expected: missing })
          intros = [...intros, ...extra.intros].slice(0, variantCount)
        } catch {
          // keep the drafts we already have
        }
      }

      state.drafts = {
        title,
        intros,
        topic,
        model: usedModel,
        elapsed: formatSeconds(Date.now() - state.startedAt),
      }
      state.recent = rememberTopic(topic, state.recent)
      renderRecent()
      renderDrafts()
      rememberDrafts()
      doc.querySelector('.draft-card')?.setAttribute('tabindex', '-1')
      doc.querySelector('.draft-card')?.focus?.()
    } catch (error) {
      renderError(error)
    } finally {
      setBusy(false)
    }
  }

  async function runRefine(index = null) {
    const input = doc.getElementById('refineInput')
    const instruction = input?.value.trim()
    if (!instruction) {
      input?.focus()
      return
    }
    if (!state.drafts.intros.length) return

    const targetSelect = doc.getElementById('refineTarget')
    const target =
      index !== null
        ? index
        : targetSelect && targetSelect.value !== 'all'
          ? Number(targetSelect.value)
          : null

    readSettings()
    state.lastAction = { type: 'refine', index: target, instruction }
    state.startedAt = Date.now()
    setBusy(true, 'Refining')
    renderStatus(`refining with "${instruction}"…`, { spinner: true })

    const language = languageValue(state.settings.language)

    try {
      const indices = target === null ? state.drafts.intros.map((_, i) => i) : [target]
      const refined = []

      for (const idx of indices) {
        const prompt = refinePrompt({ draft: state.drafts.intros[idx], instruction, language })
        const { text, model } = await complete({ prompt, model: state.settings.model, apiKey: state.apiKey })
        const parsed = toDrafts(text, { expected: 1 })
        const next = parsed.intros[0] || ''
        if (!next) throw new Error('The model replied without any text.')
        refined.push({ idx, text: next, model })
      }

      refined.forEach(({ idx, text }) => {
        state.drafts.intros[idx] = text
      })
      state.drafts.model = refined[0].model
      state.drafts.elapsed = formatSeconds(Date.now() - state.startedAt)
      renderDrafts()
      rememberDrafts()
    } catch (error) {
      renderError(error)
    } finally {
      setBusy(false)
    }
  }

  function languageValue(id) {
    return LANGUAGES.find((language) => language.id === id)?.value || 'English'
  }

  function legacyCopy(text) {
    const area = doc.createElement('textarea')
    area.value = text
    area.setAttribute('readonly', '')
    area.style.position = 'absolute'
    area.style.left = '-9999px'
    doc.body.appendChild(area)
    area.select()
    const copied = doc.execCommand ? doc.execCommand('copy') : false
    doc.body.removeChild(area)
    if (!copied) throw new Error('copy blocked')
  }

  async function copyText(text, button) {
    try {
      try {
        if (!navigator.clipboard?.writeText) throw new Error('no clipboard api')
        await navigator.clipboard.writeText(text)
      } catch {
        legacyCopy(text)
      }
      if (button) {
        const original = button.textContent
        button.textContent = 'Copied ✓'
        setTimeout(() => {
          button.textContent = original
        }, 1400)
      }
    } catch {
      if (button) button.textContent = 'Copy failed'
    }
  }

  // ---------- wiring ----------

  btn.addEventListener('click', generateIntro)

  topicInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault()
      generateIntro()
    }
  })

  doc.addEventListener('keydown', (event) => {
    if ((event.metaKey || event.ctrlKey) && event.key === 'Enter' && !state.busy) {
      event.preventDefault()
      generateIntro()
    }
  })

  outputWrap.addEventListener('click', (event) => {
    const trigger = event.target.closest('[data-action]')
    if (!trigger) return
    const action = trigger.dataset.action
    const index = trigger.dataset.index !== undefined ? Number(trigger.dataset.index) : null

    if (action === 'copy') copyText(state.drafts.intros[index], trigger)
    if (action === 'copy-markdown') {
      copyText(toMarkdown({ title: state.drafts.title, intros: state.drafts.intros }), trigger)
    }
    if (action === 'refine') {
      doc.getElementById('refineInput')?.focus()
      const targetSelect = doc.getElementById('refineTarget')
      if (targetSelect && index !== null) targetSelect.value = String(index)
    }
    if (action === 'refine-run') runRefine()
    if (action === 'retry') {
      if (state.lastAction?.type === 'refine') {
        const input = doc.getElementById('refineInput')
        if (input) input.value = state.lastAction.instruction
        runRefine(state.lastAction.index)
      } else {
        generateIntro()
      }
    }
    if (action === 'reset') {
      state.drafts = { title: '', intros: [], topic: '', model: '' }
      outputWrap.innerHTML = ''
      topicInput.value = ''
      topicInput.focus()
    }
  })

  // ---------- restore ----------

  const previous = loadDrafts()
  if (previous) {
    state.drafts = { ...previous, elapsed: '' }
    state.drafts.model = previous.model || state.settings.model
    topicInput.value = previous.topic || ''
    renderDrafts()
    const note = doc.createElement('p')
    note.className = 'restored-note'
    note.textContent = 'Restored your last draft.'
    outputWrap.prepend(note)
  }

  return {
    generateIntro,
    runRefine,
    getState: () => state,
    storageKeys: STORAGE,
  }
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => initApp())
  } else {
    initApp()
  }
}
