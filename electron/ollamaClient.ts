import { CategoryResponseSchema } from '../agent/schemas'

const OLLAMA_BASE = 'http://localhost:11434'
const OLLAMA_MODEL = 'llama3.2'
const OLLAMA_TIMEOUT_MS = 60000

let ollamaAvailable: boolean | null = null

export async function checkOllamaAvailable(): Promise<boolean> {
  try {
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), 3000)
    const res = await fetch(`${OLLAMA_BASE}/api/tags`, {
      signal: controller.signal,
    })
    clearTimeout(timeout)
    ollamaAvailable = res.ok
    return ollamaAvailable
  } catch {
    ollamaAvailable = false
    return false
  }
}

export function isOllamaAvailable(): boolean {
  return ollamaAvailable === true
}

function buildClassificationPrompt(titlesWithIdx: string): string {
  return `You are a calendar event categorizer. Classify each event title into exactly one category.

Valid categories: Work, Research, Personal, Classes, Social, Admin, Health, Other

Event titles (format: "index | calendarName|normalizedTitle"):
${titlesWithIdx}

Respond ONLY with a JSON object in this exact format:
{
  "results": [
    {"normalized_title": "<exact input title>", "category": "<category>", "confidence": <0.0-1.0>}
  ]
}
No markdown, no explanation.`
}

// Returns { normalizedTitle: category } for titles with confidence >= threshold.
// Low-confidence results are omitted so the caller can escalate to Claude.
export async function classifyWithOllama(
  titles: string[],
  confidenceThreshold = 0.65,
): Promise<Record<string, string>> {
  if (titles.length === 0) return {}
  if (!isOllamaAvailable()) return {}

  const result: Record<string, string> = {}

  // Process in batches to avoid overwhelming Ollama
  const batchSize = 3
  const maxRetries = 2
  for (let i = 0; i < titles.length; i += batchSize) {
    const batch = titles.slice(i, i + batchSize)
    const lines = batch.map((t, idx) => `${idx} | ${t}`).join('\n')
    const prompt = buildClassificationPrompt(lines)

    let succeeded = false
    for (let attempt = 0; attempt <= maxRetries && !succeeded; attempt++) {
      try {
        const controller = new AbortController()
        const timeout = setTimeout(() => controller.abort(), OLLAMA_TIMEOUT_MS)

        const res = await fetch(`${OLLAMA_BASE}/api/generate`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            model: OLLAMA_MODEL,
            prompt,
            stream: false,
          }),
          signal: controller.signal,
        })
        clearTimeout(timeout)

        if (!res.ok) continue

        const data = await res.json() as { response: string }
        const parsed = CategoryResponseSchema.safeParse(JSON.parse(data.response))
        if (!parsed.success) continue

        for (const item of parsed.data.results) {
          if (item.confidence >= confidenceThreshold) {
            result[item.normalized_title] = item.category
          }
        }
        succeeded = true
      } catch (err) {
        if (attempt === maxRetries) {
          console.warn(`[ollamaClient] batch failed after ${maxRetries + 1} attempts:`, err)
        }
      }

      // Small delay before retry
      if (!succeeded && attempt < maxRetries) {
        await new Promise(resolve => setTimeout(resolve, 500))
      }
    }

    // Small delay between batches to let Ollama recover
    if (i + batchSize < titles.length) {
      await new Promise(resolve => setTimeout(resolve, 500))
    }
  }

  return result
}

export async function detectAnomaly(
  weekSummary: string,
): Promise<{ anomaly: boolean; description: string }> {
  if (!isOllamaAvailable()) return { anomaly: false, description: '' }

  const prompt = `You are analyzing a user's weekly calendar summary for anomalies.
Summary: ${weekSummary}

Respond ONLY with JSON: {"anomaly": true/false, "description": "brief description or empty string"}`

  try {
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), OLLAMA_TIMEOUT_MS)

    const res = await fetch(`${OLLAMA_BASE}/api/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: OLLAMA_MODEL,
        prompt,
        stream: false,
      }),
      signal: controller.signal,
    })
    clearTimeout(timeout)

    if (!res.ok) return { anomaly: false, description: '' }

    const data = await res.json() as { response: string }
    const parsed = JSON.parse(data.response)

    return {
      anomaly: Boolean(parsed.anomaly),
      description: typeof parsed.description === 'string' ? parsed.description : '',
    }
  } catch {
    return { anomaly: false, description: '' }
  }
}
