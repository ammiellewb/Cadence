import React from 'react'
import { CalEvent } from '../types'

const CATEGORY_COLORS: Record<string, string> = {
  Work:     '#4A90D9',
  Research: '#7B68EE',
  Personal: '#52C41A',
  Classes:  '#FA8C16',
  Social:   '#F759AB',
  Admin:    '#69C0FF',
  Health:   '#73D13D',
  Other:    '#8C8C8C'
}

function getCategoryColor(category?: string): string {
  return CATEGORY_COLORS[category ?? 'Other'] ?? '#8C8C8C'
}

interface ContextStripProps {
  date: Date
  events: CalEvent[]
}

export function ContextStrip({ date, events }: ContextStripProps) {
  const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
  const dayName = DAY_NAMES[date.getDay()]
  const dayNum = date.getDate()

  // Working hours: 8am to 8pm = 720 minutes total
  const DAY_START_HOUR = 8
  const DAY_END_HOUR = 20
  const TOTAL_MINUTES = (DAY_END_HOUR - DAY_START_HOUR) * 60

  // Filter events for this date, sorted by start time
  const dayEvents = events
    .filter(e => {
      const d = e.start
      return (
        d.getFullYear() === date.getFullYear() &&
        d.getMonth() === date.getMonth() &&
        d.getDate() === date.getDate()
      )
    })
    .sort((a, b) => a.start.getTime() - b.start.getTime())

  // Detect context switches: consecutive events with different categories < 30 min gap
  const switchIndices = new Set<number>()
  for (let i = 0; i < dayEvents.length - 1; i++) {
    const curr = dayEvents[i]
    const next = dayEvents[i + 1]
    const gapMinutes = (next.start.getTime() - curr.end.getTime()) / 60000
    const differentCategory = (curr.category ?? 'Other') !== (next.category ?? 'Other')
    if (differentCategory && gapMinutes < 30) {
      switchIndices.add(i)
    }
  }

  // Convert event time to percentage of visible day
  function toPercent(date: Date): number {
    const hours = date.getHours() + date.getMinutes() / 60
    const clampedHours = Math.max(DAY_START_HOUR, Math.min(DAY_END_HOUR, hours))
    return ((clampedHours - DAY_START_HOUR) / (DAY_END_HOUR - DAY_START_HOUR)) * 100
  }

  return (
    <div style={styles.row}>
      {/* Day label */}
      <div style={styles.dayLabel}>
        <span style={styles.dayName}>{dayName}</span>
        <span style={styles.dayNum}>{dayNum}</span>
      </div>

      {/* Timeline */}
      <div style={styles.timeline}>
        {/* Hour ticks */}
        {[8, 10, 12, 14, 16, 18, 20].map(hour => {
          const pct = ((hour - DAY_START_HOUR) / (DAY_END_HOUR - DAY_START_HOUR)) * 100
          return (
            <div
              key={hour}
              style={{ ...styles.tick, left: `${pct}%` }}
            />
          )
        })}

        {/* Event blocks */}
        {dayEvents.map((event, i) => {
          const startPct = toPercent(event.start)
          const endPct = toPercent(event.end)
          const widthPct = Math.max(endPct - startPct, 0.5) // minimum 0.5% width

          return (
            <div
              key={event.id}
              style={{
                ...styles.eventBlock,
                left: `${startPct}%`,
                width: `${widthPct}%`,
                background: getCategoryColor(event.category)
              }}
              title={`${event.title}\n${event.category ?? 'Uncategorized'}\n${event.durationMinutes}min`}
            >
              {/* Switch indicator */}
              {switchIndices.has(i) && (
                <div style={styles.switchIndicator} title="Context switch" />
              )}
            </div>
          )
        })}
      </div>

      {/* Event count */}
      <div style={styles.count}>
        {dayEvents.length > 0 ? (
          <>
            <span style={styles.countNum}>{dayEvents.length}</span>
            {switchIndices.size > 0 && (
              <span style={styles.switchCount} title={`${switchIndices.size} context switch(es)`}>
                {switchIndices.size}↕
              </span>
            )}
          </>
        ) : (
          <span style={styles.noEvents}>–</span>
        )}
      </div>
    </div>
  )
}

const styles: Record<string, React.CSSProperties> = {
  row: {
    display: 'flex',
    alignItems: 'center',
    gap: 12,
    padding: '6px 0'
  },
  dayLabel: {
    width: 40,
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    flexShrink: 0
  },
  dayName: {
    fontSize: 10,
    color: 'var(--color-text-secondary)',
    textTransform: 'uppercase',
    letterSpacing: '0.5px'
  },
  dayNum: {
    fontSize: 16,
    fontWeight: 600,
    color: 'var(--color-text)'
  },
  timeline: {
    flex: 1,
    height: 28,
    background: 'var(--color-border)',
    borderRadius: 4,
    position: 'relative',
    overflow: 'hidden'
  },
  tick: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    width: 1,
    background: 'rgba(255,255,255,0.06)',
    pointerEvents: 'none'
  },
  eventBlock: {
    position: 'absolute',
    top: 3,
    height: 22,
    borderRadius: 3,
    minWidth: 3,
    cursor: 'default',
    transition: 'opacity 0.15s'
  },
  switchIndicator: {
    position: 'absolute',
    right: -4,
    top: '50%',
    transform: 'translateY(-50%)',
    width: 8,
    height: 8,
    borderRadius: '50%',
    background: '#fff',
    border: '2px solid #ff4d4f',
    zIndex: 2
  },
  count: {
    width: 40,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 4,
    fontSize: 11,
    flexShrink: 0
  },
  countNum: {
    color: 'var(--color-text-secondary)'
  },
  switchCount: {
    color: '#ff4d4f',
    fontSize: 10
  },
  noEvents: {
    color: 'var(--color-border)'
  }
}
