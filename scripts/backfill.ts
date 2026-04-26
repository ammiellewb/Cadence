/**
 * Backfill script — runs the full 4-layer categorization pipeline on every
 * uncategorized event, then generates and saves weekly analysis for every
 * week that has events but no stored analysis.
 *
 * Run with:
 *   npm run backfill
 *
 * Options:
 *   --db-path <path>   Override default DB location
 *   --api-key <key>    Override OPENAI_API_KEY env var
 *   --weeks <n>        Max weeks to analyze (default: all)
 *   --dry-run          Categorize only, skip analysis generation
 */

import path from 'path'
import os from 'os'
import fs from 'fs'
import Database from 'better-sqlite3'
import { getISOWeek, getISOWeekYear, startOfISOWeek, addWeeks } from 'date-fns'
import {
  initDb,
  getUncategorizedEvents,
  getWeekEvents,
  getWeekAnalysis,
  getRecentWeeklyBreakdowns,
  saveWeekAnalysis,
  normalizeTitle,
  getCachedCategory,
  writeCache,
  bumpCacheSeen,
  setEventCategory,
  getCategories,
  getIntentions,
} from '../electron/db'
import { categorizeUniqueTitles, generateThematicDays, generateInsights } from '../electron/claudeClient'
import { buildKeywordModel, classifyLocally } from '../electron/localClassifier'
import { checkOllamaAvailable, classifyWithOllama } from '../electron/ollamaClient'
import type { ThematicDay, InsightCard } from '../src/types'

// ─── CLI args ─────────────────────────────────────────────────────────────────

function arg(flag: string): string | undefined {
  const i = process.argv.indexOf(flag)
  return i !== -1 ? process.argv[i + 1] : undefined
}

const dryRun   = process.argv.includes('--dry-run')
const maxWeeks = arg('--weeks') ? Number(arg('--weeks')) : Infinity

// ─── Paths & config ───────────────────────────────────────────────────────────

function resolveDbPath(): string {
  const explicit = arg('--db-path')
  if (explicit) return explicit
  return path.join(os.homedir(), 'Library', 'Application Support', 'Cadence', 'cadence.db')
}

function resolveApiKey(): string {
  const explicit = arg('--api-key')
  if (explicit) return explicit
  if (process.env.OPENAI_API_KEY) return process.env.OPENAI_API_KEY
  if (process.env.ANTHROPIC_API_KEY) return process.env.ANTHROPIC_API_KEY

  // Try the app config file (same location main.ts uses)
  const configPath = path.join(os.homedir(), 'Library', 'Application Support', 'Cadence', 'cadence-config.json')
  try {
    if (fs.existsSync(configPath)) {
      const config = JSON.parse(fs.readFileSync(configPath, 'utf-8'))
      if (config.apiKey) return config.apiKey
    }
  } catch {}

  return ''
}

// ─── Week key helpers ─────────────────────────────────────────────────────────

function toWeekKey(date: Date): string {
  return `${getISOWeekYear(date)}-W${String(getISOWeek(date)).padStart(2, '0')}`
}

function currentWeekKey(): string {
  return toWeekKey(new Date())
}

function isFutureWeek(weekKey: string): boolean {
  const [y, w]   = weekKey.split('-W').map(Number)
  const [cy, cw] = currentWeekKey().split('-W').map(Number)
  return y * 100 + w > cy * 100 + cw
}

// ─── Categorization ───────────────────────────────────────────────────────────

async function runCategorization(db: Database.Database, apiKey: string): Promise<void> {
  const uncategorized = getUncategorizedEvents(db)
  if (uncategorized.length === 0) {
    console.log('  All events already categorized.')
    return
  }

  console.log(`  ${uncategorized.length} uncategorized events — running 4-layer pipeline…`)

  const model      = buildKeywordModel(db)
  const ollamaQueue = new Map<string, string[]>()
  const openaiQueue = new Map<string, string[]>()

  let cacheHits = 0, localHits = 0

  for (const event of uncategorized) {
    const key = normalizeTitle(event.title, event.calendarName)

    const cached = getCachedCategory(db, key)
    if (cached) {
      setEventCategory(db, event.id, cached)
      bumpCacheSeen(db, key)
      cacheHits++
      continue
    }

    const local = classifyLocally(event.title, event.calendarName, model)
    if (local) {
      setEventCategory(db, event.id, local.category)
      writeCache(db, key, local.category, local.confidence, 'local_model')
      localHits++
      continue
    }

    if (!ollamaQueue.has(key)) ollamaQueue.set(key, [])
    ollamaQueue.get(key)!.push(event.id)
  }

  console.log(`    Layer 1 (cache):  ${cacheHits} resolved`)
  console.log(`    Layer 2 (local):  ${localHits} resolved`)

  // Layer 3: Ollama
  let ollamaHits = 0
  if (ollamaQueue.size > 0) {
    const available = await checkOllamaAvailable()
    if (available) {
      console.log(`    Layer 3 (Ollama): checking ${ollamaQueue.size} unique titles…`)
      const results = await classifyWithOllama([...ollamaQueue.keys()])
      for (const [normalizedTitle, category] of Object.entries(results)) {
        writeCache(db, normalizedTitle, category, 0.7, 'ollama')
        for (const id of ollamaQueue.get(normalizedTitle) ?? []) {
          setEventCategory(db, id, category)
        }
        ollamaQueue.delete(normalizedTitle)
        ollamaHits++
      }
      console.log(`    Layer 3 (Ollama): ${ollamaHits} resolved`)
    } else {
      console.log('    Layer 3 (Ollama): not available, skipping')
    }
    for (const [key, ids] of ollamaQueue.entries()) {
      if (!openaiQueue.has(key)) openaiQueue.set(key, [])
      openaiQueue.get(key)!.push(...ids)
    }
  }

  // Layer 4: OpenAI
  if (openaiQueue.size > 0) {
    if (!apiKey) {
      console.warn(`    Layer 4 (OpenAI): skipped — no API key (${openaiQueue.size} unresolved)`)
      return
    }
    console.log(`    Layer 4 (OpenAI): sending ${openaiQueue.size} unique titles in batches…`)
    const categoryNames = getCategories(db).map(c => c.name)
    try {
      const results = await categorizeUniqueTitles([...openaiQueue.keys()], apiKey, categoryNames)
      let openaiHits = 0
      for (const [normalizedTitle, category] of Object.entries(results)) {
        writeCache(db, normalizedTitle, category, 0.8, 'openai')
        for (const id of openaiQueue.get(normalizedTitle) ?? []) {
          setEventCategory(db, id, category)
        }
        openaiHits++
      }
      console.log(`    Layer 4 (OpenAI): ${openaiHits} resolved`)
    } catch (err: any) {
      console.error(`    Layer 4 (OpenAI): failed — ${err?.message}`)
    }
  }
}

