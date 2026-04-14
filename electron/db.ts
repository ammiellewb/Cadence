import Database from 'better-sqlite3'
import { getISOWeek, getYear } from 'date-fns'
import { CalEvent, WeeklyAnalysis, WeeklyBreakdown } from '../src/types'

export function normalizeTitle(title: string, calendarName: string): string {
  const cleaned = title
    .replace(/\[.*?\]|\(.*?\)|\d{4}-\d{2}-\d{2}/g, '')
    .trim()
    .toLowerCase()
  return `${calendarName}|${cleaned}`
}

export function initDb(dbPath: string): Database.Database {
  const db = new Database(dbPath)

  db.exec(`
    CREATE TABLE IF NOT EXISTS events (
      id TEXT PRIMARY KEY,
      title TEXT,
      calendar_name TEXT,
      calendar_color TEXT,
      start_ts INTEGER,
      end_ts INTEGER,
      duration_minutes INTEGER,
      category TEXT,
      source TEXT,
      week_key TEXT
    );

    CREATE TABLE IF NOT EXISTS weekly_analysis (
      week_key TEXT PRIMARY KEY,
      breakdown_json TEXT,
      themes_json TEXT,
      insights_json TEXT,
      generated_at INTEGER
    );

    CREATE TABLE IF NOT EXISTS sync_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      synced_at INTEGER,
      source TEXT,
      events_imported INTEGER
    );

    CREATE TABLE IF NOT EXISTS title_category_cache (
      normalized_title TEXT PRIMARY KEY,
      category TEXT NOT NULL,
      confidence REAL DEFAULT 1.0,
      source TEXT,
      seen_count INTEGER DEFAULT 1,
      last_seen INTEGER
    );
  `)

  return db
}

function computeWeekKey(date: Date): string {
  const week = getISOWeek(date)
  const year = getYear(date)
  return `${year}-W${String(week).padStart(2, '0')}`
}

export function upsertEvents(db: Database.Database, events: CalEvent[]): void {
  const stmt = db.prepare(`
    INSERT INTO events (id, title, calendar_name, calendar_color, start_ts, end_ts, duration_minutes, category, source, week_key)
    VALUES (@id, @title, @calendarName, @calendarColor, @startTs, @endTs, @durationMinutes, @category, @source, @weekKey)
    ON CONFLICT(id) DO UPDATE SET
      title = excluded.title,
      calendar_name = excluded.calendar_name,
      calendar_color = excluded.calendar_color,
      start_ts = excluded.start_ts,
      end_ts = excluded.end_ts,
      duration_minutes = excluded.duration_minutes,
      category = excluded.category,
      source = excluded.source,
      week_key = excluded.week_key
  `)

  const upsertMany = db.transaction((evts: CalEvent[]) => {
    for (const e of evts) {
      stmt.run({
        id: e.id,
        title: e.title,
        calendarName: e.calendarName,
        calendarColor: e.calendarColor,
        startTs: e.start.getTime(),
        endTs: e.end.getTime(),
        durationMinutes: e.durationMinutes,
        category: e.category ?? null,
        source: e.source,
        weekKey: computeWeekKey(e.start)
      })
    }
  })

  upsertMany(events)
}

export function getWeekEvents(db: Database.Database, weekKey: string): CalEvent[] {
  const rows = db.prepare(`
    SELECT * FROM events WHERE week_key = ? ORDER BY start_ts ASC
  `).all(weekKey) as any[]

  return rows.map(row => ({
    id: row.id,
    title: row.title,
    calendarName: row.calendar_name,
    calendarColor: row.calendar_color,
    start: new Date(row.start_ts),
    end: new Date(row.end_ts),
    durationMinutes: row.duration_minutes,
    category: row.category ?? undefined,
    source: row.source as 'eventkit' | 'ics'
  }))
}

export function getWeekAnalysis(db: Database.Database, weekKey: string): WeeklyAnalysis | null {
  const row = db.prepare(`
    SELECT * FROM weekly_analysis WHERE week_key = ?
  `).get(weekKey) as any

  if (!row) return null

  return {
    weekKey: row.week_key,
    breakdown: JSON.parse(row.breakdown_json),
    themes: JSON.parse(row.themes_json),
    insights: JSON.parse(row.insights_json),
    generatedAt: row.generated_at
  }
}

