import React, { useCallback, useEffect, useRef, useState } from 'react'
import { endOfISOWeek, format, startOfISOWeek } from 'date-fns'
import { getBridge } from '../bridge'
import { TextInput } from '../components/TextInput'
import { currentWeekKey, weekKeyToDate } from '../weekKeys'
import type { HabitSlot, HabitTermStats, HabitWeek, WeeklyCheckin } from '../types'

// The weekly check-in: what the calendar says happened for each habit this
// week, set against the term it belongs to, plus a line on why and the
// intentions for next week. Daily ticking stays on paper; this is the weekly read.

interface CheckInProps {
  weekKey: string
  onOpenSettings: () => void
}

const DAYS = ['M', 'T', 'W', 'T', 'F', 'S', 'S']
const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const MAX_INTENTIONS = 3

const GOOD = '#52c41a'
const WARN = '#fa8c16'

function formatMinutes(m: number): string {
  if (m < 60) return `${m}m`
  const h = Math.floor(m / 60), rest = m % 60
  return rest === 0 ? `${h}h` : `${h}h${String(rest).padStart(2, '0')}`
}

function formatSlot(slot: HabitSlot): string {
  const h = slot.hour % 12 === 0 ? 12 : slot.hour % 12
  return `${DAY_NAMES[slot.dayOfWeek]} ${h}${slot.hour < 12 ? 'am' : 'pm'}`
}

function HabitCard({ row, weekState, note, onNote }: Readonly<{
  row: HabitWeek
  weekState: 'past' | 'current' | 'future'
  note: string
  onNote: (v: string) => void
}>) {
  const { habit } = row
  const limit = habit.direction === 'at_most'
  const floor = Math.max(1, habit.minMinutes)
  const plannedDays = row.plannedMinutes.filter(m => m > 0).length

  // A limit is "fine so far" until it is broken; a goal is open until the week ends.
  let status: { text: string; color: string }
  if (limit) status = row.met ? { text: 'Within limit', color: GOOD } : { text: 'Over limit', color: WARN }
  else if (row.met) status = { text: 'Target met', color: GOOD }
  else if (weekState === 'past') status = { text: 'Target missed', color: WARN }
  else status = { text: 'In progress', color: 'var(--color-text-secondary)' }

  const stat = (label: string, s: HabitTermStats | null) => s && (
    <span style={styles.stat}>
      <span style={styles.statLabel}>{label}</span>
      {s.avgPerWeek} {habit.unit}/week · {limit ? 'within limit' : 'target met'} {s.weeksMet} of {s.weeks} weeks
    </span>
  )

  return (
    <div style={styles.card}>
      <div style={styles.cardHead}>
        <span style={styles.habitName}>{habit.name}</span>
        <span style={styles.value}>
          {row.value} <span style={styles.valueUnit}>{limit ? 'of at most' : 'of'} {row.target} {habit.unit}</span>
        </span>
        <span style={{ ...styles.status, color: status.color, borderColor: status.color }}>{status.text}</span>
      </div>

      <div style={styles.days}>
        {DAYS.map((d, i) => {
          const done = row.dayMinutes[i], planned = row.plannedMinutes[i]
          const counts = habit.unit === 'hours' ? done > 0 : done >= floor
          return (
            <div
              key={i}
              style={{
                ...styles.day,
                ...(counts ? { background: limit ? WARN : 'var(--color-accent)', borderColor: 'transparent', color: '#fff' } : {}),
                ...(!counts && planned > 0 ? styles.dayPlanned : {}),
              }}
              title={`${DAY_NAMES[i]}: ${done > 0 ? formatMinutes(done) + ' done' : 'nothing done'}${planned > 0 ? `, ${formatMinutes(planned)} planned` : ''}`}
            >
              <span style={styles.dayLetter}>{d}</span>
              <span style={styles.dayValue}>
                {done > 0 ? formatMinutes(done) : planned > 0 ? formatMinutes(planned) : '·'}
              </span>
            </div>
          )
        })}
      </div>

      <div style={styles.stats}>
        {weekState !== 'past' && plannedDays > 0 && (
          <span style={styles.stat}><span style={styles.statLabel}>Still planned</span>{plannedDays} day{plannedDays === 1 ? '' : 's'} (outlined above)</span>
        )}
        {stat('This term so far', row.thisTerm)}
        {stat(`Last time (${row.lastSameKind?.termName ?? ''})`, row.lastSameKind)}
        {!limit && row.usualSlots.length > 0 && (
          <span style={styles.stat}>
            <span style={styles.statLabel}>Usually happens</span>
            {row.usualSlots.map(formatSlot).join(', ')}
          </span>
        )}
      </div>

      <TextInput
        style={styles.noteInput}
        placeholder={row.met ? 'What made it work?' : 'What got in the way?'}
        value={note}
        maxLength={500}
        onChange={e => onNote(e.target.value)}
      />
    </div>
  )
}

