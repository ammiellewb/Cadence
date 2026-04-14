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
  | { status: 'done'; eventsImported: number }
  | { status: 'error'; message: string }
