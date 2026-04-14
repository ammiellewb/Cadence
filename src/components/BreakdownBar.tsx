import React from 'react'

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

function getCategoryColor(category: string): string {
  return CATEGORY_COLORS[category] ?? '#8C8C8C'
}

interface BreakdownBarProps {
  breakdown: Record<string, number>  // category -> percentage
}

export function BreakdownBar({ breakdown }: BreakdownBarProps) {
  const entries = Object.entries(breakdown).sort((a, b) => b[1] - a[1])

  if (entries.length === 0) {
    return (
      <div style={styles.empty}>No category data for this week.</div>
    )
  }

  return (
    <div style={styles.container}>
      {/* Stacked bar */}
      <div style={styles.bar}>
        {entries.map(([category, pct]) => (
          <div
            key={category}
            style={{
              width: `${pct}%`,
              background: getCategoryColor(category),
              height: '100%',
              transition: 'width 0.4s ease',
              position: 'relative'
            }}
            title={`${category}: ${pct.toFixed(1)}%`}
          />
        ))}
      </div>

      {/* Legend */}
      <div style={styles.legend}>
        {entries.map(([category, pct]) => (
          <div key={category} style={styles.legendItem}>
            <span
              style={{
                ...styles.legendDot,
                background: getCategoryColor(category)
              }}
            />
            <span style={styles.legendLabel}>{category}</span>
            <span style={styles.legendPct}>{pct.toFixed(1)}%</span>
          </div>
        ))}
      </div>
    </div>
  )
}

const styles: Record<string, React.CSSProperties> = {
  container: {
    display: 'flex',
    flexDirection: 'column',
    gap: 12
  },
  bar: {
    display: 'flex',
    height: 24,
    borderRadius: 6,
    overflow: 'hidden',
    background: 'var(--color-border)'
  },
  legend: {
    display: 'flex',
    flexWrap: 'wrap',
    gap: '6px 16px'
  },
  legendItem: {
    display: 'flex',
    alignItems: 'center',
    gap: 6,
    fontSize: 12
  },
  legendDot: {
    width: 10,
    height: 10,
    borderRadius: '50%',
    flexShrink: 0
  },
  legendLabel: {
    color: 'var(--color-text-secondary)'
  },
  legendPct: {
    color: 'var(--color-text)',
    fontVariantNumeric: 'tabular-nums'
  },
  empty: {
    color: 'var(--color-text-secondary)',
    fontSize: 13,
    fontStyle: 'italic'
  }
}