export function CheckIn({ weekKey, onOpenSettings }: Readonly<CheckInProps>) {
  const [data, setData] = useState<WeeklyCheckin | null>(null)
  const [loading, setLoading] = useState(true)
  const [notes, setNotes] = useState<Record<number, string>>({})
  const [reflection, setReflection] = useState('')
  const [intentions, setIntentions] = useState<string[]>(['', '', ''])
  const [dirty, setDirty] = useState(false)
  const [saveMsg, setSaveMsg] = useState<string | null>(null)
  const requested = useRef(weekKey)

  const load = useCallback(() => {
    requested.current = weekKey
    setLoading(true)
    getBridge().getCheckin(weekKey).then(result => {
      if (requested.current !== weekKey) return  // a newer week was requested meanwhile
      setData(result)
      setNotes(result?.notes ?? {})
      setReflection(result?.reflection ?? '')
      const next = result?.nextIntentions ?? []
      setIntentions(Array.from({ length: MAX_INTENTIONS }, (_, i) => next[i] ?? ''))
      setDirty(false)
      setLoading(false)
    })
  }, [weekKey])

  useEffect(load, [load])

  // Blocks change underneath us when the calendar syncs.
  useEffect(() => {
    const off = getBridge().onSyncStatus((s: { status?: string }) => {
      if (s?.status === 'done' && !dirty) load()
    })
    return () => { if (typeof off === 'function') off() }
  }, [load, dirty])

  async function save() {
    if (!data) return
    const r = await getBridge().saveCheckin(weekKey, notes, reflection, data.nextWeekKey, intentions)
    setSaveMsg(r.success ? 'Saved' : (r.error ?? 'Save failed'))
    if (r.success) setDirty(false)
    setTimeout(() => setSaveMsg(null), 3000)
  }

  const monday = startOfISOWeek(weekKeyToDate(weekKey))
  const thisWeek = currentWeekKey()
  const weekState: 'past' | 'current' | 'future' = weekKey === thisWeek ? 'current' : weekKey < thisWeek ? 'past' : 'future'
  const nextMonday = data ? startOfISOWeek(weekKeyToDate(data.nextWeekKey)) : null

  return (
    <div style={styles.container}>
      <div style={styles.header}>
        <h2 style={styles.heading}>Weekly Check-in</h2>
        <span style={styles.subtitle}>
          {format(monday, 'MMM d')} – {format(endOfISOWeek(monday), 'MMM d, yyyy')}
          {data?.term
            ? ` · ${data.term.name}, week ${data.termWeek ?? '–'} of ${data.termWeeks ?? '–'}`
            : ' · not inside a term'}
        </span>
      </div>

      {loading && !data && <div style={styles.muted}>Loading…</div>}

      {data && data.habits.length === 0 && (
        <div style={styles.emptyBox}>
          <div style={styles.emptyTitle}>No habits to check in on yet</div>
          <div style={styles.muted}>Add a habit with the calendar titles you already use, and a term to measure it within.</div>
          <button style={{ ...styles.btn, ...styles.btnPrimary }} onClick={onOpenSettings}>Open Settings</button>
        </div>
      )}

      {data && data.habits.length > 0 && (
        <>
          {!data.term && (
            <div style={styles.muted}>
              This week is not inside any term, so there is nothing to compare it with.{' '}
              <button style={styles.link} onClick={onOpenSettings}>Add a term in Settings</button>
            </div>
          )}

          <section style={styles.section}>
            <h3 style={styles.sectionTitle}>{weekState === 'past' ? 'Intentions that week' : "This week's intentions"}</h3>
            {data.intentions.length > 0 ? (
              <ol style={styles.intentionList}>
                {data.intentions.map((text, i) => <li key={i}>{text}</li>)}
              </ol>
            ) : (
              <p style={styles.muted}>None set yet. Add them on Thematic Days, or at the bottom of the previous week's check-in.</p>
            )}
          </section>

          <div style={styles.cards}>
            {data.habits.map(row => (
              <HabitCard
                key={row.habit.id}
                row={row}
                weekState={weekState}
                note={notes[row.habit.id] ?? ''}
                onNote={v => { setNotes(prev => ({ ...prev, [row.habit.id]: v })); setDirty(true) }}
              />
            ))}
          </div>

          <section style={styles.section}>
            <h3 style={styles.sectionTitle}>The week in a line or two</h3>
            <textarea
              style={styles.textarea}
              placeholder="What would you tell yourself about this week?"
              value={reflection}
              maxLength={2000}
              onChange={e => { setReflection(e.target.value); setDirty(true) }}
            />
          </section>

          <section style={styles.section}>
            <h3 style={styles.sectionTitle}>
              Intentions for next week{nextMonday ? ` (from ${format(nextMonday, 'MMM d')})` : ''}
            </h3>
            <p style={styles.muted}>Up to three. They head that week's check-in; you can also edit them on Thematic Days once the week starts.</p>
            {intentions.map((value, i) => (
              <div key={i} style={styles.intentionRow}>
                <span style={styles.intentionNum}>{i + 1}</span>
                <TextInput
                  style={{ flex: 1 }}
                  value={value}
                  maxLength={120}
                  placeholder={i === 0 ? 'e.g. Leetcode before dinner on work days' : 'Add an intention…'}
                  onChange={e => {
                    setIntentions(prev => prev.map((p, j) => (j === i ? e.target.value : p)))
                    setDirty(true)
                  }}
                />
              </div>
            ))}
          </section>

          <div style={styles.footer}>
            <button
              style={{ ...styles.btn, ...(dirty ? styles.btnPrimary : styles.btnDisabled) }}
              onClick={save}
              disabled={!dirty}
            >
              Save check-in
            </button>
            {saveMsg && <span style={styles.muted}>{saveMsg}</span>}
            <span style={{ flex: 1 }} />
            <span style={styles.footnote}>Blocks that start before 4am count for the day before. Only finished blocks count as done.</span>
          </div>
        </>
      )}
    </div>
  )
}

