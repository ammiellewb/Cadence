import { CategoryResponseSchema } from '../agent/schemas'

const OLLAMA_BASE = 'http://localhost:11434'
const OLLAMA_TIMEOUT_MS = 180000

// Smallest model first. Classification into 8 labels with JSON-constrained output
// does not need a 3B model; a 1.5B model answers in a fraction of the time and RAM.
// Override with CADENCE_OLLAMA_MODEL. The first entry that is actually pulled wins.
const MODEL_PREFERENCE = [
  process.env.CADENCE_OLLAMA_MODEL,
  'qwen2.5:1.5b',
  'qwen2.5:0.5b',
  'llama3.2:1b',
  'llama3.2',
].filter((m): m is string => Boolean(m))

// Unload the model this long after the last request so it doesn't sit in RAM
// between hourly syncs (Ollama's default is 5m).
const KEEP_ALIVE = '30s'

let ollamaAvailable: boolean | null = null
let ollamaModel: string | null = null

function modelMatches(installed: string, wanted: string): boolean {
  return installed === wanted || installed === `${wanted}:latest`
}

export async function checkOllamaAvailable(): Promise<boolean> {
  try {
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), 3000)
    const res = await fetch(`${OLLAMA_BASE}/api/tags`, {
      signal: controller.signal,
    })
    clearTimeout(timeout)
    if (!res.ok) {
      ollamaAvailable = false
      return false
    }
    const data = await res.json() as { models?: Array<{ name: string }> }
    const installed = (data.models ?? []).map(m => m.name)
    ollamaModel = MODEL_PREFERENCE.find(w => installed.some(i => modelMatches(i, w))) ?? null
    ollamaAvailable = ollamaModel !== null
    if (!ollamaAvailable) {
      console.warn(`[ollamaClient] Ollama is running but none of ${MODEL_PREFERENCE.join(', ')} is pulled`)
    }
    return ollamaAvailable
  } catch {
    ollamaAvailable = false
    ollamaModel = null
    return false
  }
}

export function isOllamaAvailable(): boolean {
  return ollamaAvailable === true
}

export function getOllamaModel(): string | null {
  return ollamaModel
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
  onBatch?: (results: Record<string, string>) => void,
): Promise<Record<string, string>> {
  if (titles.length === 0) return {}
  if (!isOllamaAvailable()) return {}

  const result: Record<string, string> = {}

  // JSON-constrained output lets a small model handle a larger batch reliably.
  const batchSize = 10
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
            model: ollamaModel,
            prompt,
            stream: false,
            format: 'json',
            keep_alive: KEEP_ALIVE,
            options: {
              temperature: 0,
              // ~40 tokens per result line; cap so a rambling model can't run long
              num_predict: 64 * batch.length + 32,
            },
          }),
          signal: controller.signal,
        })
        clearTimeout(timeout)

        if (!res.ok) continue

        const data = await res.json() as { response: string }
        const parsed = CategoryResponseSchema.safeParse(JSON.parse(data.response))
        if (!parsed.success) continue

        const batchResults: Record<string, string> = {}
        for (const item of parsed.data.results) {
          if (item.confidence >= confidenceThreshold) {
            result[item.normalized_title] = item.category
            batchResults[item.normalized_title] = item.category
          }
        }
        onBatch?.(batchResults)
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
        model: ollamaModel,
        prompt,
        stream: false,
        format: 'json',
        keep_alive: KEEP_ALIVE,
        options: { temperature: 0, num_predict: 160 },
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
