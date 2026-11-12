import { z } from 'zod'
import { randomUUID } from 'crypto'
import Database from 'better-sqlite3'

// Provider-neutral tool definition. The draft node wraps each one for the
// Anthropic tool runner; the MCP server or tests can call `execute` directly.
export interface ToolDef<S extends z.ZodType = z.ZodType> {
  description: string
  inputSchema: S
  execute: (input: z.infer<S>) => Promise<unknown>
}

function tool<S extends z.ZodType>(def: ToolDef<S>): ToolDef<S> {
  return def
}

// All tools run in the Electron main process with direct db access.
export function createTools(db: Database.Database) {
  return {
    query_calendar_db: tool({
      description: 'Query events from SQLite for a given week or date range',
      inputSchema: z.object({
        week_key: z.string().optional(),
        start_date: z.string().optional(),
        end_date: z.string().optional(),
      }),
      execute: async (input) => {
        const { week_key, start_date, end_date } = input
        try {
          let rows: any[]
          if (week_key) {
            rows = db.prepare('SELECT id, title, calendar_name, category, start_ts, end_ts, duration_minutes, is_all_day FROM events WHERE week_key = ? ORDER BY start_ts ASC').all(week_key) as any[]
          } else if (start_date && end_date) {
            const startTs = new Date(start_date).getTime()
            const endTs = new Date(end_date).getTime()
            rows = db.prepare('SELECT id, title, calendar_name, category, start_ts, end_ts, duration_minutes, is_all_day FROM events WHERE start_ts >= ? AND start_ts <= ? ORDER BY start_ts ASC').all(startTs, endTs) as any[]
          } else {
            return { error: 'Provide week_key or start_date+end_date' }
          }
          return {
            events: rows.map(r => ({
              id: r.id,
              title: r.title,
              calendar: r.calendar_name,
              category: r.category ?? 'Other',
              start: new Date(r.start_ts).toISOString(),
              end: new Date(r.end_ts).toISOString(),
              durationMinutes: r.duration_minutes,
              isAllDay: r.is_all_day === 1,
            })),
            count: rows.length,
          }
        } catch (err: any) {
          return { error: String(err.message) }
        }
      },
    }),

    get_context_switch_score: tool({
      description: 'Get context switching count and high-switch days for a week',
      inputSchema: z.object({ week_key: z.string() }),
      execute: async (input) => {
        const { week_key } = input
        try {
          const rows = db.prepare(`
            SELECT category, start_ts, end_ts, is_all_day
            FROM events
            WHERE week_key = ? AND is_all_day = 0
            ORDER BY start_ts ASC
          `).all(week_key) as any[]

          const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
          const byDay = new Map<number, typeof rows>()
          for (const r of rows) {
            const dow = new Date(r.start_ts).getDay()
            if (!byDay.has(dow)) byDay.set(dow, [])
            byDay.get(dow)!.push(r)
          }

          let totalSwitches = 0
          const dayScores: Record<string, number> = {}
          for (const [dow, events] of byDay.entries()) {
            let switches = 0
            for (let i = 1; i < events.length; i++) {
              const prev = events[i - 1]
              const curr = events[i]
              const gapMinutes = (curr.start_ts - prev.end_ts) / 60000
              if ((prev.category ?? 'Other') !== (curr.category ?? 'Other') && gapMinutes >= 0 && gapMinutes < 30) switches++
            }
            totalSwitches += switches
            dayScores[DAY_NAMES[dow]] = switches
          }

          return {
            totalSwitches,
            dayScores,
            highSwitchDays: Object.entries(dayScores).filter(([, n]) => n >= 2).map(([d]) => d),
            week_key,
          }
        } catch (err: any) {
          return { error: String(err.message) }
        }
      },
    }),

    get_category_breakdown: tool({
      description: 'Get percentage of time per category for a week',
      inputSchema: z.object({ week_key: z.string() }),
      execute: async (input) => {
        const { week_key } = input
        try {
          const rows = db.prepare(`
            SELECT category, SUM(duration_minutes) as minutes
            FROM events
            WHERE week_key = ? AND is_all_day = 0 AND duration_minutes < 1440
            GROUP BY category
          `).all(week_key) as any[]
          const total = rows.reduce((s: number, r: any) => s + (r.minutes ?? 0), 0)
          const breakdown: Record<string, number> = {}
          if (total > 0) {
            for (const r of rows) {
              breakdown[r.category ?? 'Other'] = Math.round(((r.minutes ?? 0) / total) * 1000) / 10
            }
          }
          return { breakdown, totalMinutes: total, week_key }
        } catch (err: any) {
          return { error: String(err.message) }
        }
      },
    }),

    get_historical_deep_work_rate: tool({
      description: 'Get % of weekdays with 1+ uninterrupted hour of Work/Research over the last N weeks',
      inputSchema: z.object({ n_weeks: z.number().default(4) }),
      execute: async (input) => {
        const { n_weeks } = input
        try {
          const weeks = db.prepare('SELECT DISTINCT week_key FROM events ORDER BY week_key DESC LIMIT ?').all(n_weeks) as any[]
          if (weeks.length === 0) return { rate: 0, weeksAnalyzed: 0 }

          let deepWorkDays = 0
          let totalWeekdays = 0

          for (const { week_key } of weeks) {
            const rows = db.prepare(`
              SELECT start_ts, duration_minutes, is_all_day, category
              FROM events
              WHERE week_key = ? AND is_all_day = 0 AND category IN ('Work', 'Research')
              ORDER BY start_ts ASC
            `).all(week_key) as any[]

            const byDay = new Map<number, typeof rows>()
            for (const r of rows) {
              const dow = new Date(r.start_ts).getDay()
              if (dow === 0 || dow === 6) continue
              if (!byDay.has(dow)) byDay.set(dow, [])
              byDay.get(dow)!.push(r)
            }
            totalWeekdays += 5
            for (const [, events] of byDay.entries()) {
              if (events.some((e: any) => e.duration_minutes >= 60)) deepWorkDays++
            }
          }

          const rate = totalWeekdays > 0 ? Math.round((deepWorkDays / totalWeekdays) * 100) : 0
          return { rate, deepWorkDays, totalWeekdays, weeksAnalyzed: weeks.length }
        } catch (err: any) {
          return { error: String(err.message) }
        }
      },
    }),

    get_open_tasks: tool({
      description: 'Returns pending tasks from connected sources (stub — not yet connected)',
      inputSchema: z.object({
        source: z.enum(['linear', 'notion', 'reminders', 'all']).default('all'),
        priority: z.enum(['p0', 'p1', 'all']).default('all'),
      }),
      execute: async (input) => ({
        notice: `Task source "${input.source}" not yet connected. Proceed with calendar data only.`,
        tasks: [] as any[],
      }),
    }),

    propose_schedule_change: tool({
      description: 'Propose moving, consolidating, or protecting a calendar block. Queues for human approval — never writes directly.',
      inputSchema: z.object({
        event_id: z.string(),
        action: z.enum(['move', 'consolidate', 'protect', 'flag']),
        rationale: z.string(),
        new_time: z.string().optional(),
      }),
      execute: async (input) => {
        try {
          const proposalId = randomUUID()
          db.prepare(`
            INSERT OR REPLACE INTO proposals (proposal_id, event_id, action, rationale, new_time, status, created_at)
            VALUES (?, ?, ?, ?, ?, 'pending', ?)
          `).run(proposalId, input.event_id, input.action, input.rationale, input.new_time ?? null, Date.now())
          return { queued: true, proposal_id: proposalId }
        } catch (err: any) {
          return { error: String(err.message), queued: false }
        }
      },
    }),
  }
}