// ─── Per-week analysis ────────────────────────────────────────────────────────

async function analyzeWeek(db: Database.Database, weekKey: string, apiKey: string): Promise<void> {
  const events = getWeekEvents(db, weekKey)
  if (events.length === 0) return

  const isTimedEvent = (e: typeof events[number]) =>
    !e.isAllDay &&
    e.durationMinutes < 1440 &&
    e.start.getFullYear() === e.end.getFullYear() &&
    e.start.getMonth()    === e.end.getMonth() &&
    e.start.getDate()     === e.end.getDate()

  const timed = events.filter(isTimedEvent)
  const totalMinutes = timed.reduce((s, e) => s + e.durationMinutes, 0)
  const breakdown: Record<string, number> = {}

  if (totalMinutes > 0) {
    for (const e of timed) {
      const cat = e.category ?? 'Other'
      breakdown[cat] = (breakdown[cat] ?? 0) + e.durationMinutes
    }
    for (const cat of Object.keys(breakdown)) {
      breakdown[cat] = Math.round((breakdown[cat] / totalMinutes) * 1000) / 10
    }
  }

  const recentBreakdowns = getRecentWeeklyBreakdowns(db, 8, weekKey)
  const intentionsRow    = getIntentions(db, weekKey)
  const intentions       = intentionsRow?.intentions ?? []

  let themes: ThematicDay[] = []
  let insights: InsightCard[] = []

  if (apiKey) {
    try {
      themes = await generateThematicDays(recentBreakdowns, timed, apiKey, intentions)
    } catch (err: any) {
      console.warn(`      themes failed: ${err?.message}`)
    }
    try {
      insights = await generateInsights(recentBreakdowns, timed, apiKey, intentions)
    } catch (err: any) {
      console.warn(`      insights failed: ${err?.message}`)
    }
  }

  saveWeekAnalysis(db, { weekKey, breakdown, themes, insights, generatedAt: Date.now() })
}

// ─── Main ─────────────────────────────────────────────────────────────────────

async function main() {
  const dbPath = resolveDbPath()
  const apiKey = resolveApiKey()

  console.log('\nCadence backfill')
  console.log('─────────────────────────────────────────')
  console.log(`DB:      ${dbPath}`)
  console.log(`API key: ${apiKey ? `${apiKey.slice(0, 10)}…` : '(none — analysis will be breakdown-only)'}`)
  if (dryRun) console.log('Mode:    dry-run (categorization only)')
  console.log('')

  if (!fs.existsSync(dbPath)) {
    console.error(`Database not found at ${dbPath}`)
    console.error('Open Cadence at least once to create the database, then re-run this script.')
    process.exit(1)
  }

  const db = initDb(dbPath)

  // ── Step 1: Categorize all events ──────────────────────────────────────────
  console.log('Step 1 — Categorization')
  await runCategorization(db, apiKey)
  console.log('')

  if (dryRun) {
    console.log('Dry-run complete.')
    db.close()
    return
  }

  // ── Step 2: Find weeks needing analysis ────────────────────────────────────
  console.log('Step 2 — Weekly analysis')

  const weekRows = db.prepare(`
    SELECT DISTINCT week_key FROM events
    WHERE week_key IS NOT NULL
    ORDER BY week_key DESC
  `).all() as { week_key: string }[]

  const toAnalyze = weekRows
    .map(r => r.week_key)
    .filter(wk => !isFutureWeek(wk))
    .filter(wk => !getWeekAnalysis(db, wk))

  if (toAnalyze.length === 0) {
    console.log('  All weeks already have analysis saved.')
  } else {
    const limited = isFinite(maxWeeks) ? toAnalyze.slice(0, maxWeeks) : toAnalyze
    console.log(`  ${toAnalyze.length} weeks need analysis${isFinite(maxWeeks) ? ` (capped at ${maxWeeks})` : ''}.`)
    if (!apiKey) console.log('  No API key — saving breakdown-only analysis (no themes/insights).')
    console.log('')

    for (let i = 0; i < limited.length; i++) {
      const wk = limited[i]
      process.stdout.write(`  [${String(i + 1).padStart(String(limited.length).length)}/${limited.length}] ${wk} … `)
      try {
        await analyzeWeek(db, wk, apiKey)
        process.stdout.write('done\n')
      } catch (err: any) {
        process.stdout.write(`error: ${err?.message}\n`)
      }
    }
  }

  db.close()
  console.log('\nBackfill complete.')
}

main().catch(err => {
  console.error('Fatal:', err)
  process.exit(1)
})
