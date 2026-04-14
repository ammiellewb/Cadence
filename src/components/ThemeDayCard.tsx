import React from 'react'
import { ThematicDay } from '../types'

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

interface ThemeDayCardProps {
  day: ThematicDay
}

export function ThemeDayCard({ day }: ThemeDayCardProps) {
  const score = Math.round(day.fitScore)
  const circumference = 2 * Math.PI * 18 // r=18
  const dashOffset = circumference * (1 - score / 100)

  const scoreColor = score >= 75 ? '#52C41A'
    : score >= 50 ? '#FA8C16'
    : '#ff4d4f'

  return (
    <div style={styles.card}>
      {/* Day name */}
      <div style={styles.dayName}>{DAY_NAMES[day.dayOfWeek] ?? `Day ${day.dayOfWeek}`}</div>

      {/* Theme label */}
      <div style={styles.theme}>{day.theme}</div>

      {/* Fit score circle */}
      <div style={styles.scoreContainer}>
        <svg width={48} height={48} style={{ transform: 'rotate(-90deg)' }}>
          <circle
            cx={24} cy={24} r={18}
            fill="none"
            stroke="var(--color-border)"
            strokeWidth={4}
          />
          <circle
            cx={24} cy={24} r={18}
            fill="none"
            stroke={scoreColor}
            strokeWidth={4}
            strokeDasharray={circumference}
            strokeDashoffset={dashOffset}
            strokeLinecap="round"
            style={{ transition: 'stroke-dashoffset 0.5s ease' }}
          />
        </svg>
        <div style={{ ...styles.scoreLabel, color: scoreColor }}>
          {score}
        </div>
      </div>

      <div style={styles.scoreCaption}>fit score</div>

      {/* High switching badge */}
      {day.highSwitching && (
        <div style={styles.switchBadge}>
          ↕ High switching
        </div>
      )}
    </div>
  )
}

const styles: Record<string, React.CSSProperties> = {
  card: {
    background: 'var(--color-surface)',
    border: '1px solid var(--color-border)',
    borderRadius: 10,
    padding: '20px 16px',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    gap: 8,
    minWidth: 140,
    transition: 'border-color 0.15s'
  },
  dayName: {
    fontSize: 11,
    color: 'var(--color-text-secondary)',
    textTransform: 'uppercase',
    letterSpacing: '0.8px',
    fontWeight: 600
  },
  theme: {
    fontSize: 15,
    fontWeight: 700,
    color: 'var(--color-text)',
    textAlign: 'center'
  },
  scoreContainer: {
    position: 'relative',
    width: 48,
    height: 48,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center'
  },
  scoreLabel: {
    position: 'absolute',
    fontSize: 13,
    fontWeight: 700,
    fontVariantNumeric: 'tabular-nums'
  },
  scoreCaption: {
    fontSize: 10,
    color: 'var(--color-text-secondary)',
    textTransform: 'uppercase',
    letterSpacing: '0.5px'
  },
  switchBadge: {
    marginTop: 4,
    padding: '3px 8px',
    background: 'rgba(255, 77, 79, 0.15)',
    border: '1px solid rgba(255, 77, 79, 0.4)',
    borderRadius: 12,
    fontSize: 11,
    color: '#ff4d4f',
    fontWeight: 500
  }
}
