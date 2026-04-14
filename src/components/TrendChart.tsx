import React, { useMemo } from 'react'
import { startOfISOWeek, addWeeks, format } from 'date-fns'
import { WeeklyBreakdown } from '../types'
import { useCategories } from '../CategoriesContext'

const PAD = { top: 16, right: 16, bottom: 36, left: 40 }
const VW  = 600   // SVG viewBox width (scales with container)
const VH  = 200   // SVG viewBox height

function weekKeyToDate(weekKey: string): Date {
  const match = weekKey.match(/^(\d{4})-W(\d{2})$/)
  if (!match) return new Date()
  const year = parseInt(match[1], 10)
  const week = parseInt(match[2], 10)
  const jan4 = new Date(year, 0, 4)
  return addWeeks(startOfISOWeek(jan4), week - 1)
}

interface TrendChartProps {
  breakdowns: WeeklyBreakdown[]  // chronological order
}

export function TrendChart({ breakdowns }: TrendChartProps) {
  const { getColor } = useCategories()

  if (breakdowns.length < 2) {
    return (
      <div style={{ color: 'var(--color-text-secondary)', fontSize: 13, fontStyle: 'italic' }}>
        Need at least 2 weeks of analyzed data to show a trend.
      </div>
    )
  }

  const chartW = VW - PAD.left - PAD.right
  const chartH = VH - PAD.top  - PAD.bottom
  const n      = breakdowns.length

  function xOf(i: number): number {
    return PAD.left + (i / (n - 1)) * chartW
  }

  function yOf(pct: number): number {
    return PAD.top + (1 - Math.min(pct, 100) / 100) * chartH
  }

  // Collect all categories present in any week, sorted by total presence desc
  const categories = useMemo(() => {
    const seen = new Set<string>()
    for (const { breakdown } of breakdowns) {
      for (const cat of Object.keys(breakdown)) {
        seen.add(cat)
      }
    }
    return [...seen].sort((a, b) => {
      const sumA = breakdowns.reduce((s, wb) => s + (wb.breakdown[a] ?? 0), 0)
      const sumB = breakdowns.reduce((s, wb) => s + (wb.breakdown[b] ?? 0), 0)
      return sumB - sumA
    })
  }, [breakdowns])

  // Show at most ~8 x-axis labels to avoid crowding
  const labelStep = Math.max(1, Math.ceil(n / 8))
  const yTicks    = [0, 25, 50, 75, 100]

  return (
    <div>
      <svg
        viewBox={`0 0 ${VW} ${VH}`}
        style={{ width: '100%', height: 'auto', display: 'block' }}
        aria-label="Category time trend"
      >
        {/* Y grid lines + labels */}
        {yTicks.map(tick => {
          const y = yOf(tick)
          return (
            <g key={tick}>
              <line
                x1={PAD.left} y1={y}
                x2={VW - PAD.right} y2={y}
                stroke="rgba(255,255,255,0.06)"
                strokeWidth={1}
              />
              <text
                x={PAD.left - 6} y={y + 4}
                textAnchor="end"
                fontSize={9}
                fill="var(--color-text-secondary)"
              >
                {tick}%
              </text>
            </g>
          )
        })}

        {/* X axis labels */}
        {breakdowns.map((wb, i) => {
          if (i % labelStep !== 0 && i !== n - 1) return null
          return (
            <text
              key={wb.weekKey}
              x={xOf(i)}
              y={VH - PAD.bottom + 14}
              textAnchor="middle"
              fontSize={9}
              fill="var(--color-text-secondary)"
            >
              {format(weekKeyToDate(wb.weekKey), 'MMM d')}
            </text>
          )
        })}

        {/* Lines + dots per category */}
        {categories.map(cat => {
          const color  = getColor(cat)
          const points = breakdowns
            .map((wb, i) => `${xOf(i)},${yOf(wb.breakdown[cat] ?? 0)}`)
            .join(' ')

          return (
            <g key={cat}>
              <polyline
                points={points}
                fill="none"
                stroke={color}
                strokeWidth={1.5}
                strokeLinejoin="round"
                strokeLinecap="round"
                opacity={0.8}
              />
              {breakdowns.map((wb, i) => {
                const pct = wb.breakdown[cat]
                if (!pct) return null
                return (
                  <circle
                    key={i}
                    cx={xOf(i)} cy={yOf(pct)}
                    r={2.5}
                    fill={color}
                  >
                    <title>{`${wb.weekKey} · ${cat}: ${pct.toFixed(1)}%`}</title>
                  </circle>
                )
              })}
            </g>
          )
        })}
      </svg>

      {/* Legend */}
      <div style={styles.legend}>
        {categories.map(cat => (
          <div key={cat} style={styles.legendItem}>
            <div style={{ ...styles.legendSwatch, background: getColor(cat) }} />
            <span style={styles.legendLabel}>{cat}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

const styles: Record<string, React.CSSProperties> = {
  legend: {
    display: 'flex',
    flexWrap: 'wrap',
    gap: '6px 18px',
    marginTop: 10,
    paddingLeft: `${(PAD.left / VW) * 100}%`
  },
  legendItem: {
    display: 'flex',
    alignItems: 'center',
    gap: 6
  },
  legendSwatch: {
    width: 20,
    height: 2,
    borderRadius: 1,
    flexShrink: 0
  },
  legendLabel: {
    fontSize: 11,
    color: 'var(--color-text-secondary)'
  }
}
