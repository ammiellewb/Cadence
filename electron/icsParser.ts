import ICAL from 'ical.js'
import fs from 'fs'
import path from 'path'
import { CalEvent } from '../src/types'

export function parseIcsFile(filePath: string): CalEvent[] {
  const raw = fs.readFileSync(filePath, 'utf-8')
  const calendarName = path.basename(filePath, path.extname(filePath))

  let jcal: any
  try {
    jcal = ICAL.parse(raw)
  } catch (err) {
    console.error(`[icsParser] Failed to parse ${filePath}:`, err)
    return []
  }

  const comp = new ICAL.Component(jcal)

  // Try to get calendar name from X-WR-CALNAME
  const calNameProp = comp.getFirstPropertyValue('x-wr-calname')
  const resolvedCalendarName: string = calNameProp ? String(calNameProp) : calendarName

  const vevents = comp.getAllSubcomponents('vevent')
  const events: CalEvent[] = []

  for (const vevent of vevents) {
    try {
      const icalEvent = new ICAL.Event(vevent)

      const uid = icalEvent.uid || `${resolvedCalendarName}-${Math.random().toString(36).slice(2)}`
      const title = icalEvent.summary || '(No title)'

      const dtstart = icalEvent.startDate
      const dtend = icalEvent.endDate

      if (!dtstart) continue

      // dtstart.isDate is true for DATE values (all-day), false for DATE-TIME
      const isAllDay: boolean = dtstart.isDate === true

      const start = dtstart.toJSDate()
      const end = dtend ? dtend.toJSDate() : new Date(start.getTime() + 60 * 60 * 1000)

      const durationMinutes = Math.round((end.getTime() - start.getTime()) / 60000)

      events.push({
        id: uid,
        title,
        calendarName: resolvedCalendarName,
        calendarColor: '#888888',
        start,
        end,
        durationMinutes: durationMinutes > 0 ? durationMinutes : 0,
        isAllDay,
        source: 'ics'
      })
    } catch (err) {
      console.warn('[icsParser] Skipping event due to parse error:', err)
    }
  }

  return events
}
