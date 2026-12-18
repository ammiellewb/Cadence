import { app, BrowserWindow, ipcMain, shell } from 'electron'
import path from 'path'
import fs from 'fs'
import { getISOWeek, getISOWeekYear } from 'date-fns'
import {
  initDb,
  getWeekEvents,
  getWeekAnalysis,
  saveWeekAnalysis,
  upsertEvents,
  getRecentWeeklyBreakdowns,
  getAllHistoricalBreakdowns,
  getUncategorizedEvents,
  getEventCount,
  normalizeTitle,
  getCachedCategory,
  writeCache,
  bumpCacheSeen,
  markUnresolved,
  getUnresolvedInCooldown,
  setEventCategory,
  getIntentions,
  saveIntentions,
  getCacheEntries,
  deleteCacheEntry,
  getCategories,
  addCategory,
  updateCategoryName,
  updateCategoryColor,
  deleteCategory,
  getPendingProposals,
  updateProposalStatus,
} from './db'
import { syncCalendars } from './calendarSync'
import {
  getTerms, saveTerm, deleteTerm, getHabits, saveHabit, deleteHabit,
  getWeeklyCheckin, saveWeeklyCheckin,
} from './habits'
import { parseIcsFile } from './icsParser'
import { generateThematicDays, generateInsights } from './claudeClient'
import { categorizeTitlesWithClaude } from './anthropicClassifier'
import { buildKeywordModel, classifyLocally } from './localClassifier'
import { checkOllamaAvailable, classifyWithOllama } from './ollamaClient'
import { createWeekPlanGraph, graphCheckpointer, Command } from '../agent/langraph/graph'
import { ThematicDay, InsightCard, TraceStep } from '../src/types'
import Database from 'better-sqlite3'
import { randomUUID } from 'crypto'

// ─── Config ──────────────────────────────────────────────────────────────────

const CONFIG_FILE_NAME = 'cadence-config.json'

interface AppConfig {
  apiKey?: string
}

function saveConfig(userDataPath: string, config: AppConfig): void {
  const configPath = path.join(userDataPath, CONFIG_FILE_NAME)
  fs.writeFileSync(configPath, JSON.stringify(config, null, 2), 'utf-8')
}

function loadConfig(userDataPath: string): AppConfig {
  const configPath = path.join(userDataPath, CONFIG_FILE_NAME)
  try {
    if (fs.existsSync(configPath)) {
      return JSON.parse(fs.readFileSync(configPath, 'utf-8'))
    }
  } catch (err) {
    console.warn('[main] Could not load config:', err)
  }
  return {}
}

function loadDotEnv(): void {
  // Load .env from project root (dev convenience — never shipped in prod)
  const envPath = path.join(app.getAppPath(), '.env')
  try {
    if (fs.existsSync(envPath)) {
      const lines = fs.readFileSync(envPath, 'utf-8').split('\n')
      for (const line of lines) {
        const trimmed = line.trim()
        if (!trimmed || trimmed.startsWith('#')) continue
        const eq = trimmed.indexOf('=')
        if (eq === -1) continue
        const key = trimmed.slice(0, eq).trim()
        const val = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, '')
        if (key && !process.env[key]) process.env[key] = val
      }
    }
  } catch (err) {
    console.warn('[main] Could not load .env:', err)
  }
}

function getApiKey(userDataPath: string): string | undefined {
  // Every AI call (classification, weekly analysis, week planner) goes to Anthropic.
  return process.env.ANTHROPIC_API_KEY ?? loadConfig(userDataPath).apiKey
}

// ─── Week key helper ──────────────────────────────────────────────────────────

function currentWeekKey(): string {
  const now = new Date()
  const week = getISOWeek(now)
  const year = getISOWeekYear(now)
  return `${year}-W${String(week).padStart(2, '0')}`
}

