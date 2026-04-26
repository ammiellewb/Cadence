import Database from 'better-sqlite3'
import type { TraceStep } from '../../../src/types'
import { WeekPlanState, EnergyProfile } from '../state'

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const DEEP_WORK_CATEGORIES = new Set(['Work', 'Research'])

export function createEnergyNode(db: Database.Database, onStep: (s: TraceStep) => void) {
  return function energyNode(
    _state: typeof WeekPlanState.State,
  ): Partial<typeof WeekPlanState.State> {
    const eightWeeksAgo = Date.now() - 8 * 7 * 24 * 60 * 60 * 1000

    // Per-DOW deep work minutes and context switches over the past 8 weeks
    const deepWorkRows = db.prepare(`
      SELECT
        CAST(strftime('%w', start_ts / 1000, 'unixepoch', 'localtime') AS INTEGER) as dow,
        SUM(duration_minutes) as total_minutes,
        COUNT(DISTINCT week_key) as week_count
      FROM events
      WHERE start_ts >= ?
        AND is_all_day = 0
        AND duration_minutes < 1440
        AND category IN ('Work', 'Research')
        AND week_key IS NOT NULL
      GROUP BY dow
    `).all(eightWeeksAgo) as { dow: number; total_minutes: number; week_count: number }[]

    const switchRows = db.prepare(`
      SELECT
        CAST(strftime('%w', start_ts / 1000, 'unixepoch', 'localtime') AS INTEGER) as dow,
        COUNT(*) as event_count
      FROM events
      WHERE start_ts >= ?
        AND is_all_day = 0
        AND week_key IS NOT NULL
      GROUP BY dow, week_key
    `).all(eightWeeksAgo) as { dow: number; event_count: number }[]

    // Build per-DOW average deep work minutes
    const deepByDow = new Map<number, { totalMins: number; weekCount: number }>()
    for (const r of deepWorkRows) {
      deepByDow.set(r.dow, { totalMins: r.total_minutes, weekCount: r.week_count || 1 })
    }

    // Compute context switches per day (approximate: events/day spread)
    const switchByDow = new Map<number, number[]>()
    for (const r of switchRows) {
      if (!switchByDow.has(r.dow)) switchByDow.set(r.dow, [])
      switchByDow.get(r.dow)!.push(r.event_count)
    }

    // Score each weekday (Mon–Fri)
    const weekdays = [1, 2, 3, 4, 5]
    const dayScores = weekdays.map(dow => {
      const dw = deepByDow.get(dow)
      const avgDeepWork = dw ? dw.totalMins / dw.weekCount : 0
      const sw = switchByDow.get(dow)
      const avgEvents = sw && sw.length > 0 ? sw.reduce((a, b) => a + b, 0) / sw.length : 0
      return { dow, name: DAY_NAMES[dow], avgDeepWork, avgEvents }
    })

    const sorted = [...dayScores].sort((a, b) => b.avgDeepWork - a.avgDeepWork)
    const topHalf = sorted.slice(0, Math.ceil(sorted.length / 2))
    const bottomHalf = sorted.slice(Math.ceil(sorted.length / 2))

    const totalAvgDeepWork = dayScores.reduce((s, d) => s + d.avgDeepWork, 0) / (dayScores.length || 1)
    const totalAvgEvents  = dayScores.reduce((s, d) => s + d.avgEvents, 0) / (dayScores.length || 1)

    const energyProfile: EnergyProfile = {
      highFocusDays: topHalf.map(d => d.name),
      lowFocusDays: bottomHalf.map(d => d.name),
      avgDeepWorkMinutesPerDay: Math.round(totalAvgDeepWork),
      avgContextSwitchesPerDay: Math.round(totalAvgEvents),
    }

    const step: TraceStep = {
      type: 'text',
      summary: `Energy profile: high focus on ${energyProfile.highFocusDays.join(', ')} · avg ${energyProfile.avgDeepWorkMinutesPerDay}min deep work/day`,
      status: 'done',
      timestamp: Date.now(),
      stepNumber: 2,
    }
    onStep(step)

    return { energyProfile, traceSteps: [step] }
  }
}
