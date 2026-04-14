import Anthropic from '@anthropic-ai/sdk'
import { WeeklyBreakdown, ThematicDay, InsightCard } from '../src/types'

const CATEGORIES = ['Work', 'Research', 'Personal', 'Classes', 'Social', 'Admin', 'Health', 'Other']

function makeClient(apiKey: string): Anthropic {
  return new Anthropic({ apiKey })
}

const BATCH_SIZE = 50

// Takes deduplicated normalized titles, returns { normalizedTitle: category }.
// Only called for titles that missed both the cache and local keyword model.
export async function categorizeUniqueTitles(
  uniqueTitles: string[],
  apiKey: string
): Promise<Record<string, string>> {
  if (uniqueTitles.length === 0) return {}

  const client = makeClient(apiKey)
  const result: Record<string, string> = {}

  for (let i = 0; i < uniqueTitles.length; i += BATCH_SIZE) {
    const batch = uniqueTitles.slice(i, i + BATCH_SIZE)
    const lines = batch.map((t, idx) => `${idx} | ${t}`).join('\n')

    const message = await client.messages.create({
      model: 'claude-sonnet-4-6',
      max_tokens: 4096,
      system: `You are a calendar categorization engine. Given a list of normalized event titles (format: "index | calendarName|title"), assign each a category.
Valid categories: ${CATEGORIES.join(', ')}.
Respond ONLY with a JSON object mapping the index number (as a string key) to category. No markdown, no explanation.
Example: {"0": "Work", "1": "Personal"}`,
      messages: [{ role: 'user', content: lines }]
    })

    const textBlock = message.content.find(b => b.type === 'text')
    const text = textBlock && textBlock.type === 'text' ? textBlock.text : '{}'

    try {
      const parsed: Record<string, string> = JSON.parse(text)
      for (const [idxStr, category] of Object.entries(parsed)) {
        const batchIdx = Number(idxStr)
        if (batchIdx >= 0 && batchIdx < batch.length) {
          result[batch[batchIdx]] = category
        }
      }
    } catch {
      console.error('[claudeClient] Failed to parse categorization batch:', text.slice(0, 200))
    }
  }

  return result
}

export async function generateThematicDays(
  weeklyBreakdowns: WeeklyBreakdown[],
  currentWeek: CalEvent[],
  apiKey: string
): Promise<ThematicDay[]> {
  if (currentWeek.length === 0) return []

  const client = makeClient(apiKey)

  const historyText = weeklyBreakdowns
    .map(wb => {
      const entries = Object.entries(wb.breakdown)
        .map(([cat, pct]) => `${cat}: ${pct.toFixed(1)}%`)
        .join(', ')
      return `${wb.weekKey}: ${entries}`
    })
    .join('\n')

  const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

  // Group current week events by day of week
  const byDay: Record<number, CalEvent[]> = {}
  for (const e of currentWeek) {
    const dow = e.start.getDay()
    if (!byDay[dow]) byDay[dow] = []
    byDay[dow].push(e)
  }

  const dayLines = Object.entries(byDay).map(([dow, evts]) => {
    const categories = evts.map(e => e.category || 'Other').join(', ')
    return `${DAY_NAMES[Number(dow)]}: ${categories}`
  }).join('\n')

  const prompt = `You are analyzing a user's calendar patterns to identify thematic days.

Historical weekly breakdowns (last ${weeklyBreakdowns.length} weeks):
${historyText || '(no history yet)'}

Current week events by day:
${dayLines}

Analyze which days naturally cluster by category and return a JSON array of ThematicDay objects.
Each object must have:
- dayOfWeek: number (0=Sunday, 1=Monday, ..., 6=Saturday)
- theme: string (e.g. "Deep Work", "Meetings", "Research", "Admin")
- fitScore: number 0-100 (how well this day matches the theme based on history)
- highSwitching: boolean (true if many context switches on this day)

Respond ONLY with a valid JSON array. No markdown, no explanation.
Example: [{"dayOfWeek": 1, "theme": "Deep Work", "fitScore": 82, "highSwitching": false}]`

  const message = await client.messages.create({
    model: 'claude-sonnet-4-6',
    max_tokens: 2048,
    system: 'You are a calendar pattern analysis engine. Respond only with valid JSON.',
    messages: [{ role: 'user', content: prompt }]
  })

  const textBlock = message.content.find(b => b.type === 'text')
  const text = textBlock && textBlock.type === 'text' ? textBlock.text : '[]'

  try {
    const parsed = JSON.parse(text)
    if (Array.isArray(parsed)) return parsed as ThematicDay[]
    return []
  } catch {
    console.error('[claudeClient] Failed to parse thematic days response:', text)
    return []
  }
}

export async function generateInsights(
  weeklyBreakdowns: WeeklyBreakdown[],
  currentWeek: CalEvent[],
  apiKey: string
): Promise<InsightCard[]> {
  if (currentWeek.length === 0 && weeklyBreakdowns.length === 0) return []

  const client = makeClient(apiKey)

  const historyText = weeklyBreakdowns
    .map(wb => {
      const entries = Object.entries(wb.breakdown)
        .map(([cat, pct]) => `${cat}: ${pct.toFixed(1)}%`)
        .join(', ')
      return `${wb.weekKey}: ${entries}`
    })
    .join('\n')

  const currentSummary = currentWeek.reduce<Record<string, number>>((acc, e) => {
    const cat = e.category || 'Other'
    acc[cat] = (acc[cat] || 0) + e.durationMinutes
    return acc
  }, {})

  const currentText = Object.entries(currentSummary)
    .map(([cat, mins]) => `${cat}: ${Math.round(mins / 60 * 10) / 10}h`)
    .join(', ')

  const prompt = `You are a productivity coach analyzing a user's calendar data.

Historical weekly breakdowns:
${historyText || '(no history yet)'}

Current week time by category: ${currentText || '(no data)'}

Generate 3-5 insight cards about patterns, anomalies, or recommendations. Each card must have:
- title: string (short, punchy)
- body: string (2-3 sentences of insight)
- type: one of "pattern", "recommendation", or "flag"

Respond ONLY with a valid JSON array. No markdown, no explanation.
Example: [{"title": "Heavy Admin Week", "body": "Admin tasks took up 40% of your time this week, double the usual 20%.", "type": "flag"}]`

  const message = await client.messages.create({
    model: 'claude-sonnet-4-6',
    max_tokens: 1024,
    system: 'You are a productivity insight engine. Respond only with valid JSON.',
    messages: [{ role: 'user', content: prompt }]
  })

  const textBlock = message.content.find(b => b.type === 'text')
  const text = textBlock && textBlock.type === 'text' ? textBlock.text : '[]'

  try {
    const parsed = JSON.parse(text)
    if (Array.isArray(parsed)) return parsed as InsightCard[]
    return []
  } catch {
    console.error('[claudeClient] Failed to parse insights response:', text)
    return []
  }
}
