import React, { useState, useEffect, useMemo } from 'react'
import { getISOWeek, getISOWeekYear } from 'date-fns'
import { useWeekData } from '../hooks/useWeekData'
import { InsightCard, WeeklyBreakdown } from '../types'
import { getBridge } from '../bridge'
import { TrendChart } from '../components/TrendChart'

interface InsightsProps {
  weekKey: string
}

// ─── Range filter ─────────────────────────────────────────────────────────────

const RANGE_OPTIONS = [
  { label: '4W',  weeks: 4,    useAll: false },
  { label: '8W',  weeks: 8,    useAll: false },
  { label: '3M',  weeks: 13,   useAll: false },
  { label: '4M',  weeks: 17,   useAll: false },
  { label: '6M',  weeks: 26,   useAll: false },
  { label: 'All', weeks: 104,  useAll: false },
  { label: '5Y', weeks: null, useAll: true  },
] as const

type RangeLabel = typeof RANGE_OPTIONS[number]['label']

const RANGE_STORAGE_KEY = 'cadence:trend-range'

function loadSavedRange(): RangeLabel {
  try {
    const v = localStorage.getItem(RANGE_STORAGE_KEY)
    if (v && RANGE_OPTIONS.some(r => r.label === v)) return v as RangeLabel
  } catch {}
  return 'All'
}

