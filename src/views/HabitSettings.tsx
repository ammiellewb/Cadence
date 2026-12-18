import React, { useCallback, useEffect, useState } from 'react'
import { getBridge } from '../bridge'
import { TextInput } from '../components/TextInput'
import type { Habit, Term, TermKind } from '../types'

// Settings for terms (the stretches of life habits are measured within) and,
// under the selected term, the habits and their targets. Rendered inside Settings.

const KIND_LABELS: Record<TermKind, string> = {
  coop: 'Co-op',
  school: 'School',
  exchange: 'Exchange',
  break: 'Break',
}

type TermDraft = Omit<Term, 'id'> & { id?: number }
type HabitDraft = Omit<Habit, 'id' | 'keywords'> & { id?: number; keywordsText: string }

const EMPTY_TERM: TermDraft = { name: '', kind: 'school', startDate: '', endDate: '' }
const EMPTY_HABIT: HabitDraft = {
  name: '', keywordsText: '', minMinutes: 30, direction: 'at_least', unit: 'days', target: 3, termTargets: {},
}

function useFlash(): [string | null, (m: string) => void] {
  const [msg, setMsg] = useState<string | null>(null)
  const flash = useCallback((m: string) => {
    setMsg(m)
    setTimeout(() => setMsg(null), 4000)
  }, [])
  return [msg, flash]
}

// ─── Terms, with the habits measured inside them ─────────────────────────────

