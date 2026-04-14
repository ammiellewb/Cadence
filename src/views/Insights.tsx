import React from 'react'
import { useWeekData } from '../hooks/useWeekData'
import { InsightCard } from '../types'

interface InsightsProps {
  weekKey: string
}

const TYPE_CONFIG = {
  pattern: {
    icon: '◎',
    color: '#4A90D9',
    label: 'Pattern'
  },
  recommendation: {
    icon: '◈',
    color: '#52C41A',
    label: 'Recommendation'
  },
  flag: {
    icon: '⚑',
    color: '#FA8C16',
    label: 'Flag'
  }
}

function InsightCardItem({ card }: { card: InsightCard }) {
  const config = TYPE_CONFIG[card.type] ?? TYPE_CONFIG.pattern

  return (
    <div style={styles.card}>
      <div style={styles.cardHeader}>
        <span style={{ ...styles.typeIcon, color: config.color }}>
          {config.icon}
        </span>
        <span style={{ ...styles.typeBadge, color: config.color, borderColor: config.color + '44', background: config.color + '15' }}>
          {config.label}
        </span>
        <span style={styles.cardTitle}>{card.title}</span>
      </div>
      <p style={styles.cardBody}>{card.body}</p>
    </div>
  )
}

export function Insights({ weekKey }: InsightsProps) {
  const { analysis, loading } = useWeekData(weekKey)

  const hasInsights = analysis && analysis.insights && analysis.insights.length > 0

  return (
    <div style={styles.container}>
      <h2 style={styles.heading}>Insights</h2>
      <p style={styles.subtitle}>AI-generated patterns, flags, and recommendations for your schedule.</p>

      {loading ? (
        <div style={styles.loading}>Loading…</div>
      ) : hasInsights ? (
        <div style={styles.list}>
          {analysis!.insights.map((card, i) => (
            <InsightCardItem key={i} card={card} />
          ))}
        </div>
      ) : (
        <div style={styles.empty}>
          <div style={styles.emptyIcon}>◎</div>
          <div style={styles.emptyTitle}>No insights yet</div>
          <p style={styles.emptyBody}>
            Insights are generated after your calendar events are synced and categorized.
            Make sure your Anthropic API key is configured and trigger a sync.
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
  list: {
    display: 'flex',
    flexDirection: 'column',
    gap: 12
  },
  card: {
    background: 'var(--color-surface)',
    border: '1px solid var(--color-border)',
    borderRadius: 10,
    padding: '16px 20px',
    display: 'flex',
    flexDirection: 'column',
    gap: 10
  },
  cardHeader: {
    display: 'flex',
    alignItems: 'center',
    gap: 10,
    flexWrap: 'wrap'
  },
  typeIcon: {
    fontSize: 16,
    flexShrink: 0
  },
  typeBadge: {
    fontSize: 10,
    fontWeight: 600,
    textTransform: 'uppercase',
    letterSpacing: '0.6px',
    padding: '2px 7px',
    borderRadius: 10,
    border: '1px solid',
    flexShrink: 0
  },
  cardTitle: {
    fontSize: 15,
    fontWeight: 600,
    color: 'var(--color-text)'
  },
  cardBody: {
    fontSize: 13,
    color: 'var(--color-text-secondary)',
    lineHeight: 1.65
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
  }
}
