import Anthropic from '@anthropic-ai/sdk'
import { CalEvent, WeeklyBreakdown, ThematicDay, InsightCard } from '../src/types'

const DEFAULT_CATEGORIES = ['Work', 'Research', 'Personal', 'Classes', 'Social', 'Admin', 'Health', 'Other']

function makeClient(apiKey: string): Anthropic {
  return new Anthropic({ apiKey })
}

const BATCH_SIZE = 50

const INSIGHT_TYPES = new Set<InsightCard['type']>(['pattern', 'recommendation', 'flag'])

function isValidDayOfWeek(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 6
}

function clampScore(value: number): number {
  if (!Number.isFinite(value)) return 0
  if (value < 0) return 0
  if (value > 100) return 100
  return Math.round(value)
}

function toThematicDay(item: unknown): ThematicDay | null {
  if (!item || typeof item !== 'object') return null

  const candidate = item as Record<string, unknown>
  const dayOfWeek = candidate.dayOfWeek
  const theme = typeof candidate.theme === 'string' ? candidate.theme.trim() : ''
  const fitScoreRaw = typeof candidate.fitScore === 'number' ? candidate.fitScore : Number.NaN
  const highSwitching = typeof candidate.highSwitching === 'boolean' ? candidate.highSwitching : false

  if (!isValidDayOfWeek(dayOfWeek) || !theme) return null

  return {
    dayOfWeek,
    theme,
    fitScore: clampScore(fitScoreRaw),
    highSwitching
  }
}

function countSwitches(events: CalEvent[]): number {
  let switches = 0
  for (let i = 1; i < events.length; i++) {
    const prev = events[i - 1]
    const curr = events[i]
    const prevCat = prev.category || 'Other'
    const currCat = curr.category || 'Other'
    const gapMinutes = (curr.start.getTime() - prev.end.getTime()) / 60000
    if (prevCat !== currCat && gapMinutes >= 0 && gapMinutes < 30) switches += 1
  }
  return switches
}

function getDominantCategory(byCategory: Map<string, number>): { category: string; minutes: number } {
  let category = 'Other'
  let minutes = 0
  for (const [cat, mins] of byCategory.entries()) {
    if (mins > minutes) {
      category = cat
      minutes = mins
    }
  }
  return { category, minutes }
}

function summarizeDay(events: CalEvent[]): { theme: string; fitScore: number; highSwitching: boolean } | null {
  if (events.length === 0) return null

  const sorted = [...events].sort((a, b) => a.start.getTime() - b.start.getTime())
  const byCategory = new Map<string, number>()
  let totalMinutes = 0

  for (const event of sorted) {
    const minutes = Math.max(0, event.durationMinutes)
    totalMinutes += minutes
    const cat = event.category || 'Other'
    byCategory.set(cat, (byCategory.get(cat) ?? 0) + minutes)
  }

  if (totalMinutes <= 0 || byCategory.size === 0) return null

  const dominant = getDominantCategory(byCategory)
  return {
    theme: dominant.category,
    fitScore: clampScore((dominant.minutes / totalMinutes) * 100),
    highSwitching: countSwitches(sorted) >= 2
  }
}

function localFallbackThematicDays(currentWeek: CalEvent[]): ThematicDay[] {
  if (currentWeek.length === 0) return []

  const byDay = new Map<number, CalEvent[]>()
  for (const e of currentWeek) {
    const dow = e.start.getDay()
    const list = byDay.get(dow)
    if (list) list.push(e)
    else byDay.set(dow, [e])
  }

  const themes: ThematicDay[] = []

  for (const [dayOfWeek, events] of byDay.entries()) {
    const summary = summarizeDay(events)
    if (!summary) continue

    themes.push({
      dayOfWeek,
      theme: summary.theme,
      fitScore: summary.fitScore,
      highSwitching: summary.highSwitching
    })
  }

  return themes.sort((a, b) => a.dayOfWeek - b.dayOfWeek)
}

function toInsightCard(item: unknown): InsightCard | null {
  if (!item || typeof item !== 'object') return null

  const candidate = item as Record<string, unknown>
  const title = typeof candidate.title === 'string' ? candidate.title.trim() : ''
  const body = typeof candidate.body === 'string' ? candidate.body.trim() : ''
  const type = typeof candidate.type === 'string' ? candidate.type : ''

  if (!title || !body) return null
  if (!INSIGHT_TYPES.has(type as InsightCard['type'])) return null
  if (body.length < 40) return null

  return {
    title,
    body,
    type: type as InsightCard['type']
  }
}

function sanitizeInsights(raw: unknown): InsightCard[] {
  if (!Array.isArray(raw)) return []

  const cleaned = raw
    .map(toInsightCard)
    .filter((card): card is InsightCard => card !== null)

  // Hard cap: never render more than 5 cards for a week.
  return cleaned.slice(0, 5)
}

// Takes deduplicated normalized titles, returns { normalizedTitle: category }.
// Only called for titles that missed both the cache and local keyword model.
export async function categorizeUniqueTitles(
  uniqueTitles: string[],
  apiKey: string,
  categories: string[] = DEFAULT_CATEGORIES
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
Valid categories: ${categories.join(', ')}.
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
  apiKey: string,
  intentions: string[] = []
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

  const intentionsBlock = intentions.length > 0
    ? `\nUser's stated intentions for this week:\n${intentions.map((s, i) => `${i + 1}. ${s}`).join('\n')}\nFactor these priorities into your theme and fit score recommendations.\n`
    : ''

  const prompt = `You are analyzing a user's calendar patterns to identify thematic days.

Historical weekly breakdowns (last ${weeklyBreakdowns.length} weeks):
${historyText || '(no history yet)'}

Current week events by day:
${dayLines}
${intentionsBlock}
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
    if (Array.isArray(parsed)) {
      const cleaned = parsed
        .map(toThematicDay)
        .filter((day): day is ThematicDay => day !== null)
      if (cleaned.length > 0) return cleaned
    }
    return localFallbackThematicDays(currentWeek)
  } catch {
    console.error('[claudeClient] Failed to parse thematic days response:', text)
    return localFallbackThematicDays(currentWeek)
  }
}

export async function generateInsights(
  weeklyBreakdowns: WeeklyBreakdown[],
  currentWeek: CalEvent[],
  apiKey: string,
  intentions: string[] = []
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

  const intentionsBlock = intentions.length > 0
    ? `\nUser's stated intentions for this week:\n${intentions.map((s, i) => `${i + 1}. ${s}`).join('\n')}\nFlag any misalignment between their actual calendar and these priorities. Celebrate alignment when present.\n`
    : ''

  const prompt = `You are a productivity coach analyzing a user's calendar data.

Historical weekly breakdowns:
${historyText || '(no history yet)'}

Current week time by category: ${currentText || '(no data)'}
${intentionsBlock}
Generate insight cards that are concrete, evidence-based, and actionable.
Rules:
- Return 2-5 cards total (2-3 is preferred; never exceed 5).
- It is OK to return fewer cards if signal is weak. Do not invent patterns.
- Every card must reference specific evidence from the provided data (categories, hours, changes, or intention alignment/misalignment).
- Avoid vague motivational language, filler, or generic productivity advice.
- Recommendations must be specific and feasible next actions.

Each card must have:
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
    return sanitizeInsights(parsed)
  } catch {
    console.error('[claudeClient] Failed to parse insights response:', text)
    return []
  }
}
