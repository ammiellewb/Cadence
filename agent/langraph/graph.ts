import { StateGraph, MemorySaver, interrupt, Command, START, END } from '@langchain/langgraph'
import Database from 'better-sqlite3'
import type { TraceStep } from '../../src/types'
import { WeekPlanState } from './state'
import { createConstraintNode } from './nodes/constraintNode'
import { createTaskNode } from './nodes/taskNode'
import { createEnergyNode } from './nodes/energyNode'
import { createDraftNode } from './nodes/draftNode'

export { Command }

// Single in-process checkpointer — persists graph state between trigger and resume
export const graphCheckpointer = new MemorySaver()

function humanNode(state: typeof WeekPlanState.State): Partial<typeof WeekPlanState.State> {
  // Pauses graph execution; returns proposals to caller.
  // On resume, `decision` = value passed to Command({ resume: ... }).
  const decision = interrupt({
    proposals: state.proposals,
    summary: state.summary,
    draftRound: state.draftRound,
  }) as 'approved' | 'rejected' | { decision: 'approved' | 'rejected'; reason?: string }

  const status = typeof decision === 'string' ? decision : decision.decision
  const reason = typeof decision === 'object' ? (decision.reason ?? '') : ''

  return {
    approvalStatus: status,
    rejectionReason: reason,
  }
}

function createWriteNode(db: Database.Database, onStep: (s: TraceStep) => void) {
  return function writeNode(state: typeof WeekPlanState.State): Partial<typeof WeekPlanState.State> {
    // Proposals are already written to the DB by the propose_schedule_change tool
    // during the draft node. Here we log completion and could trigger EventKit writes.
    const count = state.proposals.length
    const msg = count > 0
      ? `Queued ${count} change proposal${count !== 1 ? 's' : ''} for review`
      : 'No proposals to apply'

    const step: TraceStep = {
      type: 'text',
      summary: msg,
      status: 'done',
      timestamp: Date.now(),
      stepNumber: 99,
    }
    onStep(step)

    return {
      summary: state.summary,
      traceSteps: [step],
    }
  }
}

function routeAfterHuman(state: typeof WeekPlanState.State): string {
  if (state.approvalStatus === 'approved') return 'write'
  // Cap re-drafts at 2 to prevent infinite loops
  if ((state.draftRound ?? 0) >= 3) return 'write'
  return 'draft'
}

export function createWeekPlanGraph(
  db: Database.Database,
  apiKey: string,
  onStep: (s: TraceStep) => void,
) {
  return new StateGraph(WeekPlanState)
    .addNode('constraint', createConstraintNode(onStep))
    .addNode('task',       createTaskNode(onStep))
    .addNode('energy',     createEnergyNode(db, onStep))
    .addNode('draft',      createDraftNode(db, apiKey, onStep))
    .addNode('human',      humanNode)
    .addNode('write',      createWriteNode(db, onStep))
    .addEdge(START,        'constraint')
    .addEdge('constraint', 'task')
    .addEdge('task',       'energy')
    .addEdge('energy',     'draft')
    .addEdge('draft',      'human')
    .addConditionalEdges('human', routeAfterHuman)
    .addEdge('write',      END)
    .compile({ checkpointer: graphCheckpointer })
}