function weekKeyOrdinal(weekKey: string): number | null {
  const match = weekKey.match(/^(\d{4})-W(\d{2})$/)
  if (!match) return null

  const year = Number(match[1])
  const week = Number(match[2])
  if (!Number.isFinite(year) || !Number.isFinite(week)) return null

  return year * 100 + week
}

function isFutureWeek(weekKey: string): boolean {
  const target = weekKeyOrdinal(weekKey)
  const current = weekKeyOrdinal(currentWeekKey())
  if (target === null || current === null) return false
  return target > current
}

// ─── App state ────────────────────────────────────────────────────────────────

let mainWindow: BrowserWindow | null = null
let db: Database.Database
let activeWeekPlanThread: string | null = null
let lastAiErrorMessage: string | null = null

function describeAiError(err: unknown): string {
  const message = err instanceof Error ? err.message : String(err)
  if (/credit balance/i.test(message)) {
    return 'AI analysis is unavailable because the Anthropic API account is out of credits.'
  }
  if (/api key|authentication|x-api-key/i.test(message)) {
    return 'AI analysis is unavailable because the Anthropic API key is invalid or missing.'
  }
  return `AI analysis failed: ${message}`
}

function recordAiError(err: unknown): void {
  lastAiErrorMessage = describeAiError(err)
}

function clearAiError(): void {
  lastAiErrorMessage = null
}

// ─── Categorization pipeline ─────────────────────────────────────────────────

// Coalesce concurrent callers — only one pipeline run at a time.
let _pipelineInFlight: Promise<void> | null = null

async function runCategorizationPipeline(apiKey: string): Promise<void> {
  if (_pipelineInFlight) return _pipelineInFlight
  _pipelineInFlight = _runPipelineImpl(apiKey).finally(() => { _pipelineInFlight = null })
  return _pipelineInFlight
}

async function _runPipelineImpl(apiKey: string): Promise<void> {
  await checkOllamaAvailable()

  const uncategorized = getUncategorizedEvents(db)
  if (uncategorized.length === 0) return

  const model = buildKeywordModel(db)
  const claudeQueue = new Map<string, string[]>()
  const ollamaQueue = new Map<string, string[]>()

  // Layer 0: negative cache — titles every layer already failed on are skipped
  // until their cooldown expires, so one bad title can't trigger model calls hourly.
  const cooling = getUnresolvedInCooldown(db)
  const skipped = new Set<string>()

  for (const event of uncategorized) {
    const key = normalizeTitle(event.title, event.calendarName)

    if (cooling.has(key)) {
      skipped.add(key)
      continue
    }

    // Layer 1: exact title cache
    const cached = getCachedCategory(db, key)
    if (cached) {
      setEventCategory(db, event.id, cached)
      bumpCacheSeen(db, key)
      continue
    }

    // Layer 2: local keyword model
    const local = classifyLocally(event.title, event.calendarName, model)
    if (local) {
      setEventCategory(db, event.id, local.category)
      writeCache(db, key, local.category, local.confidence, 'local_model')
      continue
    }

    // Layer 3+4: queue for Ollama first, then Claude for remaining
    if (!ollamaQueue.has(key)) ollamaQueue.set(key, [])
    ollamaQueue.get(key)!.push(event.id)
  }

  // Run Ollama on the full queue, then keep only misses/low-confidence for Claude
  if (ollamaQueue.size > 0) {
    const ollamaTitles = [...ollamaQueue.keys()]
    // Persist each batch as it returns so a restart mid-run keeps what's done.
    await classifyWithOllama(ollamaTitles, 0.65, (batchResults) => {
      for (const [normalizedTitle, category] of Object.entries(batchResults)) {
        writeCache(db, normalizedTitle, category, 0.7, 'ollama')
        for (const id of ollamaQueue.get(normalizedTitle) ?? []) {
          setEventCategory(db, id, category)
        }
        ollamaQueue.delete(normalizedTitle)  // resolved — don't send to Claude
      }
    })
    // Remaining entries in ollamaQueue are low-confidence → escalate to Claude
    for (const [key, ids] of ollamaQueue.entries()) {
      if (!claudeQueue.has(key)) claudeQueue.set(key, [])
      claudeQueue.get(key)!.push(...ids)
    }
  }

  if (skipped.size > 0) {
    console.log(`[categorization] Skipped ${skipped.size} unresolved titles still in cooldown`)
  }
  if (claudeQueue.size === 0) return

  const uniqueTitles = [...claudeQueue.keys()]
  console.log(`[categorization] Sending ${uniqueTitles.length} unique titles to Claude`)

  const categoryNames = getCategories(db).map(c => c.name)

  try {
    const results = await categorizeTitlesWithClaude(uniqueTitles, apiKey, categoryNames)
    clearAiError()
    for (const [normalizedTitle, category] of Object.entries(results)) {
      writeCache(db, normalizedTitle, category, 0.8, 'claude')
      for (const id of claudeQueue.get(normalizedTitle) ?? []) {
        setEventCategory(db, id, category)
      }
    }
    // Titles that came back without a category: Ollama was low-confidence and
    // Claude returned nothing usable. Park them so they aren't retried every sync.
    let unresolved = 0
    for (const normalizedTitle of uniqueTitles) {
      if (!(normalizedTitle in results)) {
        markUnresolved(db, normalizedTitle, 'no_category')
        unresolved++
      }
    }
    if (unresolved > 0) console.log(`[categorization] Marked ${unresolved} titles unresolved`)
  } catch (err) {
    recordAiError(err)
    console.error('[main] categorizeTitlesWithClaude failed:', err)
    // The whole batch failed (bad key, credits, network). Back these titles off
    // too, with the error recorded, so a dead API doesn't re-run Ollama hourly.
    const reason = `claude_error: ${(err as Error)?.message?.slice(0, 160) ?? String(err)}`
    for (const normalizedTitle of uniqueTitles) markUnresolved(db, normalizedTitle, reason)
  }
}