export function saveWeekAnalysis(db: Database.Database, analysis: WeeklyAnalysis): void {
  db.prepare(`
    INSERT INTO weekly_analysis (week_key, breakdown_json, themes_json, insights_json, generated_at)
    VALUES (@weekKey, @breakdownJson, @themesJson, @insightsJson, @generatedAt)
    ON CONFLICT(week_key) DO UPDATE SET
      breakdown_json = excluded.breakdown_json,
      themes_json = excluded.themes_json,
      insights_json = excluded.insights_json,
      generated_at = excluded.generated_at
  `).run({
    weekKey: analysis.weekKey,
    breakdownJson: JSON.stringify(analysis.breakdown),
    themesJson: JSON.stringify(analysis.themes),
    insightsJson: JSON.stringify(analysis.insights),
    generatedAt: analysis.generatedAt
  })
}

export function logSync(db: Database.Database, source: string, count: number): void {
  db.prepare(`
    INSERT INTO sync_log (synced_at, source, events_imported)
    VALUES (?, ?, ?)
  `).run(Date.now(), source, count)
}

export function getRecentWeeklyBreakdowns(db: Database.Database, count: number): WeeklyBreakdown[] {
  const rows = db.prepare(`
    SELECT week_key, breakdown_json FROM weekly_analysis
    ORDER BY week_key DESC
    LIMIT ?
  `).all(count) as any[]

  return rows.map(row => ({
    weekKey: row.week_key,
    breakdown: JSON.parse(row.breakdown_json)
  }))
}

export function getUncategorizedEvents(db: Database.Database): CalEvent[] {
  const rows = db.prepare(`
    SELECT * FROM events WHERE category IS NULL ORDER BY start_ts ASC
  `).all() as any[]

  return rows.map(row => ({
    id: row.id,
    title: row.title,
    calendarName: row.calendar_name,
    calendarColor: row.calendar_color,
    start: new Date(row.start_ts),
    end: new Date(row.end_ts),
    durationMinutes: row.duration_minutes,
    category: undefined,
    source: row.source as 'eventkit' | 'ics'
  }))
}

export function setEventCategory(db: Database.Database, eventId: string, category: string): void {
  db.prepare('UPDATE events SET category = ? WHERE id = ?').run(category, eventId)
}

export function getCachedCategory(db: Database.Database, normalizedTitle: string): string | null {
  const row = db.prepare(
    'SELECT category FROM title_category_cache WHERE normalized_title = ?'
  ).get(normalizedTitle) as { category: string } | undefined
  return row?.category ?? null
}

export function writeCache(
  db: Database.Database,
  normalizedTitle: string,
  category: string,
  confidence: number,
  source: string
): void {
  db.prepare(`
    INSERT INTO title_category_cache (normalized_title, category, confidence, source, seen_count, last_seen)
    VALUES (?, ?, ?, ?, 1, ?)
    ON CONFLICT(normalized_title) DO UPDATE SET
      category = excluded.category,
      confidence = excluded.confidence,
      source = excluded.source,
      seen_count = seen_count + 1,
      last_seen = excluded.last_seen
  `).run(normalizedTitle, category, confidence, source, Date.now())
}

export function bumpCacheSeen(db: Database.Database, normalizedTitle: string): void {
  db.prepare(`
    UPDATE title_category_cache SET seen_count = seen_count + 1, last_seen = ? WHERE normalized_title = ?
  `).run(Date.now(), normalizedTitle)
}

export function getCacheSize(db: Database.Database): number {
  const row = db.prepare(
    'SELECT COUNT(*) as count FROM title_category_cache'
  ).get() as { count: number }
  return row.count
}

export function getAllCacheEntries(
  db: Database.Database
): Array<{ normalized_title: string; category: string; seen_count: number }> {
  return db.prepare(
    'SELECT normalized_title, category, seen_count FROM title_category_cache'
  ).all() as any[]
}