const styles: Record<string, React.CSSProperties> = {
  container: { padding: '32px 36px', display: 'flex', flexDirection: 'column', gap: 24, overflowY: 'auto', height: '100%' },
  header: { display: 'flex', flexDirection: 'column', gap: 6 },
  heading: { fontSize: 22, fontWeight: 700, color: 'var(--color-text)' },
  subtitle: { fontSize: 13, color: 'var(--color-text-secondary)' },
  muted: { fontSize: 12, color: 'var(--color-text-secondary)', lineHeight: 1.6 },
  cards: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(360px, 1fr))', gap: 16, maxWidth: 1100 },
  card: {
    display: 'flex', flexDirection: 'column', gap: 14, padding: 18, minWidth: 0,
    background: 'var(--color-surface)', border: '1px solid var(--color-border)', borderRadius: 12,
  },
  cardHead: { display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap' },
  habitName: { fontSize: 15, fontWeight: 600, color: 'var(--color-text)' },
  value: { fontSize: 15, fontWeight: 700, color: 'var(--color-text)', fontVariantNumeric: 'tabular-nums' },
  valueUnit: { fontSize: 12, fontWeight: 400, color: 'var(--color-text-secondary)' },
  status: { marginLeft: 'auto', fontSize: 11, padding: '2px 8px', borderRadius: 10, border: '1px solid', whiteSpace: 'nowrap' },
  days: { display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 6 },
  day: {
    display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 3, padding: '7px 0',
    borderRadius: 8, border: '1px solid var(--color-border)', color: 'var(--color-text-secondary)', minWidth: 0,
  },
  dayPlanned: { borderStyle: 'dashed', borderColor: 'var(--color-accent)' },
  dayLetter: { fontSize: 10, opacity: 0.8 },
  dayValue: { fontSize: 11, fontWeight: 600, fontVariantNumeric: 'tabular-nums' },
  stats: { display: 'flex', flexDirection: 'column', gap: 5 },
  stat: { fontSize: 12, color: 'var(--color-text)', lineHeight: 1.5 },
  statLabel: { color: 'var(--color-text-secondary)', marginRight: 8 },
  noteInput: { width: '100%' },
  section: { display: 'flex', flexDirection: 'column', gap: 10, maxWidth: 720 },
  sectionTitle: {
    fontSize: 13, fontWeight: 600, color: 'var(--color-text-secondary)',
    textTransform: 'uppercase', letterSpacing: '0.7px',
  },
  textarea: {
    minHeight: 72, resize: 'vertical', padding: '9px 10px', fontSize: 13, lineHeight: 1.5, fontFamily: 'inherit',
    background: 'var(--color-surface)', color: 'var(--color-text)',
    border: '1px solid var(--color-border)', borderRadius: 6, outline: 'none',
  },
  intentionList: { margin: 0, paddingLeft: 20, display: 'flex', flexDirection: 'column', gap: 6, fontSize: 14, color: 'var(--color-text)', lineHeight: 1.5 },
  intentionRow: { display: 'flex', alignItems: 'center', gap: 10 },
  intentionNum: { fontSize: 12, color: 'var(--color-text-secondary)', width: 14, textAlign: 'right', flexShrink: 0 },
  footer: { display: 'flex', alignItems: 'center', gap: 12, maxWidth: 1100, flexWrap: 'wrap' },
  footnote: { fontSize: 11, color: 'var(--color-text-secondary)' },
  btn: {
    padding: '7px 16px', borderRadius: 6, fontSize: 12, fontWeight: 600, fontFamily: 'inherit',
    background: 'transparent', color: 'var(--color-text-secondary)', border: '1px solid var(--color-border)', cursor: 'pointer',
  },
  btnPrimary: { background: 'var(--color-accent)', color: '#fff', border: '1px solid var(--color-accent)' },
  btnDisabled: { opacity: 0.5, cursor: 'default' },
  link: { color: 'var(--color-accent)', fontSize: 12, textDecoration: 'underline' },
  emptyBox: {
    display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 10, padding: 24, maxWidth: 520,
    border: '1px dashed var(--color-border)', borderRadius: 12,
  },
  emptyTitle: { fontSize: 15, fontWeight: 600, color: 'var(--color-text)' },
}