// ─── Analysis helper ─────────────────────────────────────────────────────────

const ANALYSIS_REFRESH_MS = 24 * 60 * 60 * 1000

async function analyzeWeek(weekKey: string, apiKey: string): Promise<void> {
  if (isFutureWeek(weekKey)) return

  const events = getWeekEvents(db, weekKey)
  if (events.length === 0) return

  // Categorization has already run globally before this point.
  // Events still missing a category (e.g. Claude batch failure) fall back to 'Other' for display only.
  const categorizedEvents = getWeekEvents(db, weekKey)

  const isTimedAnalysisEvent = (e: typeof categorizedEvents[number]) => {
    if (e.isAllDay) return false
    if (e.durationMinutes >= 1440) return false

    const sameDay =
      e.start.getFullYear() === e.end.getFullYear() &&
      e.start.getMonth() === e.end.getMonth() &&
      e.start.getDate() === e.end.getDate()

    return sameDay
  }

  // Compute breakdown from timed, single-day events only.
  const timedEvents = categorizedEvents.filter(isTimedAnalysisEvent)
  const totalMinutes = timedEvents.reduce((sum, e) => sum + e.durationMinutes, 0)
  const breakdown: Record<string, number> = {}
  if (totalMinutes > 0) {
    for (const e of timedEvents) {
      const cat = e.category ?? 'Other'
      breakdown[cat] = (breakdown[cat] ?? 0) + e.durationMinutes
    }
    for (const cat of Object.keys(breakdown)) {
      breakdown[cat] = Math.round((breakdown[cat] / totalMinutes) * 1000) / 10
    }
  }

  // Get history strictly before this week — never include the current or future weeks
  // as context when generating insights (prevents data leakage from future calendar entries)
  const recentBreakdowns = getRecentWeeklyBreakdowns(db, 8, weekKey)
  const intentionsRow = getIntentions(db, weekKey)
  const intentions = intentionsRow?.intentions ?? []

  let themes: ThematicDay[] = []
  let insights: InsightCard[] = []

  try {
    themes = await generateThematicDays(recentBreakdowns, timedEvents, apiKey, intentions)
    clearAiError()
  } catch (err) {
    recordAiError(err)
    console.error('[main] generateThematicDays failed:', err)
  }

  try {
    insights = await generateInsights(recentBreakdowns, timedEvents, apiKey, intentions)
    clearAiError()
  } catch (err) {
    recordAiError(err)
    console.error('[main] generateInsights failed:', err)
  }

  saveWeekAnalysis(db, {
    weekKey,
    breakdown,
    themes,
    insights,
    generatedAt: Date.now()
  })
}

