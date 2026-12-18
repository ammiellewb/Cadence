import Database from 'better-sqlite3'
import { addDays, addWeeks, differenceInCalendarDays, format, getISOWeek, getISOWeekYear, startOfISOWeek } from 'date-fns'
import type {
  Habit, HabitSlot, HabitTermStats, HabitWeek, Term, TermKind, WeeklyCheckin,
} from '../src/types'

// Terms, title-matched habits and the weekly check-in.
//
// Habits are matched on event titles, not categories: a category is one of a
// few broad buckets guessed per title, so "grind leetcode" disappears into Work
// and "run" can land anywhere. The titles themselves are the precise signal.

// A block that starts before this hour belongs to the previous day, so a
// session that runs past midnight still counts for the evening it began.
const DAY_START_HOUR = 4
const HOUR_MS = 60 * 60 * 1000
const DAY_MS = 24 * HOUR_MS

export function initHabitTables(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS terms (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      kind TEXT NOT NULL DEFAULT 'school',
      start_date TEXT NOT NULL,
      end_date TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS habits (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      keywords_json TEXT NOT NULL DEFAULT '[]',
      min_minutes INTEGER NOT NULL DEFAULT 0,
      direction TEXT NOT NULL DEFAULT 'at_least',
      unit TEXT NOT NULL DEFAULT 'days',
      target REAL NOT NULL DEFAULT 1,
      sort_order INTEGER NOT NULL DEFAULT 999
    );

    CREATE TABLE IF NOT EXISTS habit_term_targets (
      habit_id INTEGER NOT NULL,
      term_id INTEGER NOT NULL,
      target REAL NOT NULL,
      PRIMARY KEY (habit_id, term_id)
    );

    CREATE TABLE IF NOT EXISTS weekly_checkins (
      week_key TEXT PRIMARY KEY,
      notes_json TEXT NOT NULL DEFAULT '{}',
      reflection TEXT NOT NULL DEFAULT '',
      updated_at INTEGER
    );
  `)
}

// ─── Terms ───────────────────────────────────────────────────────────────────

const TERM_KINDS: TermKind[] = ['coop', 'school', 'exchange', 'break']
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

function rowToTerm(r: any): Term {
  return {
    id: r.id,
    name: r.name,
    kind: TERM_KINDS.includes(r.kind) ? r.kind : 'school',
    startDate: r.start_date,
    endDate: r.end_date,
  }
}

export function getTerms(db: Database.Database): Term[] {
  return (db.prepare('SELECT * FROM terms ORDER BY start_date ASC').all() as any[]).map(rowToTerm)
}

export function saveTerm(db: Database.Database, term: Omit<Term, 'id'> & { id?: number }): Term {
  const name = term.name.trim()
  if (!name) throw new Error('A term needs a name')
  if (!DATE_RE.test(term.startDate) || !DATE_RE.test(term.endDate)) throw new Error('Dates must be YYYY-MM-DD')
  if (term.endDate < term.startDate) throw new Error('A term cannot end before it starts')
  const kind = TERM_KINDS.includes(term.kind) ? term.kind : 'school'

  if (term.id) {
    db.prepare('UPDATE terms SET name = ?, kind = ?, start_date = ?, end_date = ? WHERE id = ?')
      .run(name, kind, term.startDate, term.endDate, term.id)
    return { id: term.id, name, kind, startDate: term.startDate, endDate: term.endDate }
  }
  const info = db.prepare('INSERT INTO terms (name, kind, start_date, end_date) VALUES (?, ?, ?, ?)')
    .run(name, kind, term.startDate, term.endDate)
  return { id: Number(info.lastInsertRowid), name, kind, startDate: term.startDate, endDate: term.endDate }
}

export function deleteTerm(db: Database.Database, id: number): void {
  db.transaction(() => {
    db.prepare('DELETE FROM habit_term_targets WHERE term_id = ?').run(id)
    db.prepare('DELETE FROM terms WHERE id = ?').run(id)
  })()
}

// ─── Habits ──────────────────────────────────────────────────────────────────

function parseKeywords(json: string): string[] {
  try {
    const v = JSON.parse(json)
    return Array.isArray(v) ? v.filter((k): k is string => typeof k === 'string' && k.trim() !== '') : []
  } catch {
    return []
  }
}

export function getHabits(db: Database.Database): Habit[] {
  const overrides = db.prepare('SELECT habit_id, term_id, target FROM habit_term_targets').all() as
    { habit_id: number; term_id: number; target: number }[]
  const rows = db.prepare('SELECT * FROM habits ORDER BY sort_order ASC, id ASC').all() as any[]
  return rows.map(r => {
    const termTargets: Record<number, number> = {}
    for (const o of overrides) if (o.habit_id === r.id) termTargets[o.term_id] = o.target
    return {
      id: r.id,
      name: r.name,
      keywords: parseKeywords(r.keywords_json),
      minMinutes: r.min_minutes,
      direction: r.direction === 'at_most' ? 'at_most' : 'at_least',
      unit: r.unit === 'hours' ? 'hours' : 'days',
      target: r.target,
      termTargets,
    }
  })
}

export function saveHabit(db: Database.Database, habit: Omit<Habit, 'id'> & { id?: number }): number {
  const name = habit.name.trim()
  if (!name) throw new Error('A habit needs a name')
  const keywords = habit.keywords.map(k => k.trim().toLowerCase()).filter(Boolean)
  if (keywords.length === 0) throw new Error('A habit needs at least one title keyword')
  const minMinutes = Math.max(0, Math.round(Number(habit.minMinutes) || 0))
  const target = Math.max(0, Number(habit.target) || 0)
  const direction = habit.direction === 'at_most' ? 'at_most' : 'at_least'
  const unit = habit.unit === 'hours' ? 'hours' : 'days'

  return db.transaction((): number => {
    let id = habit.id
    if (id) {
      db.prepare(`
        UPDATE habits SET name = ?, keywords_json = ?, min_minutes = ?, direction = ?, unit = ?, target = ?
        WHERE id = ?
      `).run(name, JSON.stringify(keywords), minMinutes, direction, unit, target, id)
    } else {
      const next = (db.prepare('SELECT COALESCE(MAX(sort_order), -1) + 1 AS n FROM habits').get() as { n: number }).n
      const info = db.prepare(`
        INSERT INTO habits (name, keywords_json, min_minutes, direction, unit, target, sort_order)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run(name, JSON.stringify(keywords), minMinutes, direction, unit, target, next)
      id = Number(info.lastInsertRowid)
    }

    db.prepare('DELETE FROM habit_term_targets WHERE habit_id = ?').run(id)
    const insert = db.prepare('INSERT INTO habit_term_targets (habit_id, term_id, target) VALUES (?, ?, ?)')
    for (const [termId, value] of Object.entries(habit.termTargets ?? {})) {
      const n = Number(value)
      if (Number.isFinite(n) && n >= 0) insert.run(id, Number(termId), n)
    }
    return id
  })()
}

