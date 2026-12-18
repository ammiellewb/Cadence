import React, { useState, useEffect, useRef } from 'react'
import { getISOWeek, getISOWeekYear } from 'date-fns'
import { useWeekData } from '../hooks/useWeekData'
import { ThemeDayCard } from '../components/ThemeDayCard'
import { TextInput } from '../components/TextInput'
import { getBridge } from '../bridge'

interface ThematicDaysProps {
  weekKey: string
}

const MAX_INTENTIONS = 3

function currentWeekKey(): string {
  const now = new Date()
  return `${getISOWeekYear(now)}-W${String(getISOWeek(now)).padStart(2, '0')}`
}

function weekKeyOrdinal(weekKey: string): number | null {
  const match = /^(\d{4})-W(\d{2})$/.exec(weekKey)
  if (!match) return null
  const year = Number.parseInt(match[1], 10)
  const week = Number.parseInt(match[2], 10)
  if (!Number.isFinite(year) || !Number.isFinite(week)) return null
  return year * 100 + week
}

function isFutureWeek(weekKey: string): boolean {
  const targetOrd = weekKeyOrdinal(weekKey)
  const currentOrd = weekKeyOrdinal(currentWeekKey())
  if (targetOrd === null || currentOrd === null) return false
  return targetOrd > currentOrd
}