// ─── Sync handler ────────────────────────────────────────────────────────────

async function performSync(): Promise<void> {
  if (!mainWindow) return

  const send = (status: object) => {
    mainWindow?.webContents.send('sync-status', status)
  }

  send({ status: 'syncing', source: 'eventkit' })

  try {
    clearAiError()
    const resourcesPath = app.isPackaged
      ? process.resourcesPath
      : path.join(app.getAppPath(), 'resources')

    const { eventsImported, source } = await syncCalendars(db, resourcesPath)
    const totalEvents = getEventCount(db)

    send({ status: 'done', eventsImported, totalEvents })

    const apiKey = getApiKey(app.getPath('userData'))
    if (!apiKey) {
      console.warn('[main] No ANTHROPIC_API_KEY — skipping categorization and analysis')
      return
    }

    // Run categorization pipeline across all uncategorized events (global, not per-week)
    await runCategorizationPipeline(apiKey)

    // Analyze the current week only, and at most once a day: this runs on every
    // hourly sync, and each analysis is two Opus calls. Saving intentions
    // deletes the stored analysis, which forces a fresh one. Past weeks are
    // never analyzed here; the user asks for those one at a time.
    const weekKey = currentWeekKey()
    const existing = getWeekAnalysis(db, weekKey)
    if (!existing || Date.now() - existing.generatedAt > ANALYSIS_REFRESH_MS) {
      await analyzeWeek(weekKey, apiKey)
    }

    // The calendar itself synced; a failed analysis call is reported alongside
    // it instead of being shown as a failed sync.
    send({ status: 'done', eventsImported, totalEvents, aiError: lastAiErrorMessage ?? undefined })
  } catch (err: any) {
    console.error('[main] Sync error:', err)
    send({ status: 'error', message: err?.message ?? String(err) })
  }
}

// ─── Window ───────────────────────────────────────────────────────────────────

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 900,
    minHeight: 600,
    titleBarStyle: 'hiddenInset',
    backgroundColor: '#0f0f0f',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  })

  const isDev = !app.isPackaged

  if (isDev) {
    mainWindow.loadURL('http://localhost:5173')
    mainWindow.webContents.openDevTools()
  } else {
    mainWindow.loadFile(path.join(__dirname, '../dist/index.html'))
  }

  mainWindow.on('closed', () => {
    mainWindow = null
  })
}

// ─── IPC handlers ────────────────────────────────────────────────────────────