function saveRange(label: RangeLabel) {
  try { localStorage.setItem(RANGE_STORAGE_KEY, label) } catch {}
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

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

function weekKeyOrdinal(weekKey: string): number | null {
  const match = /^(\d{4})-W(\d{2})$/.exec(weekKey)
  if (!match) return null
  const year = Number.parseInt(match[1], 10)
  const week = Number.parseInt(match[2], 10)
  if (!Number.isFinite(year) || !Number.isFinite(week)) return null
  return year * 100 + week
}

function currentWeekKey(): string {
  const now = new Date()
  return `${getISOWeekYear(now)}-W${String(getISOWeek(now)).padStart(2, '0')}`
}

function isFutureWeek(weekKey: string): boolean {
  const targetOrd  = weekKeyOrdinal(weekKey)
  const currentOrd = weekKeyOrdinal(currentWeekKey())
  if (targetOrd === null || currentOrd === null) return false
  return targetOrd > currentOrd
}

// ─── Sub-components ───────────────────────────────────────────────────────────

function InsightCardItem({ card }: Readonly<{ card: InsightCard }>) {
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

// ─── Main view ────────────────────────────────────────────────────────────────

export function Insights({ weekKey }: Readonly<InsightsProps>) {
  const { analysis, loading, generate, generating, generateError } = useWeekData(weekKey)
  const futureWeek = isFutureWeek(weekKey)

  const [breakdowns, setBreakdowns]       = useState<WeeklyBreakdown[]>([])
  const [selectedRange, setSelectedRange] = useState<RangeLabel>(loadSavedRange)
  const insights = analysis?.insights ?? []

  // Fetch all historical breakdowns (up to 10 years)
  // Computation is fast — just SQL aggregation
  useEffect(() => {
    getBridge().getAllHistoricalBreakdowns().then(setBreakdowns)
  }, [])

  function handleRangeChange(label: RangeLabel) {
    setSelectedRange(label)
    saveRange(label)
  }

  function handleRangeButtonClick(
    e: React.MouseEvent<HTMLButtonElement>,
    label: RangeLabel
  ) {
    handleRangeChange(label)

    // Ensure no previously focused range button keeps a native focus ring.
    const active = document.activeElement
    if (active instanceof HTMLElement) active.blur()
    e.currentTarget.blur()
  }

  const filteredBreakdowns = useMemo(() => {
    const range = RANGE_OPTIONS.find(r => r.label === selectedRange)
    if (!range || range.useAll) return breakdowns  // "5Y" — show all available
    if (!range.weeks) return breakdowns            // safety fallback
    return breakdowns.slice(-range.weeks)
  }, [breakdowns, selectedRange])

  const hasInsights = insights.length > 0
  let insightsBody: React.ReactNode
  if (loading) {
    insightsBody = <div style={styles.loading}>Loading…</div>
  } else if (hasInsights) {
    insightsBody = (
      <div style={styles.list}>
        {insights.map(card => (
          <InsightCardItem key={card.title} card={card} />
        ))}
      </div>
    )
  } else {
    insightsBody = (
      <div style={styles.empty}>
        <div style={styles.emptyIcon}>◎</div>
        <div style={styles.emptyTitle}>
          {futureWeek ? 'Insights are disabled for future weeks' : 'No insights for this week'}
        </div>
        <p style={styles.emptyBody}>
          {futureWeek
            ? 'Insights are generated only for past and current weeks.'
            : 'Insights are written automatically for the current week only. For any other week, generate them here; each week costs about two Claude Opus calls.'}
        </p>
        {!futureWeek && (
          <>
            <button
              style={{ padding: '7px 16px', borderRadius: 6, fontSize: 12, fontWeight: 600, background: 'var(--color-accent)', color: '#fff', opacity: generating ? 0.6 : 1 }}
              onClick={generate}
              disabled={generating}
            >
              {generating ? 'Generating…' : 'Generate for this week'}
            </button>
            {generateError && <p style={styles.emptyBody}>{generateError}</p>}
          </>
        )}
      </div>
    )
  }

  return (
    <div style={styles.container}>
      <h2 style={styles.heading}>Insights</h2>

      {/* Historical trend chart */}
      <section style={styles.section}>
        <div style={styles.chartHeader}>
          <h3 style={styles.sectionTitle}>Category trend</h3>
          <div style={styles.rangeFilters}>
            {RANGE_OPTIONS.map(r => {
              const isSelected = selectedRange === r.label
              return (
                <button
                  type="button"
                  key={r.label}
                  style={{
                    ...styles.rangeBtn,
                    border: isSelected
                      ? '1px solid var(--color-text-secondary)'
                      : '1px solid var(--color-border)',
                    background: isSelected ? 'var(--color-surface)' : 'transparent',
                    color: isSelected ? 'var(--color-text)' : 'var(--color-text-secondary)'
                  }}
                  aria-pressed={isSelected}
                  onClick={e => handleRangeButtonClick(e, r.label)}
                >
                  {r.label}
                </button>
              )
            })}
          </div>
        </div>
        <TrendChart breakdowns={filteredBreakdowns} />
      </section>

      {/* Per-week AI cards */}
      <section style={styles.section}>
        <h3 style={styles.sectionTitle}>Analysis for {weekKey}</h3>

        {insightsBody}
      </section>
    </div>
  )
}

// ─── Styles ───────────────────────────────────────────────────────────────────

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
  section: {
    display: 'flex',
    flexDirection: 'column',
    gap: 14
  },
  chartHeader: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12
  },
  sectionTitle: {
    fontSize: 13,
    fontWeight: 600,
    color: 'var(--color-text-secondary)',
    textTransform: 'uppercase' as const,
    letterSpacing: '0.7px'
  },
  rangeFilters: {
    display: 'flex',
    gap: 4
  },
  rangeBtn: {
    padding: '3px 9px',
    borderRadius: 5,
    appearance: 'none',
    WebkitAppearance: 'none',
    fontSize: 11,
    fontWeight: 500,
    fontFamily: 'inherit',
    background: 'transparent',
    color: 'var(--color-text-secondary)',
    border: '1px solid var(--color-border)',
    cursor: 'pointer',
    transition: 'background 0.12s, color 0.12s, border-color 0.12s',
    outline: 'none',
    boxShadow: 'none'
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
    flexWrap: 'wrap' as const
  },
  typeIcon: {
    fontSize: 16,
    flexShrink: 0
  },
  typeBadge: {
    fontSize: 10,
    fontWeight: 600,
    textTransform: 'uppercase' as const,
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