export function ThematicDays({ weekKey }: ThematicDaysProps) {
  const isCurrentWeek = weekKey === currentWeekKey()
  const futureWeek = isFutureWeek(weekKey)
  const { analysis, loading, generate, generating, generateError } = useWeekData(weekKey)
  const hasThemes = analysis && analysis.themes && analysis.themes.length > 0

  // Intentions state
  const [saved, setSaved]     = useState<string[]>([])
  const [draft, setDraft]     = useState<string[]>(['', '', ''])
  const [saving, setSaving]   = useState(false)
  const [saveMsg, setSaveMsg] = useState<string | null>(null)
  const saveMsgTimer          = useRef<ReturnType<typeof setTimeout> | null>(null)

  // Load saved intentions whenever weekKey changes
  useEffect(() => {
    getBridge().getIntentions(weekKey).then(result => {
      const loaded = result?.intentions ?? []
      setSaved(loaded)
      // Pad draft to always have 3 slots
      setDraft([
        loaded[0] ?? '',
        loaded[1] ?? '',
        loaded[2] ?? '',
      ])
    })
  }, [weekKey])

  const isDirty = draft.some((v, i) => v.trim() !== (saved[i] ?? ''))

  function updateSlot(i: number, value: string) {
    setDraft(prev => {
      const next = [...prev]
      next[i] = value
      return next
    })
  }

  async function handleSave() {
    if (!isDirty || saving) return
    setSaving(true)
    const filtered = draft.map(s => s.trim()).filter(Boolean)
    const result = await getBridge().saveIntentions(weekKey, filtered)
    setSaving(false)
    if (result.success) {
      setSaved(filtered)
      setSaveMsg('Saved — analysis will update shortly')
    } else {
      setSaveMsg('Save failed')
    }
    if (saveMsgTimer.current) clearTimeout(saveMsgTimer.current)
    saveMsgTimer.current = setTimeout(() => setSaveMsg(null), 4000)
  }

  return (
    <div style={styles.container}>
      <h2 style={styles.heading}>Thematic Days</h2>

      {/* Weekly intentions */}
      <section style={styles.section}>
        <h3 style={styles.sectionTitle}>
          {isCurrentWeek ? "This week's intentions" : "Intentions that week"}
        </h3>

        {isCurrentWeek ? (
          <>
            <p style={styles.intentionsHint}>
              Up to 3 priorities for the week. The same list is set at the end of last week's check-in; edit it in either place. Claude factors these into the day themes and insights.
            </p>
            <div style={styles.intentionsList}>
              {Array.from({ length: MAX_INTENTIONS }, (_, i) => (
                <div key={i} style={styles.intentionRow}>
                  <span style={styles.intentionNum}>{i + 1}</span>
                  <TextInput
                    style={styles.intentionInput}
                    type="text"
                    placeholder={i === 0 ? 'e.g. Protect 2h deep work each morning' : 'Add a priority…'}
                    value={draft[i]}
                    onChange={e => updateSlot(i, e.target.value)}
                    onKeyDown={e => { if (e.key === 'Enter') handleSave() }}
                    maxLength={120}
                  />
                </div>
              ))}
            </div>
            <div style={styles.intentionsFooter}>
              <button
                style={{
                  ...styles.saveBtn,
                  ...(isDirty && !saving ? styles.saveBtnActive : styles.saveBtnDisabled)
                }}
                onClick={handleSave}
                disabled={!isDirty || saving}
              >
                {saving ? 'Saving…' : 'Save'}
              </button>
              {saveMsg && <span style={styles.saveMsg}>{saveMsg}</span>}
            </div>
          </>
        ) : saved.length > 0 ? (
          <ol style={styles.intentionsReadOnly}>
            {saved.map((s, i) => (
              <li key={i} style={styles.intentionReadOnlyItem}>{s}</li>
            ))}
          </ol>
        ) : (
          <p style={styles.intentionsHint}>No intentions were set for this week.</p>
        )}
      </section>

      {/* Thematic day cards */}
      <section style={styles.section}>
        <h3 style={styles.sectionTitle}>Day themes</h3>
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
              Fit scores reflect how consistently each day matches its theme across your history.
            </p>
          </>
        ) : (
          <div style={styles.empty}>
            <div style={styles.emptyIcon}>◈</div>
            <div style={styles.emptyTitle}>
              {futureWeek ? 'Thematic days are disabled for future weeks' : 'Not enough history yet'}
            </div>
            <p style={styles.emptyBody}>
              {futureWeek
                ? 'Thematic day recommendations are generated only for past and current weeks.'
                : 'Day themes are written automatically for the current week only. For any other week, generate them here.'}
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
    gap: 36,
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
    gap: 12
  },
  sectionTitle: {
    fontSize: 13,
    fontWeight: 600,
    color: 'var(--color-text-secondary)',
    textTransform: 'uppercase',
    letterSpacing: '0.7px'
  },
  intentionsHint: {
    fontSize: 12,
    color: 'var(--color-text-secondary)',
    marginTop: -4
  },
  intentionsList: {
    display: 'flex',
    flexDirection: 'column',
    gap: 8
  },
  intentionRow: {
    display: 'flex',
    alignItems: 'center',
    gap: 10
  },
  intentionNum: {
    fontSize: 12,
    color: 'var(--color-text-secondary)',
    width: 14,
    flexShrink: 0,
    textAlign: 'right' as const
  },
  intentionInput: {
    flex: 1,
    fontSize: 12
  },
  intentionsReadOnly: {
    margin: 0,
    paddingLeft: 20,
    display: 'flex',
    flexDirection: 'column' as const,
    gap: 6
  },
  intentionReadOnlyItem: {
    fontSize: 13,
    color: 'var(--color-text-secondary)',
    lineHeight: 1.5
  },
  intentionsFooter: {
    display: 'flex',
    alignItems: 'center',
    gap: 12,
    marginTop: 2
  },
  saveBtn: {
    padding: '6px 16px',
    borderRadius: 6,
    fontSize: 12,
    fontWeight: 600,
    cursor: 'pointer',
    transition: 'background 0.15s, opacity 0.15s'
  },
  saveBtnActive: {
    background: 'var(--color-accent)',
    color: '#fff',
    border: '1px solid var(--color-accent)'
  },
  saveBtnDisabled: {
    background: 'transparent',
    color: 'var(--color-text-secondary)',
    border: '1px solid var(--color-border)',
    cursor: 'default',
    opacity: 0.5
  },
  saveMsg: {
    fontSize: 12,
    color: 'var(--color-text-secondary)'
  },
  subtitle: {
    fontSize: 13,
    color: 'var(--color-text-secondary)',
    marginTop: -4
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
    padding: '48px 32px',
    textAlign: 'center',
    border: '1px dashed var(--color-border)',
    borderRadius: 12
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
