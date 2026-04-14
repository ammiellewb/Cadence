import React from 'react'
import { CalEvent } from '../types'
import { useCategories } from '../CategoriesContext'

interface ContextStripProps {
  date: Date
  events: CalEvent[]
}

function isTimedTimelineEvent(event: CalEvent): boolean {
  if (event.isAllDay) return false
  if (event.durationMinutes >= 1440) return false

  const sameDay =
    event.start.getFullYear() === event.end.getFullYear() &&
    event.start.getMonth() === event.end.getMonth() &&
    event.start.getDate() === event.end.getDate()

  return sameDay
}

interface LanedEvent {
  event: CalEvent
  lane: number
  originalIndex: number  // index in sorted dayEvents, for switch detection
}

// Greedy lane assignment: each event goes into the first lane whose last
// event has already ended. Back-to-back events (end == start) don't collide.
function assignLanes(events: CalEvent[]): { lanes: LanedEvent[]; numLanes: number } {
  const laneEnds: number[] = []  // ms end time of the last event in each lane
  const lanes: LanedEvent[] = []

  for (let i = 0; i < events.length; i++) {
    const event = events[i]
    const startMs = event.start.getTime()

    let lane = laneEnds.findIndex(endMs => endMs <= startMs)
    if (lane === -1) {
      lane = laneEnds.length
      laneEnds.push(event.end.getTime())
    } else {
      laneEnds[lane] = event.end.getTime()
    }

    lanes.push({ event, lane, originalIndex: i })
  }

  return { lanes, numLanes: laneEnds.length }
}

export function ContextStrip({ date, events }: Readonly<ContextStripProps>) {
  const { getColor } = useCategories()
  const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
  const dayName = DAY_NAMES[date.getDay()]
  const dayNum = date.getDate()

  const DAY_START_HOUR = 0
  const DAY_END_HOUR = 24

  const INNER_TOP    = 3   // px from top of bar to inner area
  const INNER_HEIGHT = 32  // px of inner area (bar is 36px total)
  const LANE_GAP     = 1   // px gap between lanes

  const dayEvents = events
    .filter(e => {
      if (!isTimedTimelineEvent(e)) return false
      const d = e.start
      return (
        d.getFullYear() === date.getFullYear() &&
        d.getMonth()    === date.getMonth() &&
        d.getDate()     === date.getDate()
      )
    })
    .sort((a, b) => a.start.getTime() - b.start.getTime())

  // Detect context switches on sequential (non-overlapping or near-adjacent) events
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

  const { lanes: lanedEvents, numLanes } = assignLanes(dayEvents)

  // Per-lane height, accounting for 1px gaps between lanes
  const totalGap  = Math.max(0, numLanes - 1) * LANE_GAP
  const laneHeight = (INNER_HEIGHT - totalGap) / numLanes

  function toPercent(d: Date): number {
    const hours = d.getHours() + d.getMinutes() / 60
    const clamped = Math.max(DAY_START_HOUR, Math.min(DAY_END_HOUR, hours))
    return ((clamped - DAY_START_HOUR) / (DAY_END_HOUR - DAY_START_HOUR)) * 100
  }

  return (
    <div style={styles.row}>
      {/* Day label */}
      <div style={styles.dayLabel}>
        <span style={styles.dayName}>{dayName}</span>
        <span style={styles.dayNum}>{dayNum}</span>
      </div>

      {/* Timeline — fixed height always */}
      <div style={styles.timeline}>
        {/* Hour ticks every 4 hours */}
        {[0, 4, 8, 12, 16, 20].map(hour => {
          const pct = ((hour - DAY_START_HOUR) / (DAY_END_HOUR - DAY_START_HOUR)) * 100
          return <div key={hour} style={{ ...styles.tick, left: `${pct}%` }} />
        })}

        {/* Event blocks — proportionally sliced by lane */}
        {lanedEvents.map(({ event, lane, originalIndex }) => {
          const startPct  = toPercent(event.start)
          const endPct    = toPercent(event.end)
          const widthPct  = Math.max(endPct - startPct, 0.5)
          const topPx     = INNER_TOP + lane * (laneHeight + LANE_GAP)

          return (
            <div
              key={event.id}
              style={{
                position: 'absolute',
                left:     `${startPct}%`,
                width:    `${widthPct}%`,
                top:      topPx,
                height:   laneHeight,
                background:   getColor(event.category),
                borderRadius: laneHeight >= 8 ? 3 : 1,
                minWidth:     3,
                cursor:       'default',
                transition:   'opacity 0.15s'
              }}
              title={`${event.title}\n${event.category ?? 'Uncategorized'}\n${event.durationMinutes}min${numLanes > 1 ? `\n(lane ${lane + 1} of ${numLanes})` : ''}`}
            >
              {/* Context switch dot — only when event is tall enough to show it */}
              {switchIndices.has(originalIndex) && laneHeight >= 8 && (
                <div style={styles.switchIndicator} />
              )}
            </div>
          )
        })}
      </div>

      {/* Event count + switch count */}
      <div style={styles.count}>
        {dayEvents.length > 0 ? (
          <>
            <span style={styles.countNum}>{dayEvents.length}</span>
            {switchIndices.size > 0 && (
              <span style={styles.switchCount}>{switchIndices.size}↕</span>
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
    height: 36,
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
