import React from 'react'
import { format, parseISO } from 'date-fns'
import { WeekPlanProposal } from '../types'

const ACTION_LABEL: Record<WeekPlanProposal['action'], string> = {
  move: 'Move',
  consolidate: 'Consolidate',
  protect: 'Protect',
  flag: 'Flag',
}

const ACTION_COLOR: Record<WeekPlanProposal['action'], string> = {
  move: '#4A90D9',
  consolidate: '#7B68EE',
  protect: '#52C41A',
  flag: '#FA8C16',
}

function formatSuggestedTime(value: string): string {
  const parsed = parseISO(value)
  if (Number.isNaN(parsed.getTime())) return value
  return format(parsed, 'EEE, MMM d, h:mm a')
}

export function ProposalCard({ proposal }: { proposal: WeekPlanProposal }) {
  const color = ACTION_COLOR[proposal.action]
  return (
    <div style={styles.card}>
      <div style={styles.header}>
        <span style={{ ...styles.badge, color, borderColor: color + '55', background: color + '1A' }}>
          {ACTION_LABEL[proposal.action]}
        </span>
        
      </div>

      <p style={styles.rationale}>{proposal.rationale}</p>
      {proposal.new_time && <p style={styles.meta}>Suggested time: {formatSuggestedTime(proposal.new_time)}</p>}
    </div>
  )
}

const styles: Record<string, React.CSSProperties> = {
  card: {
    border: '1px solid var(--color-border)',
    borderRadius: 6,
    background: 'var(--color-surface)',
    padding: '12px 14px',
    display: 'flex',
    flexDirection: 'column',
    gap: 8
  },
  header: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8
  },
  badge: {
    border: '1px solid',
    borderRadius: 999,
    padding: '2px 7px',
    fontSize: 11,
    textTransform: 'uppercase',
    letterSpacing: '0.5px'
  },
  rationale: {
    fontSize: 13,
    color: 'var(--color-text)',
    lineHeight: 1.4
  },
  meta: {
    fontSize: 12,
    color: 'var(--color-text-secondary)'
  }
}
