import { McpServer } from '@modelcontextprotocol/sdk/server/mcp'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio'
import { z } from 'zod'
import Database from 'better-sqlite3'
import path from 'path'
import os from 'os'
import { ProposedChangeSchema } from '../agent/schemas'

// ─── DB path resolution ───────────────────────────────────────────────────────

function resolveDbPath(): string {
  // Accept --db-path argument for explicit override
  const dbArgIdx = process.argv.indexOf('--db-path')
  if (dbArgIdx !== -1 && process.argv[dbArgIdx + 1]) {
    return process.argv[dbArgIdx + 1]
  }
  // macOS default: ~/Library/Application Support/Cadence/cadence.db
  return path.join(os.homedir(), 'Library', 'Application Support', 'Cadence', 'cadence.db')
}

// ─── DB helpers ───────────────────────────────────────────────────────────────

function getWeekEvents(db: Database.Database, weekKey: string) {
  return (db.prepare(`
    SELECT id, title, calendar_name, category, start_ts, end_ts, duration_minutes, is_all_day
    FROM events WHERE week_key = ? ORDER BY start_ts ASC
  `).all(weekKey) as any[]).map(r => ({
    id: r.id,
    title: r.title,
    calendar: r.calendar_name,
    category: r.category ?? 'Other',
    start: new Date(r.start_ts).toISOString(),
    end: new Date(r.end_ts).toISOString(),
    durationMinutes: r.duration_minutes,
    isAllDay: r.is_all_day === 1,
  }))
}

function getCategoryBreakdown(db: Database.Database, weekKey: string) {
  const rows = db.prepare(`
    SELECT category, SUM(duration_minutes) as minutes
    FROM events
    WHERE week_key = ? AND is_all_day = 0 AND duration_minutes < 1440
    GROUP BY category
  `).all(weekKey) as any[]
  const total = rows.reduce((s, r) => s + (r.minutes ?? 0), 0)
  const breakdown: Record<string, number> = {}
  if (total > 0) {
    for (const r of rows) {
      breakdown[r.category ?? 'Other'] = Math.round(((r.minutes ?? 0) / total) * 1000) / 10
    }
  }
  return { breakdown, totalMinutes: total }
}

function getContextSwitches(db: Database.Database, date: string) {
  const dateObj = new Date(date)
  const startTs = new Date(dateObj.getFullYear(), dateObj.getMonth(), dateObj.getDate()).getTime()
  const endTs = startTs + 86400000

  const rows = db.prepare(`
    SELECT category, start_ts, end_ts FROM events
    WHERE start_ts >= ? AND start_ts < ? AND is_all_day = 0
    ORDER BY start_ts ASC
  `).all(startTs, endTs) as any[]

  let switches = 0
  for (let i = 1; i < rows.length; i++) {
    const prev = rows[i - 1]
    const curr = rows[i]
    const gapMinutes = (curr.start_ts - prev.end_ts) / 60000
    if ((prev.category ?? 'Other') !== (curr.category ?? 'Other') && gapMinutes >= 0 && gapMinutes < 30) {
      switches++
    }
  }
  return { date, contextSwitches: switches, events: rows.length }
}

function getThematicDayScores(db: Database.Database) {
  const rows = db.prepare(`
    SELECT week_key, themes_json FROM weekly_analysis ORDER BY week_key DESC LIMIT 4
  `).all() as any[]
  return rows.map(r => ({
    weekKey: r.week_key,
    themes: JSON.parse(r.themes_json ?? '[]'),
  }))
}

// ─── Server ───────────────────────────────────────────────────────────────────

async function main() {
  const dbPath = resolveDbPath()
  let db: Database.Database

  try {
    db = new Database(dbPath, { readonly: true })
  } catch (err: any) {
    console.error(`[cadence-mcp] Cannot open database at ${dbPath}: ${err.message}`)
    process.exit(1)
  }

  const server = new McpServer({
    name: 'cadence',
    version: '1.0.0',
  })

  server.tool(
    'get_week_events',
    'Get all calendar events for a given ISO week (e.g. 2026-W17)',
    { week_key: z.string().describe('ISO week key like 2026-W17') },
    async ({ week_key }) => ({
      content: [{ type: 'text', text: JSON.stringify(getWeekEvents(db, week_key)) }],
    }),
  )

  server.tool(
    'get_category_breakdown',
    'Get percentage of time per category for a given week',
    { week_key: z.string() },
    async ({ week_key }) => ({
      content: [{ type: 'text', text: JSON.stringify(getCategoryBreakdown(db, week_key)) }],
    }),
  )

  server.tool(
    'get_context_switches',
    'Get context switching count for a specific date (YYYY-MM-DD)',
    { date: z.string().describe('Date in YYYY-MM-DD format') },
    async ({ date }) => ({
      content: [{ type: 'text', text: JSON.stringify(getContextSwitches(db, date)) }],
    }),
  )

  server.tool(
    'get_thematic_day_scores',
    'Get recent thematic day recommendations and fit scores',
    {},
    async () => ({
      content: [{ type: 'text', text: JSON.stringify(getThematicDayScores(db)) }],
    }),
  )

  server.tool(
    'propose_schedule_change',
    'Queue a schedule change proposal for human approval (does not write to calendar)',
    {
      event_id: z.string(),
      action: z.enum(['move', 'consolidate', 'protect', 'flag']),
      rationale: z.string(),
      new_time: z.string().optional(),
    },
    async ({ event_id, action, rationale, new_time }) => {
      try {
        const writableDb = new Database(dbPath)
        const { randomUUID } = await import('crypto')
        writableDb.prepare(`
          INSERT OR REPLACE INTO proposals (proposal_id, event_id, action, rationale, new_time, status, created_at)
          VALUES (?, ?, ?, ?, ?, 'pending', ?)
        `).run(randomUUID(), event_id, action, rationale, new_time ?? null, Date.now())
        writableDb.close()
        return { content: [{ type: 'text', text: JSON.stringify({ queued: true }) }] }
      } catch (err: any) {
        return { content: [{ type: 'text', text: JSON.stringify({ error: err.message }) }] }
      }
    },
  )

  const transport = new StdioServerTransport()
  await server.connect(transport)
  console.error('[cadence-mcp] Server started, listening on stdio')
}

main().catch(err => {
  console.error('[cadence-mcp] Fatal error:', err)
  process.exit(1)
})