export function deleteHabit(db: Database.Database, id: number): void {
  db.transaction(() => {
    db.prepare('DELETE FROM habit_term_targets WHERE habit_id = ?').run(id)
    db.prepare('DELETE FROM habits WHERE id = ?').run(id)
  })()
}

// ─── Matching ────────────────────────────────────────────────────────────────

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

export function buildMatcher(keywords: string[]): (title: string) => boolean {
  const exact = new Set<string>()
  const words: RegExp[] = []
  for (const raw of keywords) {
    const k = raw.trim().toLowerCase()
    if (!k) continue
    if (k.startsWith('=')) exact.add(k.slice(1).trim())
    else words.push(new RegExp(`(^|[^a-z0-9])${escapeRegExp(k)}($|[^a-z0-9])`))
  }
  return (title: string) => {
    const t = title.trim().toLowerCase()
    return exact.has(t) || words.some(re => re.test(t))
  }
}

// ─── Week maths ──────────────────────────────────────────────────────────────

function weekKeyToMonday(weekKey: string): Date {
  const m = /^(\d{4})-W(\d{2})$/.exec(weekKey)
  if (!m) return startOfISOWeek(new Date())
  // Jan 4 is always in ISO week 1.
  return addWeeks(startOfISOWeek(new Date(Number(m[1]), 0, 4)), Number(m[2]) - 1)
}

