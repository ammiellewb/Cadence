// Legacy entry point — the LangGraph state machine in agent/langraph/graph.ts is the
// canonical implementation. This module is kept for backwards compatibility with any
// direct call sites that haven't migrated to the graph-based IPC handlers.

import Database from 'better-sqlite3'
import { randomUUID } from 'crypto'
import { createWeekPlanGraph, graphCheckpointer } from './langraph/graph'
import { getWeekEvents } from '../electron/db'
import type { TraceStep } from '../src/types'

export async function runWeekPlannerAgent(
  weekKey: string,
  db: Database.Database,
  apiKey: string,
  onStep: (step: TraceStep) => void,
): Promise<{ summary: string; proposalCount: number }> {
  const graph = createWeekPlanGraph(db, apiKey, onStep)
  const events = getWeekEvents(db, weekKey)
  const threadId = randomUUID()

  const stream = await graph.stream(
    { weekKey, events },
    { configurable: { thread_id: threadId }, streamMode: 'updates' },
  )

  let summary = 'Week planning complete.'
  let proposalCount = 0

  for await (const chunk of stream) {
    if ('__interrupt__' in chunk) {
      // In legacy mode there is no UI to resume, so auto-approve
      const resumeStream = await graph.stream(
        { resume: 'approved' } as any,
        { configurable: { thread_id: threadId }, streamMode: 'updates' },
      )
      for await (const resumeChunk of resumeStream) {
        const vals = Object.values(resumeChunk as object)
        for (const v of vals) {
          if ((v as any)?.summary) summary = (v as any).summary
          if ((v as any)?.proposals) proposalCount = (v as any).proposals.length
        }
      }
      break
    }
    const vals = Object.values(chunk as object)
    for (const v of vals) {
      if ((v as any)?.summary) summary = (v as any).summary
      if ((v as any)?.proposals) proposalCount = (v as any).proposals.length
    }
  }

  return { summary, proposalCount }
}
