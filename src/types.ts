export interface CalEvent {
  id: string
  title: string
  calendarName: string
  calendarColor: string
  start: Date
  end: Date
  durationMinutes: number
  isAllDay: boolean
  category?: string
  source: 'eventkit' | 'ics'
}

export interface WeeklyBreakdown {
  weekKey: string
  breakdown: Record<string, number>  // category -> percentage
}

export interface ThematicDay {
  dayOfWeek: number  // 0=Sun..6=Sat
  theme: string
  fitScore: number   // 0-100
  highSwitching: boolean
}

export interface InsightCard {
  title: string
  body: string
  type: 'pattern' | 'recommendation' | 'flag'
}

export interface WeeklyAnalysis {
  weekKey: string
  breakdown: Record<string, number>
  themes: ThematicDay[]
  insights: InsightCard[]
  generatedAt: number
}

export interface WeeklyIntentions {
  weekKey: string
  intentions: string[]   // max 3, non-empty strings only
  updatedAt: number
}

export type SyncStatus =
  | { status: 'idle' }
  | { status: 'syncing'; source: string }
  | { status: 'done'; eventsImported: number; totalEvents?: number; aiError?: string }
  | { status: 'error'; message: string }

export interface TraceStep {
  type: 'tool_call' | 'tool_result' | 'text'
  toolName?: string
  summary: string
  status: 'running' | 'done' | 'error'
  timestamp: number
  stepNumber: number
}

export interface WeekPlanProposal {
  event_id: string
  action: 'move' | 'consolidate' | 'protect' | 'flag'
  rationale: string
  new_time?: string
}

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

// ─── Terms, habits and the weekly check-in ───────────────────────────────────

export type TermKind = 'coop' | 'school' | 'exchange' | 'break'

// A stretch of life with its own routine (a co-op, a school term, an exchange).
// Habit targets and comparisons are scoped to a term rather than to a year.
export interface Term {
  id: number
  name: string
  kind: TermKind
  startDate: string  // YYYY-MM-DD, inclusive
  endDate: string    // YYYY-MM-DD, inclusive
}

export interface Habit {
  id: number
  name: string
  // Matched against event titles as whole words; a leading '=' means the title
  // must equal the keyword exactly (e.g. '=run').
  keywords: string[]
  minMinutes: number                    // a day counts once it has this much
  direction: 'at_least' | 'at_most'
  unit: 'days' | 'hours'
  target: number                        // per week, default for every term
  termTargets: Record<number, number>   // termId -> per-week target override
}

export interface HabitSlot {
  dayOfWeek: number  // 0 = Monday .. 6 = Sunday
  hour: number
  count: number
}

export interface HabitTermStats {
  termName: string
  weeks: number        // completed weeks counted
  avgPerWeek: number   // in the habit's unit
  weeksMet: number
}

export interface HabitWeek {
  habit: Habit
  target: number
  dayMinutes: number[]        // Mon..Sun, minutes already done
  plannedMinutes: number[]    // Mon..Sun, minutes still ahead (current/future weeks)
  value: number               // days or hours done, in the habit's unit
  met: boolean
  thisTerm: HabitTermStats | null
  lastSameKind: HabitTermStats | null
  usualSlots: HabitSlot[]
}

export interface WeeklyCheckin {
  weekKey: string
  term: Term | null
  termWeek: number | null     // 1-based week number inside the term
  termWeeks: number | null
  habits: HabitWeek[]
  notes: Record<number, string>   // habitId -> what helped / got in the way
  reflection: string
  intentions: string[]            // for this week, set at the previous check-in
  nextWeekKey: string
  nextIntentions: string[]
}
