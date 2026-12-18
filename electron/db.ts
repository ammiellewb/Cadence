import Database from 'better-sqlite3'
import { getISOWeek, getISOWeekYear } from 'date-fns'
import { CalEvent, WeeklyAnalysis, WeeklyBreakdown } from '../src/types'
import { initHabitTables } from './habits'

export function normalizeTitle(title: string, calendarName: string): string {
  const cleaned = title
    .replace(/\[.*?\]|\(.*?\)|\d{4}-\d{2}-\d{2}/g, '')
    .trim()
    .toLowerCase()
  return `${calendarName}|${cleaned}`
}

// Sentinel category for titles every classification layer failed on.
// Rows with this category are negative-cache entries: they are skipped by the
// pipeline during a cooldown window and never used to train the keyword model.
export const UNRESOLVED_CATEGORY = '__unresolved__'

// Cooldown doubles with each failed attempt: 1d, 2d, 4d, then capped at 7d.
export function unresolvedCooldownMs(attempts: number): number {
  const day = 24 * 60 * 60 * 1000
  return Math.min(7 * day, day * Math.pow(2, Math.max(0, attempts - 1)))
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
      is_all_day INTEGER NOT NULL DEFAULT 0,
      category TEXT,
      source TEXT,
      week_key TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_events_week_key ON events(week_key);
    CREATE INDEX IF NOT EXISTS idx_events_category  ON events(category);
    CREATE INDEX IF NOT EXISTS idx_events_dedup_key ON events(calendar_name, start_ts, title);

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

    CREATE TABLE IF NOT EXISTS weekly_intentions (
      week_key TEXT PRIMARY KEY,
      intentions_json TEXT NOT NULL,
      created_at INTEGER,
      updated_at INTEGER
    );

    CREATE TABLE IF NOT EXISTS title_category_cache (
      normalized_title TEXT PRIMARY KEY,
      category TEXT NOT NULL,
      confidence REAL DEFAULT 1.0,
      source TEXT,
      seen_count INTEGER DEFAULT 1,
      last_seen INTEGER
    );

    CREATE TABLE IF NOT EXISTS categories (
      name TEXT PRIMARY KEY,
      color TEXT NOT NULL,
      is_default INTEGER NOT NULL DEFAULT 0,
      sort_order INTEGER NOT NULL DEFAULT 999
    );

    CREATE TABLE IF NOT EXISTS proposals (
      proposal_id TEXT PRIMARY KEY,
      event_id TEXT NOT NULL,
      action TEXT NOT NULL,
      rationale TEXT NOT NULL,
      new_time TEXT,
      status TEXT NOT NULL DEFAULT 'pending',
      created_at INTEGER
    );

    CREATE INDEX IF NOT EXISTS idx_proposals_status ON proposals(status);
  `)

  initHabitTables(db)

  // Seed default categories (INSERT OR IGNORE so existing rows are untouched)
  const insertCat = db.prepare(`
    INSERT OR IGNORE INTO categories (name, color, is_default, sort_order)
    VALUES (?, ?, 1, ?)
  `)
  const defaults = [
    ['Work',     '#4A90D9', 0],
    ['Research', '#7B68EE', 1],
    ['Personal', '#52C41A', 2],
    ['Classes',  '#FA8C16', 3],
    ['Social',   '#F759AB', 4],
    ['Admin',    '#69C0FF', 5],
    ['Health',   '#73D13D', 6],
    ['Other',    '#8C8C8C', 7],
  ] as const
  for (const [name, color, order] of defaults) {
    insertCat.run(name, color, order)
  }

  // Migrate existing DBs that predate the negative-cache columns
  for (const ddl of [
    `ALTER TABLE title_category_cache ADD COLUMN attempts INTEGER NOT NULL DEFAULT 0`,
    `ALTER TABLE title_category_cache ADD COLUMN last_attempt INTEGER`,
    `ALTER TABLE title_category_cache ADD COLUMN failure_reason TEXT`,
  ]) {
    try { db.exec(ddl) } catch { /* column already exists */ }
  }

  // Migrate existing DBs that predate the is_all_day column
  try {
    db.exec(`ALTER TABLE events ADD COLUMN is_all_day INTEGER NOT NULL DEFAULT 0`)
  } catch {
    // Column already exists — no-op
  }

  // Backfill all-day where older imports stored full-day blocks as timed events.
  db.exec(`
    UPDATE events
    SET is_all_day = 1
    WHERE is_all_day = 0
      AND duration_minutes % 1440 = 0
      AND strftime('%H:%M:%S', start_ts / 1000, 'unixepoch', 'localtime') = '00:00:00'
      AND strftime('%H:%M:%S', end_ts / 1000, 'unixepoch', 'localtime') = '00:00:00'
  `)

  // Remove accidental duplicate imports: exact same calendar + start time + title.
  // Keep a categorized row when available, otherwise keep the earliest row.
  db.exec(`
    WITH ranked AS (
      SELECT
        rowid,
        ROW_NUMBER() OVER (
          PARTITION BY calendar_name, start_ts, title
          ORDER BY CASE WHEN category IS NOT NULL THEN 0 ELSE 1 END, rowid ASC
        ) AS rn
      FROM events
    )
    DELETE FROM events
    WHERE rowid IN (SELECT rowid FROM ranked WHERE rn > 1)
  `)

  return db
}

function computeWeekKey(date: Date): string {
  const week = getISOWeek(date)
  const year = getISOWeekYear(date)
  return `${year}-W${String(week).padStart(2, '0')}`
}

export function upsertEvents(db: Database.Database, events: CalEvent[]): void {
  const upsertByIdStmt = db.prepare(`
    INSERT INTO events (id, title, calendar_name, calendar_color, start_ts, end_ts, duration_minutes, is_all_day, category, source, week_key)
    VALUES (@id, @title, @calendarName, @calendarColor, @startTs, @endTs, @durationMinutes, @isAllDay, @category, @source, @weekKey)
    ON CONFLICT(id) DO UPDATE SET
      title = excluded.title,
      calendar_name = excluded.calendar_name,
      calendar_color = excluded.calendar_color,
      start_ts = excluded.start_ts,
      end_ts = excluded.end_ts,
      duration_minutes = excluded.duration_minutes,
      is_all_day = excluded.is_all_day,
      category = COALESCE(events.category, excluded.category),
      source = excluded.source,
      week_key = excluded.week_key
  `)

  const findDuplicateStmt = db.prepare(`
    SELECT id FROM events
    WHERE calendar_name = ? AND start_ts = ? AND title = ?
    LIMIT 1
  `)

  const updateDuplicateStmt = db.prepare(`
    UPDATE events
    SET
      calendar_color = @calendarColor,
      end_ts = @endTs,
      duration_minutes = @durationMinutes,
      is_all_day = @isAllDay,
      source = @source,
      week_key = @weekKey
    WHERE id = @id
  `)

  const upsertMany = db.transaction((evts: CalEvent[]) => {
    for (const e of evts) {
      const startTs = e.start.getTime()
      const duplicate = findDuplicateStmt.get(e.calendarName, startTs, e.title) as { id: string } | undefined

      if (duplicate && duplicate.id !== e.id) {
        updateDuplicateStmt.run({
          id: duplicate.id,
          calendarColor: e.calendarColor,
          endTs: e.end.getTime(),
          durationMinutes: e.durationMinutes,
          isAllDay: e.isAllDay ? 1 : 0,
          source: e.source,
          weekKey: computeWeekKey(e.start)
        })
        continue
      }

      upsertByIdStmt.run({
        id: e.id,
        title: e.title,
        calendarName: e.calendarName,
        calendarColor: e.calendarColor,
        startTs,
        endTs: e.end.getTime(),
        durationMinutes: e.durationMinutes,
        isAllDay: e.isAllDay ? 1 : 0,
        category: e.category ?? null,
        source: e.source,
        weekKey: computeWeekKey(e.start)
      })
    }
  })

  upsertMany(events)
}

// Remove EventKit rows the calendar no longer has. A sync only ever upserted,
// so a block that was deleted, or a recurring occurrence that was moved (its id
// carries the start time), stayed in SQLite forever and kept counting as time
// spent. `events` must be everything the helper returned for [sinceTs, untilTs).
// Returns the number of rows removed, or -1 when the prune was refused.
export function pruneMissingEvents(
  db: Database.Database,
  sinceTs: number,
  untilTs: number,
  events: CalEvent[]
): number {
  // An empty result is what a revoked Calendar permission looks like; never
  // treat it as "the user deleted everything".
  if (events.length === 0) return -1

  const run = db.transaction((): number => {
    db.exec(`
      CREATE TEMP TABLE IF NOT EXISTS sync_seen (
        id TEXT, calendar_name TEXT, start_ts INTEGER, title TEXT
      );
      DELETE FROM sync_seen;
      CREATE INDEX IF NOT EXISTS temp.idx_sync_seen_id  ON sync_seen(id);
      CREATE INDEX IF NOT EXISTS temp.idx_sync_seen_key ON sync_seen(calendar_name, start_ts, title);
    `)
    const insert = db.prepare('INSERT INTO sync_seen (id, calendar_name, start_ts, title) VALUES (?, ?, ?, ?)')
    for (const e of events) insert.run(e.id, e.calendarName, e.start.getTime(), e.title)

    // A row survives if the helper returned its id, or returned the same
    // calendar + start + title under another id (upsertEvents keeps the older
    // row in that case).
    const missing = `
      source = 'eventkit' AND start_ts >= ? AND start_ts < ?
      AND id NOT IN (SELECT id FROM sync_seen)
      AND NOT EXISTS (
        SELECT 1 FROM sync_seen s
        WHERE s.calendar_name = events.calendar_name
          AND s.start_ts = events.start_ts
          AND s.title = events.title
      )
    `
    const inWindow = (db.prepare(
      `SELECT COUNT(*) AS n FROM events WHERE source = 'eventkit' AND start_ts >= ? AND start_ts < ?`
    ).get(sinceTs, untilTs) as { n: number }).n
    const gone = (db.prepare(`SELECT COUNT(*) AS n FROM events WHERE ${missing}`).get(sinceTs, untilTs) as { n: number }).n

    // A calendar account that failed to load looks like a mass deletion. Past a
    // quarter of the window, assume the read was partial and keep everything.
    if (gone > Math.max(50, inWindow * 0.25)) return -1

    db.prepare(`DELETE FROM events WHERE ${missing}`).run(sinceTs, untilTs)
    db.exec('DELETE FROM sync_seen')
    return gone
  })

  return run()
}

export function getEventCount(db: Database.Database): number {
  const row = db.prepare('SELECT COUNT(*) AS n FROM events').get() as { n: number }
  return row.n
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
    isAllDay: row.is_all_day === 1,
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

// Most recent sync of a given source (e.g. 'eventkit_full'), or null if never run.
export function getLastSyncTime(db: Database.Database, source: string): number | null {
  const row = db.prepare(
    'SELECT MAX(synced_at) AS t FROM sync_log WHERE source = ?'
  ).get(source) as { t: number | null } | undefined
  return row?.t ?? null
}

export function logSync(db: Database.Database, source: string, count: number): void {
  db.prepare(`
    INSERT INTO sync_log (synced_at, source, events_imported)
    VALUES (?, ?, ?)
  `).run(Date.now(), source, count)
}

export function getRecentWeeklyBreakdowns(
  db: Database.Database,
  count: number,
  beforeWeekKey?: string   // exclusive upper bound — omit to get all recent
): WeeklyBreakdown[] {
  const rows = beforeWeekKey
    ? db.prepare(`
        SELECT week_key, breakdown_json FROM weekly_analysis
        WHERE week_key < ?
        ORDER BY week_key DESC
        LIMIT ?
      `).all(beforeWeekKey, count) as any[]
    : db.prepare(`
        SELECT week_key, breakdown_json FROM weekly_analysis
        ORDER BY week_key DESC
        LIMIT ?
      `).all(count) as any[]

  return rows.map(row => ({
    weekKey: row.week_key,
    breakdown: JSON.parse(row.breakdown_json)
  }))
}

// Compute ALL historical breakdowns from events (no pre-computation needed).
// Used for full 10-year trend visualization. Fast — just aggregation + percentile math.
export function getAllHistoricalBreakdowns(db: Database.Database): WeeklyBreakdown[] {
  const rows = db.prepare(`
    SELECT
      week_key,
      COALESCE(category, 'Other') as category,
      SUM(CASE WHEN is_all_day = 0 AND duration_minutes < 1440 THEN duration_minutes ELSE 0 END) as minutes
    FROM events
    WHERE week_key IS NOT NULL
    GROUP BY week_key, COALESCE(category, 'Other')
    ORDER BY week_key ASC
  `).all() as any[]

  // Aggregate by week, then normalize to percentages
  const byWeek = new Map<string, Record<string, number>>()
  for (const row of rows) {
    const week = row.week_key
    if (!byWeek.has(week)) byWeek.set(week, {})
    const breakdown = byWeek.get(week)!
    breakdown[row.category] = (row.minutes ?? 0) as number
  }

  const result: WeeklyBreakdown[] = []
  for (const [week, catMinutes] of byWeek.entries()) {
    const total = Object.values(catMinutes).reduce((s, m) => s + (m || 0), 0)
    const normalized: Record<string, number> = {}
    if (total > 0) {
      for (const [cat, mins] of Object.entries(catMinutes)) {
        normalized[cat] = Math.round(((mins as number) / total) * 1000) / 10  // 1 decimal
      }
    }
    result.push({ weekKey: week, breakdown: normalized })
  }

  return result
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
    isAllDay: row.is_all_day === 1,
    category: undefined,
    source: row.source as 'eventkit' | 'ics'
  }))
}

export function setEventCategory(db: Database.Database, eventId: string, category: string): void {
  db.prepare('UPDATE events SET category = ? WHERE id = ?').run(category, eventId)
}

export function getCachedCategory(db: Database.Database, normalizedTitle: string): string | null {
  const row = db.prepare(
    'SELECT category FROM title_category_cache WHERE normalized_title = ? AND category != ?'
  ).get(normalizedTitle, UNRESOLVED_CATEGORY) as { category: string } | undefined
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
      last_seen = excluded.last_seen,
      failure_reason = NULL
  `).run(normalizedTitle, category, confidence, source, Date.now())
}