function mondayToWeekKey(monday: Date): string {
  return `${getISOWeekYear(monday)}-W${String(getISOWeek(monday)).padStart(2, '0')}`
}

function parseDate(ymd: string): Date {
  const [y, m, d] = ymd.split('-').map(Number)
  return new Date(y, m - 1, d)
}

// The moment a habit-week starts: Monday at DAY_START_HOUR, local time.
function weekStartTs(monday: Date): number {
  return new Date(monday.getFullYear(), monday.getMonth(), monday.getDate(), DAY_START_HOUR).getTime()
}

// A week belongs to the term that contains its Thursday (same rule ISO weeks
// use for years), so each week lands in exactly one term.
function termForWeek(terms: Term[], monday: Date): Term | null {
  const thursday = format(addDays(monday, 3), 'yyyy-MM-dd')
  return terms.find(t => t.startDate <= thursday && thursday <= t.endDate) ?? null
}

function termMondays(term: Term): Date[] {
  const out: Date[] = []
  let monday = startOfISOWeek(parseDate(term.startDate))
  const end = parseDate(term.endDate)
  while (monday <= end) {
    const thursday = format(addDays(monday, 3), 'yyyy-MM-dd')
    if (term.startDate <= thursday && thursday <= term.endDate) out.push(monday)
    monday = addWeeks(monday, 1)
  }
  return out
}

// ─── Stats ───────────────────────────────────────────────────────────────────

interface Block { title: string; startTs: number; endTs: number; minutes: number }

function loadBlocks(db: Database.Database, fromTs: number, toTs: number): Block[] {
  return (db.prepare(`
    SELECT title, start_ts, end_ts, duration_minutes
    FROM events
    WHERE start_ts >= ? AND start_ts < ? AND is_all_day = 0 AND duration_minutes < 1440
    ORDER BY start_ts ASC
  `).all(fromTs, toTs) as any[]).map(r => ({
    title: r.title ?? '',
    startTs: r.start_ts,
    endTs: r.end_ts,
    minutes: r.duration_minutes ?? 0,
  }))
}

// Minutes per day (Mon..Sun) for one habit-week, split at `now` into what has
// happened and what is still only planned.
function weekMinutes(blocks: Block[], matches: (t: string) => boolean, startTs: number, now: number) {
  const done = new Array<number>(7).fill(0)
  const planned = new Array<number>(7).fill(0)
  const endTs = startTs + 7 * DAY_MS
  for (const b of blocks) {
    if (b.startTs < startTs || b.startTs >= endTs || !matches(b.title)) continue
    // Wall-clock day index; a DST shift moves the boundary by an hour at most.
    const day = Math.min(6, Math.floor((b.startTs - startTs) / DAY_MS))
    if (b.endTs <= now) done[day] += b.minutes
    else planned[day] += b.minutes
  }
  return { done, planned }
}

function weekValue(habit: Habit, dayMinutes: number[]): number {
  if (habit.unit === 'hours') {
    return Math.round((dayMinutes.reduce((a, b) => a + b, 0) / 60) * 10) / 10
  }
  const floor = Math.max(1, habit.minMinutes)
  return dayMinutes.filter(m => m >= floor).length
}

function isMet(habit: Habit, value: number, target: number): boolean {
  return habit.direction === 'at_most' ? value <= target : value >= target
}

function targetFor(habit: Habit, term: Term | null): number {
  if (term && habit.termTargets[term.id] !== undefined) return habit.termTargets[term.id]
  return habit.target
}