function registerIpcHandlers(): void {
  ipcMain.handle('get-week-events', (_event, weekKey: string) => {
    try {
      const events = getWeekEvents(db, weekKey)
      // Serialize dates for IPC transport
      return events.map(e => ({
        ...e,
        start: e.start.toISOString(),
        end: e.end.toISOString()
      }))
    } catch (err) {
      console.error('[main] get-week-events error:', err)
      return []
    }
  })

  ipcMain.handle('get-week-analysis', async (_event, weekKey: string) => {
    try {
      if (isFutureWeek(weekKey)) return null

      const existing = getWeekAnalysis(db, weekKey)
      if (existing) return existing
      // Opening a week never spends API calls; see generate-week-analysis.
      return null
    } catch (err) {
      console.error('[main] get-week-analysis error:', err)
      return null
    }
  })

  // Explicit, per-week request from the Insights and Thematic Days views.
  ipcMain.handle('generate-week-analysis', async (_event, weekKey: string) => {
    try {
      if (isFutureWeek(weekKey)) return { success: false, error: 'Future weeks are not analyzed' }
      const apiKey = getApiKey(app.getPath('userData'))
      if (!apiKey) return { success: false, error: 'No API key configured' }
      if (getWeekEvents(db, weekKey).length === 0) return { success: false, error: 'No events in this week' }

      clearAiError()
      await runCategorizationPipeline(apiKey)
      await analyzeWeek(weekKey, apiKey)
      if (lastAiErrorMessage) return { success: false, error: lastAiErrorMessage }
      return { success: true, analysis: getWeekAnalysis(db, weekKey) }
    } catch (err: any) {
      console.error('[main] generate-week-analysis error:', err)
      return { success: false, error: err?.message ?? String(err) }
    }
  })

  ipcMain.handle('trigger-sync', async () => {
    await performSync()
  })

  ipcMain.handle('correct-category', (_event, eventId: string, newCategory: string) => {
    try {
      const row = db.prepare(
        'SELECT title, calendar_name FROM events WHERE id = ?'
      ).get(eventId) as { title: string; calendar_name: string } | undefined

      if (!row) return { success: false }

      setEventCategory(db, eventId, newCategory)
      writeCache(db, normalizeTitle(row.title, row.calendar_name), newCategory, 1.0, 'user')

      return { success: true }
    } catch (err) {
      console.error('[main] correct-category error:', err)
      return { success: false }
    }
  })

  // ── Settings ────────────────────────────────────────────────────────────────

  ipcMain.handle('get-api-key', () => {
    const key = getApiKey(app.getPath('userData'))
    if (!key) return { configured: false, masked: '' }
    const masked = key.length > 12
      ? `${key.slice(0, 10)}…${key.slice(-4)}`
      : '(configured)'
    return { configured: true, masked }
  })

  ipcMain.handle('get-ai-status', () => {
    return { lastError: lastAiErrorMessage }
  })

  ipcMain.handle('save-api-key', (_event, key: string) => {
    try {
      const userDataPath = app.getPath('userData')
      const existing = loadConfig(userDataPath)
      saveConfig(userDataPath, { ...existing, apiKey: key.trim() })
      return { success: true }
    } catch (err) {
      console.error('[main] save-api-key error:', err)
      return { success: false }
    }
  })

  ipcMain.handle('get-cache-entries', () => {
    try {
      return getCacheEntries(db)
    } catch (err) {
      console.error('[main] get-cache-entries error:', err)
      return []
    }
  })

  ipcMain.handle('update-cache-entry', (_event, normalizedTitle: string, newCategory: string) => {
    try {
      // Update cache with user confidence (highest priority)
      writeCache(db, normalizedTitle, newCategory, 1.0, 'user')

      // Update all events whose titles normalize to this key
      const calendarName = normalizedTitle.split('|')[0]
      const rows = db.prepare(
        'SELECT id, title, calendar_name FROM events WHERE calendar_name = ?'
      ).all(calendarName) as Array<{ id: string; title: string; calendar_name: string }>

      for (const row of rows) {
        if (normalizeTitle(row.title, row.calendar_name) === normalizedTitle) {
          setEventCategory(db, row.id, newCategory)
        }
      }

      return { success: true }
    } catch (err) {
      console.error('[main] update-cache-entry error:', err)
      return { success: false }
    }
  })

  ipcMain.handle('delete-cache-entry', (_event, normalizedTitle: string) => {
    try {
      deleteCacheEntry(db, normalizedTitle)
      return { success: true }
    } catch (err) {
      console.error('[main] delete-cache-entry error:', err)
      return { success: false }
    }
  })

  // ── Category management ─────────────────────────────────────────────────────

  ipcMain.handle('get-categories', () => {
    try {
      return getCategories(db)
    } catch (err) {
      console.error('[main] get-categories error:', err)
      return []
    }
  })

  ipcMain.handle('add-category', (_event, name: string, color: string) => {
    try {
      addCategory(db, name, color)
      return { success: true }
    } catch (err) {
      console.error('[main] add-category error:', err)
      return { success: false }
    }
  })

  ipcMain.handle('update-category-color', (_event, name: string, color: string) => {
    try {
      updateCategoryColor(db, name, color)
      return { success: true }
    } catch (err) {
      console.error('[main] update-category-color error:', err)
      return { success: false }
    }
  })

  ipcMain.handle('update-category-name', (_event, oldName: string, newName: string) => {
    try {
      updateCategoryName(db, oldName, newName)
      return { success: true }
    } catch (err) {
      console.error('[main] update-category-name error:', err)
      return { success: false }
    }
  })

  ipcMain.handle('delete-category', (_event, name: string) => {
    try {
      deleteCategory(db, name)
      return { success: true }
    } catch (err) {
      console.error('[main] delete-category error:', err)
      return { success: false }
    }
  })

  ipcMain.handle('get-intentions', (_event, weekKey: string) => {
    try {
      return getIntentions(db, weekKey)
    } catch (err) {
      console.error('[main] get-intentions error:', err)
      return null
    }
  })

  ipcMain.handle('save-intentions', async (_event, weekKey: string, intentions: string[]) => {
    try {
      const filtered = intentions.map(s => s.trim()).filter(Boolean).slice(0, 3)
      saveIntentions(db, weekKey, filtered)
      // Invalidate cached analysis so it regenerates with the new intentions
      db.prepare('DELETE FROM weekly_analysis WHERE week_key = ?').run(weekKey)
      const apiKey = getApiKey(app.getPath('userData'))
      if (apiKey) {
        analyzeWeek(weekKey, apiKey).catch(err =>
          console.error('[main] Re-analysis after intentions save failed:', err)
        )
      }
      return { success: true }
    } catch (err) {
      console.error('[main] save-intentions error:', err)
      return { success: false }
    }
  })

  // ── Terms, habits and the weekly check-in ──────────────────────────────────

  const intentionsFor = (weekKey: string): string[] => getIntentions(db, weekKey)?.intentions ?? []

  ipcMain.handle('get-terms', () => {
    try { return getTerms(db) } catch (err) {
      console.error('[main] get-terms error:', err)
      return []
    }
  })

  ipcMain.handle('save-term', (_event, term) => {
    try { return { success: true, term: saveTerm(db, term) } } catch (err: any) {
      return { success: false, error: err?.message ?? String(err) }
    }
  })

  ipcMain.handle('delete-term', (_event, id: number) => {
    try { deleteTerm(db, id); return { success: true } } catch (err: any) {
      return { success: false, error: err?.message ?? String(err) }
    }
  })

  ipcMain.handle('get-habits', () => {
    try { return getHabits(db) } catch (err) {
      console.error('[main] get-habits error:', err)
      return []
    }
  })

  ipcMain.handle('save-habit', (_event, habit) => {
    try { return { success: true, id: saveHabit(db, habit) } } catch (err: any) {
      return { success: false, error: err?.message ?? String(err) }
    }
  })

  ipcMain.handle('delete-habit', (_event, id: number) => {
    try { deleteHabit(db, id); return { success: true } } catch (err: any) {
      return { success: false, error: err?.message ?? String(err) }
    }
  })

  ipcMain.handle('get-checkin', (_event, weekKey: string) => {
    try { return getWeeklyCheckin(db, weekKey, intentionsFor) } catch (err) {
      console.error('[main] get-checkin error:', err)
      return null
    }
  })

  // Saves the notes for this week and the intentions for the next one. Unlike
  // save-intentions this never calls the API: next week has no analysis yet.
  ipcMain.handle('save-checkin', (_event, weekKey: string, notes: Record<number, string>, reflection: string, nextWeekKey: string, nextIntentions: string[]) => {
    try {
      saveWeeklyCheckin(db, weekKey, notes, reflection)
      const filtered = (nextIntentions ?? []).map(s => String(s).trim()).filter(Boolean).slice(0, 3)
      saveIntentions(db, nextWeekKey, filtered)
      return { success: true }
    } catch (err: any) {
      console.error('[main] save-checkin error:', err)
      return { success: false, error: err?.message ?? String(err) }
    }
  })

  ipcMain.handle('get-historical-breakdowns', (_event, count: number) => {
    try {
      // getRecentWeeklyBreakdowns returns DESC; reverse to chronological for the chart
      return getRecentWeeklyBreakdowns(db, count)
        .filter(wb => !isFutureWeek(wb.weekKey))
        .reverse()
    } catch (err) {
      console.error('[main] get-historical-breakdowns error:', err)
      return []
    }
  })

  ipcMain.handle('get-all-historical-breakdowns', () => {
    try {
      // Compute breakdowns from ALL events (10-year history)
      // No pre-computation needed — just aggregation
      return getAllHistoricalBreakdowns(db)
        .filter(wb => !isFutureWeek(wb.weekKey))
    } catch (err) {
      console.error('[main] get-all-historical-breakdowns error:', err)
      return []
    }
  })

  ipcMain.handle('import-ics', async (_event, filePath: string) => {
    try {
      const events = parseIcsFile(filePath)
      upsertEvents(db, events)

      mainWindow?.webContents.send('sync-status', {
        status: 'done',
        eventsImported: events.length
      })

      // Analyze the weeks that were affected
      const apiKey = getApiKey(app.getPath('userData'))
      if (apiKey && events.length > 0) {
        await runCategorizationPipeline(apiKey)

        const weekKeys = [...new Set(events.map(e => {
          const week = getISOWeek(e.start)
          const year = getISOWeekYear(e.start)
          return `${year}-W${String(week).padStart(2, '0')}`
        }))]

        for (const weekKey of weekKeys) {
          if (isFutureWeek(weekKey)) continue
          await analyzeWeek(weekKey, apiKey)
        }
      }

      return { success: true, count: events.length }
    } catch (err: any) {
      console.error('[main] import-ics error:', err)
      mainWindow?.webContents.send('sync-status', {
        status: 'error',
        message: err?.message ?? String(err)
      })
      return { success: false, count: 0 }
    }
  })

  // ── Agent ───────────────────────────────────────────────────────────────────

  ipcMain.handle('trigger-week-plan', async (_event, weekKey: string) => {
    const apiKey = getApiKey(app.getPath('userData'))
    if (!apiKey) return { success: false, error: 'No API key configured' }

    try {
      mainWindow?.webContents.send('agent-status', { status: 'running' })

      const threadId = randomUUID()
      activeWeekPlanThread = threadId

      const graph = createWeekPlanGraph(db, apiKey, (step: TraceStep) => {
        mainWindow?.webContents.send('agent-step', step)
      })

      const events = getWeekEvents(db, weekKey)
      const stream = await graph.stream(
        { weekKey, events },
        { configurable: { thread_id: threadId }, streamMode: 'updates' },
      )

      for await (const chunk of stream) {
        if ('__interrupt__' in chunk) {
          const interruptValue = (chunk as any).__interrupt__[0]?.value
          mainWindow?.webContents.send('agent-interrupted', interruptValue)
          return { success: true, interrupted: true, threadId }
        }
      }

      // Graph completed without reaching human node (shouldn't normally happen)
      activeWeekPlanThread = null
      mainWindow?.webContents.send('agent-done', { summary: 'Planning complete.', proposalCount: 0 })
      return { success: true }
    } catch (err: any) {
      activeWeekPlanThread = null
      recordAiError(err)
      console.error('[main] trigger-week-plan error:', err)
      mainWindow?.webContents.send('agent-done', { error: err?.message })
      return { success: false, error: err?.message ?? String(err) }
    }
  })

  ipcMain.handle('resume-week-plan', async (_event, decision: 'approved' | 'rejected', reason?: string) => {
    if (!activeWeekPlanThread) return { success: false, error: 'No active plan session' }

    const apiKey = getApiKey(app.getPath('userData'))
    if (!apiKey) return { success: false, error: 'No API key configured' }

    const threadId = activeWeekPlanThread

    try {
      const graph = createWeekPlanGraph(db, apiKey, (step: TraceStep) => {
        mainWindow?.webContents.send('agent-step', step)
      })

      const resumeValue = reason ? { decision, reason } : decision
      const stream = await graph.stream(
        new Command({ resume: resumeValue }),
        { configurable: { thread_id: threadId }, streamMode: 'updates' },
      )

      let summary = 'Planning complete.'
      let proposalCount = 0

      for await (const chunk of stream) {
        // Graph may interrupt again if rejected and re-drafted
        if ('__interrupt__' in chunk) {
          const interruptValue = (chunk as any).__interrupt__[0]?.value
          mainWindow?.webContents.send('agent-interrupted', interruptValue)
          return { success: true, interrupted: true }
        }
        for (const v of Object.values(chunk as object)) {
          if ((v as any)?.summary) summary = (v as any).summary
          if ((v as any)?.proposals) proposalCount = ((v as any).proposals as any[]).length
        }
      }

      activeWeekPlanThread = null
      mainWindow?.webContents.send('agent-done', { summary, proposalCount })
      return { success: true }
    } catch (err: any) {
      activeWeekPlanThread = null
      recordAiError(err)
      console.error('[main] resume-week-plan error:', err)
      mainWindow?.webContents.send('agent-done', { error: err?.message })
      return { success: false, error: err?.message ?? String(err) }
    }
  })

  ipcMain.handle('get-proposals', () => {
    try {
      return getPendingProposals(db)
    } catch (err) {
      console.error('[main] get-proposals error:', err)
      return []
    }
  })

  ipcMain.handle('approve-proposal', (_event, proposalId: string) => {
    try {
      updateProposalStatus(db, proposalId, 'approved')
      return { success: true }
    } catch (err) {
      console.error('[main] approve-proposal error:', err)
      return { success: false }
    }
  })

  ipcMain.handle('reject-proposal', (_event, proposalId: string) => {
    try {
      updateProposalStatus(db, proposalId, 'rejected')
      return { success: true }
    } catch (err) {
      console.error('[main] reject-proposal error:', err)
      return { success: false }
    }
  })
}

