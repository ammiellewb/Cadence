import React from 'react'
import { useWeekData } from '../hooks/useWeekData'
import { ThemeDayCard } from '../components/ThemeDayCard'

interface ThematicDaysProps {
  weekKey: string
}

export function ThematicDays({ weekKey }: ThematicDaysProps) {
  const { analysis, loading } = useWeekData(weekKey)

  const hasThemes = analysis && analysis.themes && analysis.themes.length > 0

  return (
    <div style={styles.container}>
      <h2 style={styles.heading}>Thematic Days</h2>
      <p style={styles.subtitle}>
        Days clustered by category based on your calendar patterns.
      </p>

      {loading ? (
        <div style={styles.loading}>Loading…</div>
      ) : hasThemes ? (
        <>
          <div style={styles.grid}>
            {analysis!.themes.map((day) => (
              <ThemeDayCard key={day.dayOfWeek} day={day} />
            ))}
          </div>
          <p style={styles.footnote}>
            Fit scores are based on how consistently each day matches its theme across your calendar history.
          </p>
        </>
      ) : (
        <div style={styles.empty}>
          <div style={styles.emptyIcon}>◈</div>
          <div style={styles.emptyTitle}>Not enough history yet</div>
          <p style={styles.emptyBody}>
            Thematic day recommendations appear after a few weeks of calendar data have been synced and analyzed.
            Keep syncing — patterns will emerge soon.
          </p>
        </div>
      )}
    </div>
  )
}

const styles: Record<string, React.CSSProperties> = {
  container: {
    padding: '32px 36px',
    display: 'flex',
    flexDirection: 'column',
    gap: 24,
    overflowY: 'auto',
    height: '100%'
  },
  heading: {
    fontSize: 22,
    fontWeight: 700,
    color: 'var(--color-text)'
  },
  subtitle: {
    fontSize: 14,
    color: 'var(--color-text-secondary)',
    marginTop: -16
  },
  grid: {
    display: 'flex',
    flexWrap: 'wrap',
    gap: 16
  },
  loading: {
    color: 'var(--color-text-secondary)',
    fontSize: 14
  },
  empty: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    padding: '64px 32px',
    textAlign: 'center',
    border: '1px dashed var(--color-border)',
    borderRadius: 12,
    marginTop: 8
  },
  emptyIcon: {
    fontSize: 40,
    opacity: 0.3
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: 600,
    color: 'var(--color-text)'
  },
  emptyBody: {
    fontSize: 13,
    color: 'var(--color-text-secondary)',
    maxWidth: 400,
    lineHeight: 1.6
  },
  footnote: {
    fontSize: 12,
    color: 'var(--color-text-secondary)',
    fontStyle: 'italic'
  }
}
