import React, { useEffect, useMemo, useState } from 'react'
import { addWeeks, getISOWeek, getISOWeekYear, startOfISOWeek } from 'date-fns'
import { useWeekData } from '../hooks/useWeekData'
import { BreakdownBar } from '../components/BreakdownBar'
import { ContextStrip } from '../components/ContextStrip'

interface WeeklyViewProps {
  weekKey: string
}

function weekKeyToDate(weekKey: string): Date {
  const match = weekKey.match(/^(\d{4})-W(\d{2})$/)
  if (!match) return new Date()
  const year = parseInt(match[1], 10)
  const week = parseInt(match[2], 10)
  const jan4 = new Date(year, 0, 4)
  const startOfWeek1 = startOfISOWeek(jan4)
  return addWeeks(startOfWeek1, week - 1)
}

function getDaysOfWeek(weekKey: string): Date[] {
  const monday = startOfISOWeek(weekKeyToDate(weekKey))
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(monday)
    d.setDate(monday.getDate() + i)
    return d
  })
}

function weekKeyOrdinal(weekKey: string): number | null {
  const match = /^(\d{4})-W(\d{2})$/.exec(weekKey)
  if (!match) return null
  const year = Number.parseInt(match[1], 10)
  const week = Number.parseInt(match[2], 10)
  if (!Number.isFinite(year) || !Number.isFinite(week)) return null
  return year * 100 + week
}

function isFutureWeek(weekKey: string): boolean {
  const now = new Date()
  const current = `${getISOWeekYear(now)}-W${String(getISOWeek(now)).padStart(2, '0')}`
  const targetOrd = weekKeyOrdinal(weekKey)
  const currentOrd = weekKeyOrdinal(current)
  if (targetOrd === null || currentOrd === null) return false
  return targetOrd > currentOrd
}

// All-day events are hidden by default; the choice is remembered per machine.
const SHOW_ALL_DAY_KEY = 'cadence.showAllDay'

function loadShowAllDay(): boolean {
  try { return localStorage.getItem(SHOW_ALL_DAY_KEY) === '1' } catch { return false }
}

export function WeeklyView({ weekKey }: WeeklyViewProps) {
  const { events, loading } = useWeekData(weekKey)
  const [showSwitchTip, setShowSwitchTip] = useState(false)
  const [showAllDay, setShowAllDay] = useState<boolean>(loadShowAllDay)
  const futureWeek = isFutureWeek(weekKey)

  useEffect(() => {
    try { localStorage.setItem(SHOW_ALL_DAY_KEY, showAllDay ? '1' : '0') } catch { /* ignore */ }
  }, [showAllDay])

  const allDayCount = events.filter(e => e.isAllDay).length

  // Share of time per category, straight from the events: this is arithmetic
  // and must not wait on the AI analysis. Same rule as the main process uses:
  // timed events that start and end on the same day.
  const breakdown = useMemo(() => {
    const minutes: Record<string, number> = {}
    let total = 0
    for (const e of events) {
      if (e.isAllDay || e.durationMinutes >= 1440 || e.start.toDateString() !== e.end.toDateString()) continue
      const cat = e.category ?? 'Other'
      minutes[cat] = (minutes[cat] ?? 0) + e.durationMinutes
      total += e.durationMinutes
    }
    if (total === 0) return null
    const out: Record<string, number> = {}
    for (const [cat, m] of Object.entries(minutes)) out[cat] = Math.round((m / total) * 1000) / 10
    return out
  }, [events])

  const days = getDaysOfWeek(weekKey)

  return (
    <div style={styles.container}>
      <h2 style={styles.heading}>Weekly Breakdown</h2>
      
      {loading ? (
        <div style={styles.loading}>Loading…</div>
      ) : (
        <>
          {/* Category breakdown bar */}
          <section style={styles.section}>
            <h3 style={styles.sectionTitle}>Time by Category</h3>
            {breakdown && !futureWeek ? (
              <BreakdownBar breakdown={breakdown} />
            ) : (
              <div style={styles.noData}>
                {futureWeek
                  ? 'Category breakdown is disabled for future weeks. Analysis will start when this week starts.'
                  : 'No timed events this week.'}
              </div>
            )}
          </section>

          {/* Context strips */}
          <section style={styles.section}>
            <div style={styles.sectionTitleRow}>
              <h3 style={styles.sectionTitle}>
                Daily Timeline
                <span style={styles.sectionHint}>&nbsp;·&nbsp;midnight – midnight</span>
              </h3>
              <div style={styles.controls}>
                <label style={styles.toggle} title="Show all-day and multi-day events as a band above each day">
                  <input
                    type="checkbox"
                    checked={showAllDay}
                    onChange={e => setShowAllDay(e.target.checked)}
                    style={styles.toggleBox}
                  />
                  All-day events{allDayCount > 0 ? ` (${allDayCount})` : ''}
                </label>
                <span
                  style={styles.switchLabel}
                  onMouseEnter={() => setShowSwitchTip(true)}
                  onMouseLeave={() => setShowSwitchTip(false)}
                >
                  ↕
                </span>
                {showSwitchTip && (
                  <div style={styles.switchTooltip}>
                    Context switches: consecutive events<br />
                    in different categories with &lt;30 min gap
                  </div>
                )}
              </div>
            </div>

            <div style={styles.strips}>
              {days.map(day => (
                <ContextStrip
                  key={day.toISOString()}
                  date={day}
                  events={events}
                  includeAllDay={showAllDay}
                />
              ))}
            </div>
          </section>

          {/* Event count summary */}
          {events.length > 0 && (
            <div style={styles.summary}>
              {events.filter(e => !e.isAllDay).length} timed events this week
              &nbsp;·&nbsp;
              {Math.round(events.filter(e => !e.isAllDay).reduce((s, e) => s + e.durationMinutes, 0) / 60 * 10) / 10}h total
              {showAllDay && allDayCount > 0 && <>&nbsp;·&nbsp;{allDayCount} all-day</>}
            </div>
          )}
        </>
      )}
    </div>
  )
}

