import Anthropic from '@anthropic-ai/sdk'

// Final classification layer: titles that missed the cache, the local keyword
// model, and Ollama. Uses the cheapest Claude model — Haiku 5.5 — at low effort;
// 8-way labelling of short strings doesn't need more.
const CLASSIFICATION_MODEL = 'claude-haiku-5-5'
const BATCH_SIZE = 50

const DEFAULT_CATEGORIES = ['Work', 'Research', 'Personal', 'Classes', 'Social', 'Admin', 'Health', 'Other']

function extractJsonObject(text: string): Record<string, unknown> | null {
  // Tolerate a stray code fence or leading prose around the JSON object.
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start === -1 || end <= start) return null
  try {
    return JSON.parse(text.slice(start, end + 1))
  } catch {
    return null
  }
}

// Takes deduplicated normalized titles, returns { normalizedTitle: category }.
// Titles missing from the result could not be classified; the caller parks them.
export async function categorizeTitlesWithClaude(
  uniqueTitles: string[],
  apiKey: string,
  categories: string[] = DEFAULT_CATEGORIES,
): Promise<Record<string, string>> {
  if (uniqueTitles.length === 0) return {}

  const client = new Anthropic({ apiKey })
  const valid = new Set(categories)
  const result: Record<string, string> = {}

  const system = `You are a calendar categorization engine. Given a list of normalized event titles (format: "index | calendarName|title"), assign each a category.
Valid categories: ${categories.join(', ')}.
Respond ONLY with a JSON object mapping the index number (as a string key) to a category. No markdown, no explanation.
Example: {"0": "Work", "1": "Personal"}`

  for (let i = 0; i < uniqueTitles.length; i += BATCH_SIZE) {
    const batch = uniqueTitles.slice(i, i + BATCH_SIZE)
    const lines = batch.map((t, idx) => `${idx} | ${t}`).join('\n')

    const response = await client.messages.create({
      model: CLASSIFICATION_MODEL,
      max_tokens: 2048,
      output_config: { effort: 'low' },
      system,
      messages: [{ role: 'user', content: lines }],
    })

    if (response.stop_reason === 'refusal') {
      console.warn('[anthropicClassifier] batch refused:', response.stop_details?.explanation)
      continue
    }

    const text = response.content
      .filter((b): b is Anthropic.TextBlock => b.type === 'text')
      .map(b => b.text)
      .join('')

    const parsed = extractJsonObject(text)
    if (!parsed) {
      console.error('[anthropicClassifier] Failed to parse batch:', text.slice(0, 200))
      continue
    }

    for (const [idxStr, category] of Object.entries(parsed)) {
      const batchIdx = Number(idxStr)
      if (batchIdx >= 0 && batchIdx < batch.length && typeof category === 'string' && valid.has(category)) {
        result[batch[batchIdx]] = category
      }
    }
  }

  return result
}