// ─── App lifecycle ───────────────────────────────────────────────────────────

app.whenReady().then(() => {
  loadDotEnv()
  const userDataPath = app.getPath('userData')
  const dbPath = path.join(userDataPath, 'cadence.db')

  try {
    db = initDb(dbPath)
    console.log('[main] Database initialized at', dbPath)
  } catch (err) {
    console.error('[main] Failed to initialize database:', err)
    app.quit()
    return
  }

  // Purge any stored analysis for future weeks — these should never have been saved
  // and would contaminate historical insights if left in the DB.
  const thisWeek = currentWeekKey()
  const purged = db.prepare(
    `DELETE FROM weekly_analysis WHERE week_key > ?`
  ).run(thisWeek)
  if (purged.changes > 0) {
    console.warn(`[main] Purged ${purged.changes} future-week analysis row(s) from DB`)
  }

  registerIpcHandlers()
  createWindow()

  // Check Ollama availability (non-blocking — just sets the flag)
  checkOllamaAvailable().then(available => {
    console.log(`[main] Ollama available: ${available}`)
  })

  // Initial sync after window is ready
  setTimeout(() => {
    performSync()
  }, 2000)

  // Hourly sync
  setInterval(() => {
    performSync()
  }, 60 * 60 * 1000)

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow()
    }
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})