const styles: Record<string, React.CSSProperties> = {
  container: {
    padding: '32px 36px',
    display: 'flex',
    flexDirection: 'column',
    gap: 32,
    overflowY: 'auto',
    height: '100%'
  },
  heading: {
    fontSize: 22,
    fontWeight: 700,
    color: 'var(--color-text)'
  },
  section: {
    display: 'flex',
    flexDirection: 'column',
    gap: 14
  },
  sectionTitle: {
    fontSize: 13,
    fontWeight: 600,
    color: 'var(--color-text-secondary)',
    textTransform: 'uppercase',
    letterSpacing: '0.7px'
  },
  sectionHint: {
    fontWeight: 400,
    textTransform: 'none',
    letterSpacing: 0,
    fontSize: 12
  },
  sectionTitleRow: {
    display: 'flex',
    alignItems: 'baseline',
    justifyContent: 'space-between'
  },
  controls: {
    position: 'relative',
    display: 'flex',
    alignItems: 'center',
    gap: 14
  },
  toggle: {
    display: 'flex',
    alignItems: 'center',
    gap: 6,
    fontSize: 11,
    color: 'var(--color-text-secondary)',
    cursor: 'pointer',
    userSelect: 'none'
  },
  toggleBox: {
    accentColor: 'var(--color-accent)',
    margin: 0,
    cursor: 'pointer'
  },
  switchLabel: {
    fontSize: 11,
    color: 'var(--color-text-secondary)',
    cursor: 'default',
    flexShrink: 0,
    userSelect: 'none'
  },
  switchTooltip: {
    position: 'absolute',
    right: 0,
    bottom: '100%',
    marginBottom: 6,
    background: '#1e1e1e',
    border: '1px solid var(--color-border)',
    borderRadius: 6,
    padding: '6px 10px',
    fontSize: 11,
    color: 'var(--color-text-secondary)',
    whiteSpace: 'nowrap',
    zIndex: 100,
    pointerEvents: 'none',
    lineHeight: 1.5
  },
  strips: {
    display: 'flex',
    flexDirection: 'column',
    gap: 4
  },
  loading: {
    color: 'var(--color-text-secondary)',
    fontSize: 14
  },
  noData: {
    color: 'var(--color-text-secondary)',
    fontSize: 13,
    fontStyle: 'italic'
  },
  summary: {
    fontSize: 12,
    color: 'var(--color-text-secondary)'
  }
}
