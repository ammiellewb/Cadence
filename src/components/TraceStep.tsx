import React from 'react'
import { TraceStep as TraceStepType } from '../types'

function statusColor(status: TraceStepType['status']): string {
  if (status === 'error') return '#ff4d4f'
  if (status === 'running') return '#faad14'
  return '#52c41a'
}

function statusGlyph(status: TraceStepType['status']): string {
  if (status === 'error') return '✕'
  if (status === 'running') return '•'
  return '✓'
}

export function TraceStep({ step }: { step: TraceStepType }) {
  const color = statusColor(step.status)

  return (
    <div style={styles.row}>
      <span style={{ ...styles.dot, color }}>{statusGlyph(step.status)}</span>
      <div style={styles.content}>
        <div style={styles.head}>
          <span style={styles.stepNum}>Step {step.stepNumber}</span>
          {step.toolName && <span style={styles.tool}>{step.toolName}</span>}
        </div>
        <div style={styles.summary}>{step.summary}</div>
      </div>
    </div>
  )
}

const styles: Record<string, React.CSSProperties> = {
  row: {
    display: 'flex',
    gap: 10,
    padding: '9px 10px',
    border: '1px solid var(--color-border)',
    borderRadius: 6,
    background: 'var(--color-surface)'
  },
  dot: {
    width: 16,
    textAlign: 'center',
    fontSize: 12,
    lineHeight: '18px',
    flexShrink: 0
  },
  content: {
    minWidth: 0,
    display: 'flex',
    flexDirection: 'column',
    gap: 3
  },
  head: {
    display: 'flex',
    gap: 8,
    alignItems: 'center'
  },
  stepNum: {
    fontSize: 11,
    color: 'var(--color-text-secondary)',
    textTransform: 'uppercase',
    letterSpacing: '0.5px'
  },
  tool: {
    fontSize: 11,
    color: 'var(--color-accent)'
  },
  summary: {
    fontSize: 13,
    color: 'var(--color-text)'
  }
}