function todayYmd(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

// The term to show first: the one running today, else the next to start, else the last.
function defaultTerm(terms: Term[]): Term | null {
  const today = todayYmd()
  return terms.find(t => t.startDate <= today && today <= t.endDate)
    ?? terms.find(t => t.startDate > today)
    ?? terms[terms.length - 1]
    ?? null
}

function describeTarget(h: Pick<Habit, 'direction' | 'unit'>, target: number): string {
  return `${h.direction === 'at_most' ? 'At most' : 'At least'} ${target} ${h.unit} a week`
}

export function TermsAndHabitsSection() {
  const [terms, setTerms] = useState<Term[]>([])
  const [habits, setHabits] = useState<Habit[]>([])
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [termDraft, setTermDraft] = useState<TermDraft | null>(null)
  const [habitDraft, setHabitDraft] = useState<HabitDraft | null>(null)
  const [msg, flash] = useFlash()

  const reload = useCallback(() => {
    getBridge().getTerms().then(setTerms)
    getBridge().getHabits().then(setHabits)
  }, [])
  useEffect(reload, [reload])

  const today = todayYmd()
  const selected = terms.find(t => t.id === selectedId) ?? defaultTerm(terms)
  const isCurrent = (t: Term) => t.startDate <= today && today <= t.endDate

  async function saveTerm() {
    if (!termDraft) return
    const r = await getBridge().saveTerm(termDraft)
    if (!r.success) return flash(r.error ?? 'Could not save the term')
    if (r.term) setSelectedId(r.term.id)
    setTermDraft(null)
    reload()
  }

  async function removeTerm(term: Term) {
    if (!window.confirm(`Delete the term "${term.name}"? Its habit targets go with it; your events stay.`)) return
    const r = await getBridge().deleteTerm(term.id)
    if (!r.success) flash(r.error ?? 'Could not delete the term')
    reload()
  }

  async function saveHabit() {
    if (!habitDraft) return
    const { keywordsText, ...rest } = habitDraft
    const r = await getBridge().saveHabit({ ...rest, keywords: keywordsText.split(',').map(k => k.trim()).filter(Boolean) })
    if (!r.success) return flash(r.error ?? 'Could not save the habit')
    setHabitDraft(null)
    reload()
  }

  async function removeHabit(habit: Habit) {
    if (!window.confirm(`Stop tracking "${habit.name}" in every term? Your events stay.`)) return
    const r = await getBridge().deleteHabit(habit.id)
    if (!r.success) flash(r.error ?? 'Could not delete the habit')
    reload()
  }

  function setTermTarget(termId: number, value: string) {
    if (!habitDraft) return
    const next = { ...habitDraft.termTargets }
    if (value.trim() === '' || !Number.isFinite(Number(value))) delete next[termId]
    else next[termId] = Number(value)
    setHabitDraft({ ...habitDraft, termTargets: next })
  }

  return (
    <section style={styles.section}>
      <h3 style={styles.sectionTitle}>Terms and habits</h3>
      <p style={styles.hint}>
        A term is a stretch with its own routine: a co-op, a school term, an exchange. Pick a term to see the habits
        measured in it and their targets. The Weekly Check-in uses the term each week falls in, and compares a week
        with the rest of its term and with the last term of the same kind, never with a whole year.
      </p>

      <div style={styles.list}>
        {terms.length === 0 && !termDraft && <span style={styles.empty}>No terms yet.</span>}
        {terms.map(term => {
          const active = selected?.id === term.id
          return (
            <div
              key={term.id}
              style={{ ...styles.row, ...styles.termRow, ...(active ? styles.termRowActive : {}) }}
              onClick={() => setSelectedId(term.id)}
              role="button"
              aria-pressed={active}
            >
              <span style={styles.rowName}>{term.name}</span>
              <span style={styles.chip}>{KIND_LABELS[term.kind]}</span>
              {isCurrent(term) && <span style={{ ...styles.chip, ...styles.chipNow }}>Now</span>}
              <span style={styles.rowMeta}>{term.startDate} → {term.endDate}</span>
              <span style={{ flex: 1 }} />
              <button style={styles.btn} onClick={e => { e.stopPropagation(); setTermDraft({ ...term }) }}>Edit</button>
              <button style={styles.btn} onClick={e => { e.stopPropagation(); removeTerm(term) }}>Delete</button>
            </div>
          )
        })}
      </div>

      {termDraft ? (
        <div style={styles.form}>
          <label style={styles.field}>
            <span style={styles.label}>Name</span>
            <TextInput value={termDraft.name} placeholder="Winter 2027" onChange={e => setTermDraft({ ...termDraft, name: e.target.value })} />
          </label>
          <label style={styles.field}>
            <span style={styles.label}>Kind</span>
            <select style={styles.select} value={termDraft.kind} onChange={e => setTermDraft({ ...termDraft, kind: e.target.value as TermKind })}>
              {(Object.keys(KIND_LABELS) as TermKind[]).map(k => <option key={k} value={k}>{KIND_LABELS[k]}</option>)}
            </select>
          </label>
          <label style={styles.field}>
            <span style={styles.label}>First day</span>
            <TextInput type="date" value={termDraft.startDate} onChange={e => setTermDraft({ ...termDraft, startDate: e.target.value })} />
          </label>
          <label style={styles.field}>
            <span style={styles.label}>Last day</span>
            <TextInput type="date" value={termDraft.endDate} onChange={e => setTermDraft({ ...termDraft, endDate: e.target.value })} />
          </label>
          <div style={styles.formActions}>
            <button style={{ ...styles.btn, ...styles.btnPrimary }} onClick={saveTerm}>Save term</button>
            <button style={styles.btn} onClick={() => setTermDraft(null)}>Cancel</button>
          </div>
        </div>
      ) : (
        <div><button style={styles.btn} onClick={() => setTermDraft({ ...EMPTY_TERM })}>Add term</button></div>
      )}

      <div style={styles.habitsBlock}>
        <h4 style={styles.subTitle}>
          {selected ? `Habits in ${selected.name}` : 'Habits'}
          {selected && isCurrent(selected) && <span style={styles.subNote}> · used by this week's check-in</span>}
        </h4>
        <p style={styles.hint}>
          Habits are matched on event titles, not categories. Keywords match whole words anywhere in a title; start one
          with <code>=</code> to match a title exactly (<code>=run</code> matches "run" but not "run errands").
          A habit exists in every term; only its target changes.
        </p>

        <div style={styles.list}>
          {habits.length === 0 && !habitDraft && <span style={styles.empty}>No habits yet.</span>}
          {habits.map(habit => {
            const override = selected ? habit.termTargets[selected.id] : undefined
            return (
              <div key={habit.id} style={styles.row}>
                <span style={styles.rowName}>{habit.name}</span>
                <span style={styles.rowMeta}>
                  {describeTarget(habit, override ?? habit.target)}
                  {override !== undefined ? ' (set for this term)' : ''}
                  {habit.unit === 'days' && habit.minMinutes > 0 ? ` · ${habit.minMinutes} min counts as a day` : ''}
                  {' · '}{habit.keywords.join(', ')}
                </span>
                <span style={{ flex: 1 }} />
                <button style={styles.btn} onClick={() => setHabitDraft({ ...habit, keywordsText: habit.keywords.join(', ') })}>Edit</button>
                <button style={styles.btn} onClick={() => removeHabit(habit)}>Delete</button>
              </div>
            )
          })}
        </div>

        {habitDraft ? (
          <div style={styles.form}>
            <label style={styles.field}>
              <span style={styles.label}>Name</span>
              <TextInput value={habitDraft.name} placeholder="Leetcode" onChange={e => setHabitDraft({ ...habitDraft, name: e.target.value })} />
            </label>
            <label style={{ ...styles.field, flex: '2 1 320px' }}>
              <span style={styles.label}>Title keywords, comma-separated</span>
              <TextInput value={habitDraft.keywordsText} placeholder="leetcode, neetcode" onChange={e => setHabitDraft({ ...habitDraft, keywordsText: e.target.value })} />
            </label>
            <label style={styles.field}>
              <span style={styles.label}>Goal</span>
              <select style={styles.select} value={habitDraft.direction} onChange={e => setHabitDraft({ ...habitDraft, direction: e.target.value as Habit['direction'] })}>
                <option value="at_least">At least</option>
                <option value="at_most">At most</option>
              </select>
            </label>
            <label style={styles.field}>
              <span style={styles.label}>Counted in</span>
              <select style={styles.select} value={habitDraft.unit} onChange={e => setHabitDraft({ ...habitDraft, unit: e.target.value as Habit['unit'] })}>
                <option value="days">Days a week</option>
                <option value="hours">Hours a week</option>
              </select>
            </label>
            <label style={{ ...styles.field, flex: '0 1 130px' }}>
              <span style={styles.label}>Usual target</span>
              <TextInput type="number" min={0} step={0.5} value={habitDraft.target} onChange={e => setHabitDraft({ ...habitDraft, target: Number(e.target.value) })} />
            </label>
            {selected && (
              <label style={{ ...styles.field, flex: '0 1 220px' }}>
                <span style={styles.label}>Target in {selected.name} (blank = usual)</span>
                <TextInput
                  type="number" min={0} step={0.5}
                  value={habitDraft.termTargets[selected.id] ?? ''}
                  onChange={e => setTermTarget(selected.id, e.target.value)}
                />
              </label>
            )}
            {habitDraft.unit === 'days' && (
              <label style={{ ...styles.field, flex: '0 1 170px' }}>
                <span style={styles.label}>Minutes to count a day</span>
                <TextInput type="number" min={0} step={5} value={habitDraft.minMinutes} onChange={e => setHabitDraft({ ...habitDraft, minMinutes: Number(e.target.value) })} />
              </label>
            )}
            <div style={styles.formActions}>
              <button style={{ ...styles.btn, ...styles.btnPrimary }} onClick={saveHabit}>Save habit</button>
              <button style={styles.btn} onClick={() => setHabitDraft(null)}>Cancel</button>
            </div>
          </div>
        ) : (
          <div><button style={styles.btn} onClick={() => setHabitDraft({ ...EMPTY_HABIT })}>Add habit</button></div>
        )}
      </div>
      {msg && <span style={styles.msg}>{msg}</span>}
    </section>
  )
}

const styles: Record<string, React.CSSProperties> = {
  section: { display: 'flex', flexDirection: 'column', gap: 12 },
  sectionTitle: {
    fontSize: 13, fontWeight: 600, color: 'var(--color-text-secondary)',
    textTransform: 'uppercase', letterSpacing: '0.7px',
  },
  hint: { fontSize: 12, color: 'var(--color-text-secondary)', lineHeight: 1.6, maxWidth: 640 },
  list: { display: 'flex', flexDirection: 'column', gap: 2, maxWidth: 860 },
  row: {
    display: 'flex', alignItems: 'center', gap: 10, padding: '8px 0',
    borderBottom: '1px solid var(--color-border)', minWidth: 0,
  },
  rowName: { fontSize: 13, fontWeight: 600, color: 'var(--color-text)', flexShrink: 0 },
  rowMeta: { fontSize: 12, color: 'var(--color-text-secondary)', overflowWrap: 'anywhere' },
  chip: {
    fontSize: 11, padding: '2px 8px', borderRadius: 10, flexShrink: 0,
    border: '1px solid var(--color-border)', color: 'var(--color-text-secondary)',
  },
  termRow: { cursor: 'pointer', padding: '8px 10px', borderRadius: 6, borderLeft: '3px solid transparent' },
  termRowActive: { background: 'var(--color-surface)', borderLeft: '3px solid var(--color-accent)' },
  chipNow: { color: '#52c41a', borderColor: '#52c41a' },
  habitsBlock: {
    display: 'flex', flexDirection: 'column', gap: 12, maxWidth: 860, marginTop: 8,
    paddingLeft: 16, borderLeft: '2px solid var(--color-border)',
  },
  subTitle: { fontSize: 14, fontWeight: 600, color: 'var(--color-text)' },
  subNote: { fontWeight: 400, fontSize: 12, color: 'var(--color-text-secondary)' },
  empty: { fontSize: 13, color: 'var(--color-text-secondary)', fontStyle: 'italic' },
  form: {
    display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'flex-end', maxWidth: 860,
    padding: 14, border: '1px solid var(--color-border)', borderRadius: 8, background: 'var(--color-surface)',
  },
  field: { display: 'flex', flexDirection: 'column', gap: 5, flex: '1 1 150px', minWidth: 0 },
  label: { fontSize: 11, color: 'var(--color-text-secondary)' },
  select: {
    fontSize: 12, fontFamily: 'inherit', background: 'var(--color-surface)', color: 'var(--color-text)',
    border: '1px solid var(--color-border)', borderRadius: 6, padding: '7px 8px', outline: 'none',
  },
  formActions: { display: 'flex', gap: 8, flexBasis: '100%' },
  btn: {
    padding: '6px 14px', borderRadius: 6, fontSize: 12, fontWeight: 500, fontFamily: 'inherit', flexShrink: 0,
    background: 'transparent', color: 'var(--color-text-secondary)', border: '1px solid var(--color-border)', cursor: 'pointer',
  },
  btnPrimary: { background: 'var(--color-accent)', color: '#fff', border: '1px solid var(--color-accent)' },
  msg: { fontSize: 12, color: '#fa8c16' },
}
