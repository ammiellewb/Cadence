import { spawn } from 'child_process'
import path from 'path'
import fs from 'fs'
import Database from 'better-sqlite3'
import { addMonths, subDays, subYears } from 'date-fns'
import { CalEvent } from '../src/types'
import { upsertEvents, pruneMissingEvents, logSync, getLastSyncTime } from './db'

// A full pass re-reads the whole history (10y back, 3mo ahead). Between full
// passes, hourly syncs only re-read a short window around "now": EventKit
// expands every recurrence in the requested range, so a narrow window is far
// cheaper than ten years, and edits to older events are picked up by the next
// daily full pass.
const FULL_LOOKBACK_YEARS = 10
const LOOKAHEAD_MONTHS = 3
const FULL_SYNC_EVERY_MS = 24 * 60 * 60 * 1000
const INCREMENTAL_LOOKBACK_DAYS = 30

const SOURCE_FULL = 'eventkit_full'
const SOURCE_INCREMENTAL = 'eventkit'

export type SyncMode = 'full' | 'incremental'

interface RawHelperEvent {
  id?: string
  eventIdentifier?: string
  title?: string
  calendarName?: string
  calendarColor?: string
  start: number
  end: number
  isAllDay?: boolean
}

function spawnHelper(binaryPath: string, args: string[]): Promise<CalEvent[]> {
  return new Promise((resolve, reject) => {
    if (!fs.existsSync(binaryPath)) {
      return reject(new Error(`Swift helper not found at: ${binaryPath}`))
    }

    // Collect raw chunks and decode once; string concatenation on every chunk
    // re-copies a growing buffer for a multi-MB payload.
    const stdoutChunks: Buffer[] = []
    const stderrChunks: Buffer[] = []

    const child = spawn(binaryPath, args, { stdio: ['ignore', 'pipe', 'pipe'] })

    child.stdout.on('data', (chunk: Buffer) => { stdoutChunks.push(chunk) })
    child.stderr.on('data', (chunk: Buffer) => { stderrChunks.push(chunk) })

    child.on('close', (code) => {
      const stderr = Buffer.concat(stderrChunks).toString('utf8').trim()
      if (stderr) console.log(stderr)

      if (code !== 0) {
        return reject(new Error(`cadence-helper exited with code ${code}: ${stderr}`))
      }

      try {
        const raw: RawHelperEvent[] = JSON.parse(Buffer.concat(stdoutChunks).toString('utf8'))
        const events: CalEvent[] = raw.map((item) => {
          const start = new Date(item.start)
          const end = new Date(item.end)
          const durationMinutes = Math.round((end.getTime() - start.getTime()) / 60000)
          return {
            id: item.id || item.eventIdentifier || '',
            title: item.title || '',
            calendarName: item.calendarName || '',
            calendarColor: item.calendarColor || '#888888',
            start,
            end,
            durationMinutes: durationMinutes > 0 ? durationMinutes : 0,
            isAllDay: item.isAllDay === true,
            source: 'eventkit' as const
          }
        }).filter(e => e.id !== '')
        resolve(events)
      } catch (err) {
        reject(new Error(`Failed to parse helper JSON output: ${err}`))
      }
    })

    child.on('error', (err) => {
      reject(new Error(`Failed to spawn cadence-helper: ${err.message}`))
    })
  })
}

export function chooseSyncWindow(
  db: Database.Database,
  now = new Date()
): { mode: SyncMode; since: Date; until: Date } {
  const lastFull = getLastSyncTime(db, SOURCE_FULL)
  const until = addMonths(now, LOOKAHEAD_MONTHS)

  if (!lastFull || now.getTime() - lastFull > FULL_SYNC_EVERY_MS) {
    return { mode: 'full', since: subYears(now, FULL_LOOKBACK_YEARS), until }
  }

  const lastAny = Math.max(lastFull, getLastSyncTime(db, SOURCE_INCREMENTAL) ?? 0)
  return { mode: 'incremental', since: subDays(new Date(lastAny), INCREMENTAL_LOOKBACK_DAYS), until }
}

export async function syncCalendars(
  db: Database.Database,
  resourcesPath: string
): Promise<{ eventsImported: number; source: string; mode: SyncMode }> {
  const binaryPath = path.join(resourcesPath, 'cadence-helper')
  const { mode, since, until } = chooseSyncWindow(db)

  try {
    const events = await spawnHelper(binaryPath, [
      '--since', String(since.getTime()),
      '--until', String(until.getTime()),
    ])
    upsertEvents(db, events)
    const pruned = pruneMissingEvents(db, since.getTime(), until.getTime(), events)
    if (pruned > 0) console.log(`[calendarSync] removed ${pruned} events no longer in the calendar`)
    if (pruned < 0) console.warn('[calendarSync] skipped removing missing events: the calendar read looked incomplete')
    logSync(db, mode === 'full' ? SOURCE_FULL : SOURCE_INCREMENTAL, events.length)
    console.log(`[calendarSync] ${mode} sync imported ${events.length} events (${since.toISOString().slice(0, 10)} → ${until.toISOString().slice(0, 10)})`)
    return { eventsImported: events.length, source: 'eventkit', mode }
  } catch (err) {
    console.warn('[calendarSync] Swift helper unavailable, falling back:', err)
    logSync(db, 'fallback', 0)
    return { eventsImported: 0, source: 'fallback', mode }
  }
}
