import { spawn } from 'child_process'
import path from 'path'
import fs from 'fs'
import Database from 'better-sqlite3'
import { CalEvent } from '../src/types'
import { upsertEvents, logSync } from './db'

function spawnHelper(binaryPath: string): Promise<CalEvent[]> {
  return new Promise((resolve, reject) => {
    if (!fs.existsSync(binaryPath)) {
      return reject(new Error(`Swift helper not found at: ${binaryPath}`))
    }

    let stdout = ''
    let stderr = ''

    const child = spawn(binaryPath, [], { stdio: ['ignore', 'pipe', 'pipe'] })

    child.stdout.on('data', (chunk: Buffer) => {
      stdout += chunk.toString()
    })

    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString()
    })

    child.on('close', (code) => {
      if (code !== 0) {
        return reject(new Error(`cadence-helper exited with code ${code}: ${stderr}`))
      }

      try {
        const raw: any[] = JSON.parse(stdout)
        const events: CalEvent[] = raw.map((item) => {
          const start = new Date(item.start)
          const end = new Date(item.end)
          const durationMinutes = Math.round((end.getTime() - start.getTime()) / 60000)
          return {
            id: item.id || item.eventIdentifier,
            title: item.title || '',
            calendarName: item.calendarName || '',
            calendarColor: item.calendarColor || '#888888',
            start,
            end,
            durationMinutes: durationMinutes > 0 ? durationMinutes : 0,
            isAllDay: item.isAllDay === true,
            source: 'eventkit' as const
          }
        })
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

export async function syncCalendars(
  db: Database.Database,
  resourcesPath: string
): Promise<{ eventsImported: number; source: string }> {
  const binaryPath = path.join(resourcesPath, 'cadence-helper')

  try {
    const events = await spawnHelper(binaryPath)
    upsertEvents(db, events)
    logSync(db, 'eventkit', events.length)
    return { eventsImported: events.length, source: 'eventkit' }
  } catch (err) {
    console.warn('[calendarSync] Swift helper unavailable, falling back:', err)
    logSync(db, 'fallback', 0)
    return { eventsImported: 0, source: 'fallback' }
  }
}
