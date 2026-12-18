/** Prompt builders. Kept separate so they can be tested without a DOM. */

export const TONES = [
  { id: 'casual', label: 'casual', value: 'casual, conversational' },
  { id: 'professional', label: 'professional', value: 'professional and polished' },
  { id: 'punchy', label: 'punchy', value: 'punchy and energetic' },
  { id: 'academic', label: 'academic', value: 'academic and precise' },
  { id: 'storytelling', label: 'storytelling', value: 'storytelling, narrative' },
]

export const LENGTHS = [50, 100, 150, 200]

export const LANGUAGES = [
  { id: 'en', label: 'English', value: 'English' },
  { id: 'de', label: 'Deutsch', value: 'German' },
]

export const languageLine = (language) =>
  language === 'German' ? 'Write in German, using natural German phrasing.' : 'Write in English.'

/**
 * Prompt for one or more introductions.
 * @param {{topic: string, tone: string, length: number, variants: number, language: string}} options
 */
export function introPrompt({ topic, tone, length, variants = 1, language = 'English' }) {
  const shape = `{"title": "...", "intros": [${Array(variants).fill('"..."').join(', ')}]}`
  const introWord = variants > 1 ? `${variants} distinct blog post introductions` : 'a blog post introduction'
  const each = variants > 1 ? 'Each of them should' : 'It should'

  return [
    `Write ${introWord} of about ${length} words each on the topic: "${topic}".`,
    `Tone: ${tone}. ${languageLine(language)}`,
    `${each} hook the reader in the first sentence, avoid clichés like "in today's fast-paced world", and end on a line that makes people want to keep reading.`,
    'Do not use markdown, headings or bullet points inside the introduction.',
    'Also suggest one short blog post title that fits the topic.',
    'Return ONLY valid JSON, no markdown fences, no preamble, in exactly this shape:',
    shape,
  ].join('\n')
}

/**
 * Prompt to revise a single draft.
 * @param {{draft: string, instruction: string, language: string}} options
 */
export function refinePrompt({ draft, instruction, language = 'English' }) {
  return [
    `Here is a blog post introduction: "${draft}"`,
    `Revise it based on this instruction: "${instruction}". Keep it roughly the same length.`,
    languageLine(language),
    'Return ONLY valid JSON, no markdown fences, no preamble, in exactly this shape:',
    '{"intro": "..."}',
  ].join('\n')
}

/** Markdown export for a title plus one or more drafts. */
export function toMarkdown({ title, intros }) {
  const parts = []
  if (title) parts.push(`# ${title}`, '')
  intros.forEach((intro, index) => {
    if (intros.length > 1) parts.push(`## Variant ${index + 1}`, '')
    parts.push(intro, '')
  })
  return parts.join('\n').trim()
}