function termStats(
  habit: Habit,
  matches: (t: string) => boolean,
  term: Term,
  blocks: Block[],
  beforeTs: number,
  now: number,
): HabitTermStats | null {
  const target = targetFor(habit, term)
  let weeks = 0, total = 0, weeksMet = 0
  for (const monday of termMondays(term)) {
    const startTs = weekStartTs(monday)
    // Only weeks that are fully over, and that come before the week on screen.
    if (startTs >= beforeTs || startTs + 7 * DAY_MS > now) continue
    const value = weekValue(habit, weekMinutes(blocks, matches, startTs, now).done)
    weeks += 1
    total += value
    if (isMet(habit, value, target)) weeksMet += 1
  }
  if (weeks === 0) return null
  return { termName: term.name, weeks, avgPerWeek: Math.round((total / weeks) * 10) / 10, weeksMet }
}

// Where this habit has actually happened: the day-and-hour slots with the most
// sessions that were long enough to count.
function usualSlots(habit: Habit, matches: (t: string) => boolean, blocks: Block[], now: number): HabitSlot[] {
  const counts = new Map<string, HabitSlot>()
  for (const b of blocks) {
    if (b.endTs > now || !matches(b.title) || b.minutes < Math.max(1, habit.minMinutes)) continue
    const d = new Date(b.startTs)
    const dayOfWeek = (d.getDay() + 6) % 7
    const key = `${dayOfWeek}-${d.getHours()}`
    const slot = counts.get(key) ?? { dayOfWeek, hour: d.getHours(), count: 0 }
    slot.count += 1
    counts.set(key, slot)
  }
  return [...counts.values()]
    .filter(s => s.count >= 2)
    .sort((a, b) => b.count - a.count || a.dayOfWeek - b.dayOfWeek || a.hour - b.hour)
    .slice(0, 3)
}

// ─── Check-in ────────────────────────────────────────────────────────────────

export function getWeeklyCheckin(
  db: Database.Database,
  weekKey: string,
  getIntentions: (weekKey: string) => string[],
  now = Date.now(),
): WeeklyCheckin {
  const monday = weekKeyToMonday(weekKey)
  const startTs = weekStartTs(monday)
  const terms = getTerms(db)
  const habits = getHabits(db)
  const term = termForWeek(terms, monday)

  // The most recent earlier term of the same kind: a school term is compared
  // with the last school term, not with the co-op that came just before it.
  const lastSameKind = term
    ? [...terms].reverse().find(t => t.kind === term.kind && t.endDate < term.startDate) ?? null
    : null

  const historyFrom = Math.min(
    startTs - 26 * 7 * DAY_MS,
    ...[term, lastSameKind].filter((t): t is Term => t !== null).map(t => parseDate(t.startDate).getTime() - 7 * DAY_MS),
  )
  const blocks = loadBlocks(db, historyFrom, startTs + 7 * DAY_MS + DAY_START_HOUR * HOUR_MS)

  // Slots are learned from this term once it has a few weeks behind it;
  // before that, from the last term of the same kind.
  const slotWindow = (t: Term | null) => t
    ? blocks.filter(b => b.startTs >= parseDate(t.startDate).getTime() && b.startTs < parseDate(t.endDate).getTime() + DAY_MS)
    : blocks

  const habitWeeks: HabitWeek[] = habits.map(habit => {
    const matches = buildMatcher(habit.keywords)
    const { done, planned } = weekMinutes(blocks, matches, startTs, now)
    const target = targetFor(habit, term)
    const value = weekValue(habit, done)

    // Early in a term there is little to learn from, so top the list up from
    // the last term of the same kind, then from recent history.
    const slots: HabitSlot[] = []
    const addSlots = (found: HabitSlot[]) => {
      for (const s of found) {
        if (slots.length >= 3) return
        if (!slots.some(x => x.dayOfWeek === s.dayOfWeek && x.hour === s.hour)) slots.push(s)
      }
    }
    if (term) addSlots(usualSlots(habit, matches, slotWindow(term), Math.min(now, startTs)))
    if (lastSameKind) addSlots(usualSlots(habit, matches, slotWindow(lastSameKind), now))
    addSlots(usualSlots(habit, matches, blocks, Math.min(now, startTs)))

    return {
      habit,
      target,
      dayMinutes: done,
      plannedMinutes: planned,
      value,
      met: isMet(habit, value, target),
      thisTerm: term ? termStats(habit, matches, term, blocks, startTs, now) : null,
      lastSameKind: lastSameKind ? termStats(habit, matches, lastSameKind, blocks, Number.MAX_SAFE_INTEGER, now) : null,
      usualSlots: slots,
    }
  })

  const row = db.prepare('SELECT notes_json, reflection FROM weekly_checkins WHERE week_key = ?').get(weekKey) as
    { notes_json: string; reflection: string } | undefined
  let notes: Record<number, string> = {}
  try { notes = row ? JSON.parse(row.notes_json) : {} } catch { notes = {} }

  const mondays = term ? termMondays(term) : []
  const index = mondays.findIndex(m => differenceInCalendarDays(m, monday) === 0)
  const nextWeekKey = mondayToWeekKey(addWeeks(monday, 1))

  return {
    weekKey,
    term,
    termWeek: index >= 0 ? index + 1 : null,
    termWeeks: term ? mondays.length : null,
    habits: habitWeeks,
    notes,
    reflection: row?.reflection ?? '',
    intentions: getIntentions(weekKey),
    nextWeekKey,
    nextIntentions: getIntentions(nextWeekKey),
  }
}