// Record that every layer failed to classify this title. attempts/last_attempt
// drive the pipeline cooldown; failure_reason is kept for later review.
export function markUnresolved(db: Database.Database, normalizedTitle: string, reason: string): void {
  db.prepare(`
    INSERT INTO title_category_cache
      (normalized_title, category, confidence, source, seen_count, last_seen, attempts, last_attempt, failure_reason)
    VALUES (?, ?, 0, 'pipeline', 1, ?, 1, ?, ?)
    ON CONFLICT(normalized_title) DO UPDATE SET
      attempts = attempts + 1,
      last_attempt = excluded.last_attempt,
      last_seen = excluded.last_seen,
      failure_reason = excluded.failure_reason
    WHERE category = ?
  `).run(normalizedTitle, UNRESOLVED_CATEGORY, Date.now(), Date.now(), reason, UNRESOLVED_CATEGORY)
}

// Titles whose last failed attempt is still inside the cooldown window.
export function getUnresolvedInCooldown(db: Database.Database, now = Date.now()): Set<string> {
  const rows = db.prepare(
    'SELECT normalized_title, attempts, last_attempt FROM title_category_cache WHERE category = ?'
  ).all(UNRESOLVED_CATEGORY) as Array<{ normalized_title: string; attempts: number; last_attempt: number | null }>
  const cooling = new Set<string>()
  for (const r of rows) {
    if (r.last_attempt != null && now - r.last_attempt < unresolvedCooldownMs(r.attempts)) {
      cooling.add(r.normalized_title)
    }
  }
  return cooling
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

export function getIntentions(
  db: Database.Database,
  weekKey: string
): { intentions: string[]; updatedAt: number } | null {
  const row = db.prepare(
    'SELECT intentions_json, updated_at FROM weekly_intentions WHERE week_key = ?'
  ).get(weekKey) as { intentions_json: string; updated_at: number } | undefined
  if (!row) return null
  return {
    intentions: JSON.parse(row.intentions_json),
    updatedAt: row.updated_at
  }
}

export function saveIntentions(
  db: Database.Database,
  weekKey: string,
  intentions: string[]
): void {
  const now = Date.now()
  db.prepare(`
    INSERT INTO weekly_intentions (week_key, intentions_json, created_at, updated_at)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(week_key) DO UPDATE SET
      intentions_json = excluded.intentions_json,
      updated_at = excluded.updated_at
  `).run(weekKey, JSON.stringify(intentions), now, now)
}

export function getAllCacheEntries(
  db: Database.Database
): Array<{ normalized_title: string; category: string; seen_count: number }> {
  return db.prepare(
    'SELECT normalized_title, category, seen_count FROM title_category_cache WHERE category != ?'
  ).all(UNRESOLVED_CATEGORY) as any[]
}

export interface CacheRow {
  normalized_title: string
  category: string
  confidence: number
  source: string
  seen_count: number
  last_seen: number
  attempts: number
  last_attempt: number | null
  failure_reason: string | null
}

export function getCacheEntries(db: Database.Database): CacheRow[] {
  return db.prepare(`
    SELECT normalized_title, category, confidence, source, seen_count, last_seen,
           attempts, last_attempt, failure_reason
    FROM title_category_cache
    ORDER BY seen_count DESC
  `).all() as CacheRow[]
}

export function deleteCacheEntry(db: Database.Database, normalizedTitle: string): void {
  db.prepare('DELETE FROM title_category_cache WHERE normalized_title = ?').run(normalizedTitle)
}

// ─── Category management ──────────────────────────────────────────────────────

export interface Category {
  name: string
  color: string
  is_default: boolean
  sort_order: number
}

export function getCategories(db: Database.Database): Category[] {
  return (db.prepare(`
    SELECT name, color, is_default, sort_order
    FROM categories
    ORDER BY sort_order ASC, name ASC
  `).all() as any[]).map(r => ({ ...r, is_default: r.is_default === 1 }))
}

export function addCategory(db: Database.Database, name: string, color: string): void {
  db.prepare(`
    INSERT INTO categories (name, color, is_default, sort_order) VALUES (?, ?, 0, 999)
  `).run(name.trim(), color)
}

export function updateCategoryColor(db: Database.Database, name: string, color: string): void {
  db.prepare('UPDATE categories SET color = ? WHERE name = ?').run(color, name)
}

export function updateCategoryName(
  db: Database.Database,
  oldName: string,
  newName: string
): void {
  const trimmed = newName.trim()
  if (!trimmed || trimmed === oldName) return

  db.transaction(() => {
    db.prepare('UPDATE categories SET name = ? WHERE name = ?').run(trimmed, oldName)
    db.prepare('UPDATE events SET category = ? WHERE category = ?').run(trimmed, oldName)
    db.prepare('UPDATE title_category_cache SET category = ? WHERE category = ?').run(trimmed, oldName)
  })()
}

export function deleteCategory(db: Database.Database, name: string): void {
  // Reassign any events/cache entries to 'Other' then remove the category
  db.transaction(() => {
    db.prepare(`UPDATE events SET category = 'Other' WHERE category = ?`).run(name)
    db.prepare(`UPDATE title_category_cache SET category = 'Other' WHERE category = ?`).run(name)
    db.prepare('DELETE FROM categories WHERE name = ? AND is_default = 0').run(name)
  })()
}

// ─── Proposals ────────────────────────────────────────────────────────────────

export interface Proposal {
  proposal_id: string
  event_id: string
  event_title?: string
  action: 'move' | 'consolidate' | 'protect' | 'flag'
  rationale: string
  new_time?: string
  status: 'pending' | 'approved' | 'rejected'
  created_at: number
}

export function getPendingProposals(db: Database.Database): Proposal[] {
  const rows = db.prepare(`
    SELECT p.proposal_id, p.event_id, p.action, p.rationale, p.new_time, p.status, p.created_at,
           e.title as event_title
    FROM proposals p
    LEFT JOIN events e ON e.id = p.event_id
    WHERE p.status = 'pending'
    ORDER BY p.created_at DESC
  `).all() as any[]

  return rows.map(r => ({
    proposal_id: r.proposal_id,
    event_id: r.event_id,
    event_title: r.event_title ?? undefined,
    action: r.action as Proposal['action'],
    rationale: r.rationale,
    new_time: r.new_time ?? undefined,
    status: r.status as Proposal['status'],
    created_at: r.created_at,
  }))
}

export function updateProposalStatus(
  db: Database.Database,
  proposalId: string,
  status: 'approved' | 'rejected',
): void {
  db.prepare('UPDATE proposals SET status = ? WHERE proposal_id = ?').run(status, proposalId)
}
