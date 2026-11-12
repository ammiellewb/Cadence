import { addWeeks, getISOWeek, getISOWeekYear, startOfISOWeek } from 'date-fns'

// ISO week keys look like '2026-W46'. Shared by the sidebar picker, the
// keyboard shortcuts in App, and anything else that steps between weeks.

export function dateToWeekKey(date: Date): string {
  const week = getISOWeek(date)
  const year = getISOWeekYear(date)
  return `${year}-W${String(week).padStart(2, '0')}`
}

export function weekKeyToDate(weekKey: string): Date {
  const match = weekKey.match(/^(\d{4})-W(\d{2})$/)
  if (!match) return new Date()
  const year = parseInt(match[1], 10)
  const week = parseInt(match[2], 10)
  // Jan 4 is always in ISO week 1.
  const startOfWeek1 = startOfISOWeek(new Date(year, 0, 4))
  return addWeeks(startOfWeek1, week - 1)
}

export function shiftWeekKey(weekKey: string, deltaWeeks: number): string {
  return dateToWeekKey(addWeeks(weekKeyToDate(weekKey), deltaWeeks))
}

export function currentWeekKey(): string {
  return dateToWeekKey(new Date())
}