export function saveWeeklyCheckin(
  db: Database.Database,
  weekKey: string,
  notes: Record<number, string>,
  reflection: string,
): void {
  const clean: Record<number, string> = {}
  for (const [id, text] of Object.entries(notes ?? {})) {
    const t = String(text ?? '').trim()
    if (t) clean[Number(id)] = t.slice(0, 500)
  }
  db.prepare(`
    INSERT INTO weekly_checkins (week_key, notes_json, reflection, updated_at)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(week_key) DO UPDATE SET
      notes_json = excluded.notes_json,
      reflection = excluded.reflection,
      updated_at = excluded.updated_at
  `).run(weekKey, JSON.stringify(clean), String(reflection ?? '').trim().slice(0, 2000), Date.now())
}

// ─── Planner context ─────────────────────────────────────────────────────────

const DAY_LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

export function formatSlot(slot: HabitSlot): string {
  const h = slot.hour % 12 === 0 ? 12 : slot.hour % 12
  return `${DAY_LABELS[slot.dayOfWeek]} ${h}${slot.hour < 12 ? 'am' : 'pm'}`
}

// Plain-text habit status for the week planner's prompt. Empty when the user
// tracks no habits, so the planner behaves exactly as before.
export function describeHabitsForPlanner(
  db: Database.Database,
  weekKey: string,
  getIntentions: (weekKey: string) => string[],
): string {
  const checkin = getWeeklyCheckin(db, weekKey, getIntentions)
  if (checkin.habits.length === 0) return ''

  const lines = checkin.habits.map(h => {
    const unit = h.habit.unit
    const goal = `${h.habit.direction === 'at_most' ? 'at most' : 'at least'} ${h.target} ${unit}/week`
    const planned = h.plannedMinutes.filter(m => m > 0).length
    const term = h.thisTerm
      ? `; this term averages ${h.thisTerm.avgPerWeek} ${unit}/week (target met ${h.thisTerm.weeksMet} of ${h.thisTerm.weeks} weeks)`
      : ''
    const slots = h.usualSlots.length > 0
      ? `; has usually happened ${h.usualSlots.map(formatSlot).join(', ')}`
      : ''
    return `• ${h.habit.name}: goal ${goal}; ${h.value} ${unit} done so far, blocks still planned on ${planned} day(s)${term}${slots}`
  })

  const termLine = checkin.term
    ? `Current term: ${checkin.term.name} (${checkin.term.kind}), week ${checkin.termWeek ?? '?'} of ${checkin.termWeeks ?? '?'}.\n`
    : ''
  return `${termLine}Habits tracked by event title:\n${lines.join('\n')}`
}
