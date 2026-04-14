import { app, BrowserWindow, ipcMain, shell } from 'electron'
import path from 'path'
import fs from 'fs'
import { getISOWeek, getYear } from 'date-fns'
import {
  initDb,
  getWeekEvents,
  getWeekAnalysis,
  saveWeekAnalysis,
  upsertEvents,
  getRecentWeeklyBreakdowns,
  getUncategorizedEvents,
  normalizeTitle,
  getCachedCategory,
  writeCache,
  bumpCacheSeen,
  setEventCategory
} from './db'
import { syncCalendars } from './calendarSync'
import { parseIcsFile } from './icsParser'
import { categorizeUniqueTitles, generateThematicDays, generateInsights } from './claudeClient'
import { buildKeywordModel, classifyLocally } from './localClassifier'
import { ThematicDay, InsightCard } from '../src/types'
import Database from 'better-sqlite3'

// ─── Config ──────────────────────────────────────────────────────────────────

const CONFIG_FILE_NAME = 'cadence-config.json'

interface AppConfig {
  apiKey?: string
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
  return process.env.ANTHROPIC_API_KEY ?? loadConfig(userDataPath).apiKey
}

// ─── Week key helper ──────────────────────────────────────────────────────────

function currentWeekKey(): string {
  const now = new Date()
  const week = getISOWeek(now)
  const year = getYear(now)
  return `${year}-W${String(week).padStart(2, '0')}`
}

// ─── App state ────────────────────────────────────────────────────────────────

let mainWindow: BrowserWindow | null = null
let db: Database.Database

// ─── Categorization pipeline ─────────────────────────────────────────────────

async function runCategorizationPipeline(apiKey: string): Promise<void> {
  const uncategorized = getUncategorizedEvents(db)
  if (uncategorized.length === 0) return

  const model = buildKeywordModel(db)
  // normalizedTitle -> event IDs that need Claude (Layer 3)
  const claudeQueue = new Map<string, string[]>()

  for (const event of uncategorized) {
    const key = normalizeTitle(event.title, event.calendarName)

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

    // Layer 3: queue for Claude (deduplicated by title)
    if (!claudeQueue.has(key)) claudeQueue.set(key, [])
    claudeQueue.get(key)!.push(event.id)
  }

  if (claudeQueue.size === 0) return

  const uniqueTitles = [...claudeQueue.keys()]
  console.log(`[categorization] Sending ${uniqueTitles.length} unique titles to Claude`)

  try {
    const results = await categorizeUniqueTitles(uniqueTitles, apiKey)
    for (const [normalizedTitle, category] of Object.entries(results)) {
      writeCache(db, normalizedTitle, category, 0.8, 'claude')
      for (const id of claudeQueue.get(normalizedTitle) ?? []) {
        setEventCategory(db, id, category)
      }
    }
  } catch (err) {
    console.error('[main] categorizeUniqueTitles failed:', err)
  }
}

// ─── Analysis helper ─────────────────────────────────────────────────────────

async function analyzeWeek(weekKey: string, apiKey: string): Promise<void> {
  const events = getWeekEvents(db, weekKey)
  if (events.length === 0) return

  // Categorization has already run globally before this point.
  // Events still missing a category (e.g. Claude batch failure) fall back to 'Other' for display only.
  const categorizedEvents = getWeekEvents(db, weekKey)

  // Compute breakdown
  const totalMinutes = categorizedEvents.reduce((sum, e) => sum + e.durationMinutes, 0)
  const breakdown: Record<string, number> = {}
  if (totalMinutes > 0) {
    for (const e of categorizedEvents) {
      const cat = e.category ?? 'Other'
      breakdown[cat] = (breakdown[cat] ?? 0) + e.durationMinutes
    }
    for (const cat of Object.keys(breakdown)) {
      breakdown[cat] = Math.round((breakdown[cat] / totalMinutes) * 1000) / 10
    }
  }

  // Get history for thematic days and insights
  const recentBreakdowns = getRecentWeeklyBreakdowns(db, 8)

  let themes: ThematicDay[] = []
  let insights: InsightCard[] = []

  try {
    themes = await generateThematicDays(recentBreakdowns, categorizedEvents, apiKey)
  } catch (err) {
    console.error('[main] generateThematicDays failed:', err)
  }

  try {
    insights = await generateInsights(recentBreakdowns, categorizedEvents, apiKey)
  } catch (err) {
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
    const resourcesPath = app.isPackaged
      ? process.resourcesPath
      : path.join(app.getAppPath(), 'resources')

    const { eventsImported, source } = await syncCalendars(db, resourcesPath)

    send({ status: 'done', eventsImported })

    const apiKey = getApiKey(app.getPath('userData'))
    if (!apiKey) {
      console.warn('[main] No API key — skipping Claude analysis')
      return
    }

    // Run categorization pipeline across all uncategorized events (global, not per-week)
    await runCategorizationPipeline(apiKey)

    // Analyze current week
    const weekKey = currentWeekKey()
    await analyzeWeek(weekKey, apiKey)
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

  ipcMain.handle('get-week-analysis', (_event, weekKey: string) => {
    try {
      return getWeekAnalysis(db, weekKey)
    } catch (err) {
      console.error('[main] get-week-analysis error:', err)
      return null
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
          const year = getYear(e.start)
          return `${year}-W${String(week).padStart(2, '0')}`
        }))]

        for (const weekKey of weekKeys) {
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

  registerIpcHandlers()
  createWindow()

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
