import React, { useMemo, useState } from 'react'
import { useAgentStream } from '../hooks/useAgentStream'
import { ProposalCard } from '../components/ProposalCard'
import { TextInput } from '../components/TextInput'
import { TraceStep as TraceStepType } from '../types'

interface AgentTraceProps {
  weekKey: string
}

function stepTitle(stepNumber: number): string {
  if (stepNumber === 0) return 'Constraints'
  if (stepNumber === 1) return 'Tasks'
  if (stepNumber === 2) return 'Energy'
  if (stepNumber === 99) return 'Write'
  if (stepNumber >= 10) return `Draft ${stepNumber - 9}`
  return `Step ${stepNumber}`
}

function statusColor(status: TraceStepType['status']): string {
  if (status === 'error') return '#ff4d4f'
  if (status === 'running') return '#faad14'
  return '#52c41a'
}

export function AgentTrace({ weekKey }: AgentTraceProps) {
  const {
    steps,
    status,
    summary,
    error,
    proposals,
    draftRound,
    trigger,
    resume,
  } = useAgentStream(weekKey)

  const [reason, setReason] = useState('')

  const proposalCount = useMemo(
    () => proposals.length,
    [proposals]
  )

  const flowSteps = useMemo(() => {
    const groups = new Map<number, TraceStepType[]>()
    for (const step of steps) {
      const existing = groups.get(step.stepNumber) ?? []
      existing.push(step)
      groups.set(step.stepNumber, existing)
    }

    return Array.from(groups.entries())
      .sort(([a], [b]) => a - b)
      .map(([stepNumber, items]) => ({
        stepNumber,
        title: stepTitle(stepNumber),
        items,
        status: items.some(item => item.status === 'error')
          ? 'error'
          : items.some(item => item.status === 'running')
            ? 'running'
            : 'done' as TraceStepType['status'],
      }))
  }, [steps])

  const statusText = (() => {
    switch (status) {
      case 'running': return 'Running'
      case 'interrupted': return `Awaiting review (${proposalCount} proposal${proposalCount === 1 ? '' : 's'})`
      case 'done': return 'Complete'
      case 'error': return 'Error'
      default: return 'Idle'
    }
  })()

  return (
    <div style={styles.container}>
      <h2 style={styles.heading}>Week Planner</h2>

      <section style={styles.section}>
        <div style={styles.toolbar}>
          <button
            style={{ ...styles.btn, ...styles.btnPrimary }}
            onClick={trigger}
            disabled={status === 'running'}
          >
            {status === 'running' ? 'Planning…' : 'Run Planner'}
          </button>
          <span style={styles.statusText}>{statusText}</span>
          {draftRound > 0 && <span style={styles.roundText}>Draft round {draftRound}</span>}
        </div>

        {summary && <p style={styles.summary}>{summary}</p>}
        {error && <p style={styles.error}>{error}</p>}
      </section>

      {status === 'interrupted' && (
        <section style={styles.section}>
          <h3 style={styles.sectionTitle}>Plan Review</h3>
          <div style={styles.decisionRow}>
            <TextInput
              style={styles.reasonInput}
              type="text"
              placeholder="Optional feedback when requesting a redraft"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              maxLength={180}
            />
            <button
              style={{ ...styles.btn, ...styles.btnPrimary }}
              onClick={() => resume('approved')}
            >
              Approve plan
            </button>
            <button
              style={{ ...styles.btn, ...styles.btnWarn }}
              onClick={() => resume('rejected', reason.trim() || undefined)}
            >
              Reject plan
            </button>
          </div>
        </section>
      )}

      <section style={styles.section}>
        <h3 style={styles.sectionTitle}>Proposals</h3>
        {proposals.length === 0 ? (
          <p style={styles.empty}>No proposals yet.</p>
        ) : (
          <div style={styles.stack}>
            {proposals.map((proposal) => (
              <ProposalCard
                key={`${proposal.action}-${proposal.event_id}-${proposal.new_time ?? ''}`}
                proposal={proposal}
              />
            ))}
          </div>
        )}
      </section>

      <section style={styles.section}>
        <h3 style={styles.sectionTitle}>Trace</h3>
        {steps.length === 0 ? (
          <p style={styles.empty}>No trace yet. Run planner to begin.</p>
        ) : (
          <div style={styles.flowScroller}>
            <div style={styles.flow}>
              {flowSteps.map((group, idx) => {
                const color = statusColor(group.status)
                return (
                  <React.Fragment key={group.stepNumber}>
                    <div style={styles.flowNode}>
                      <div style={styles.flowNodeHeader}>
                        <span style={{ ...styles.flowDot, background: color }} />
                        <div style={styles.flowTitleBlock}>
                          <span style={styles.flowKicker}>Step {group.stepNumber}</span>
                          <span style={styles.flowTitle}>{group.title}</span>
                        </div>
                      </div>
                      <div style={styles.flowItems}>
                        {group.items.map((step, itemIdx) => (
                          <div
                            key={`${step.timestamp}-${step.stepNumber}-${itemIdx}`}
                            style={styles.flowItem}
                          >
                            {step.toolName && <span style={styles.flowTool}>{step.toolName}</span>}
                            <span style={styles.flowSummary}>{step.summary}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                    {idx < flowSteps.length - 1 && (
                      <div style={styles.connector} aria-hidden="true">
                        <span style={styles.connectorLine} />
                        <span style={styles.connectorArrow}>›</span>
                      </div>
                    )}
                  </React.Fragment>
                )
              })}
            </div>
          </div>
        )}
      </section>
    </div>
  )
}

const styles: Record<string, React.CSSProperties> = {
  container: {
    padding: '32px 36px',
    display: 'flex',
    flexDirection: 'column',
    gap: 22,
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
    gap: 10
  },
  sectionTitle: {
    fontSize: 13,
    fontWeight: 600,
    color: 'var(--color-text-secondary)',
    textTransform: 'uppercase',
    letterSpacing: '0.7px'
  },
  toolbar: {
    display: 'flex',
    gap: 8,
    alignItems: 'center',
    flexWrap: 'wrap'
  },
  btn: {
    border: '1px solid var(--color-border)',
    borderRadius: 6,
    padding: '6px 10px',
    fontSize: 12,
    color: 'var(--color-text)',
    background: 'var(--color-surface)'
  },
  btnPrimary: {
    borderColor: 'var(--color-accent)',
    color: 'var(--color-accent)'
  },
  btnWarn: {
    color: '#ff7875',
    borderColor: '#ff7875'
  },
  statusText: {
    fontSize: 12,
    color: 'var(--color-text-secondary)'
  },
  roundText: {
    fontSize: 12,
    color: 'var(--color-accent)'
  },
  summary: {
    fontSize: 13,
    color: 'var(--color-text)'
  },
  error: {
    fontSize: 13,
    color: '#ff7875'
  },
  decisionRow: {
    display: 'flex',
    gap: 8,
    alignItems: 'center',
    flexWrap: 'wrap'
  },
  reasonInput: {
    minWidth: 300,
    flex: 1
  },
  stack: {
    display: 'flex',
    flexDirection: 'column',
    gap: 8
  },
  flowScroller: {
    overflowX: 'auto',
    paddingBottom: 8
  },
  flow: {
    display: 'flex',
    alignItems: 'stretch',
    gap: 0,
    minWidth: 'max-content'
  },
  flowNode: {
    width: 220,
    minHeight: 128,
    border: '1px solid var(--color-border)',
    borderRadius: 6,
    background: 'var(--color-surface)',
    padding: '11px 12px',
    display: 'flex',
    flexDirection: 'column',
    gap: 10
  },
  flowNodeHeader: {
    display: 'flex',
    alignItems: 'center',
    gap: 8
  },
  flowDot: {
    width: 9,
    height: 9,
    borderRadius: '50%',
    flexShrink: 0
  },
  flowTitleBlock: {
    minWidth: 0,
    display: 'flex',
    flexDirection: 'column',
    gap: 1
  },
  flowKicker: {
    fontSize: 10,
    color: 'var(--color-text-secondary)',
    textTransform: 'uppercase',
    letterSpacing: '0.5px'
  },
  flowTitle: {
    fontSize: 13,
    fontWeight: 600,
    color: 'var(--color-text)',
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis'
  },
  flowItems: {
    display: 'flex',
    flexDirection: 'column',
    gap: 7
  },
  flowItem: {
    display: 'flex',
    flexDirection: 'column',
    gap: 2,
    minWidth: 0
  },
  flowTool: {
    fontSize: 10,
    color: 'var(--color-accent)',
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis'
  },
  flowSummary: {
    fontSize: 12,
    lineHeight: 1.4,
    color: 'var(--color-text-secondary)',
    overflowWrap: 'break-word'
  },
  connector: {
    width: 40,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    color: 'var(--color-text-secondary)',
    flexShrink: 0
  },
  connectorLine: {
    height: 1,
    width: 22,
    background: 'var(--color-border)'
  },
  connectorArrow: {
    fontSize: 20,
    lineHeight: 1,
    marginLeft: -1
  },
  empty: {
    fontSize: 13,
    color: 'var(--color-text-secondary)',
    fontStyle: 'italic'
  }
}
