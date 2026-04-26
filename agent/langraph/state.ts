import { Annotation } from '@langchain/langgraph'
import type { CalEvent, TraceStep } from '../../src/types'
import type { ProposedChange } from '../schemas'

export interface EnergyProfile {
  highFocusDays: string[]
  lowFocusDays: string[]
  avgDeepWorkMinutesPerDay: number
  avgContextSwitchesPerDay: number
}

export const WeekPlanState = Annotation.Root({
  weekKey: Annotation<string>({ reducer: (_, b) => b, default: () => '' }),

  events: Annotation<CalEvent[]>({ reducer: (_, b) => b, default: () => [] }),

  constraints: Annotation<string[]>({ reducer: (_, b) => b ?? [], default: () => [] }),

  openTasks: Annotation<any[]>({ reducer: (_, b) => b ?? [], default: () => [] }),

  energyProfile: Annotation<EnergyProfile | null>({
    reducer: (_, b) => (b !== undefined ? b : null),
    default: () => null,
  }),

  // Replace semantics: each draft round replaces previous proposals
  proposals: Annotation<ProposedChange[]>({ reducer: (_, b) => b ?? [], default: () => [] }),

  summary: Annotation<string>({ reducer: (_, b) => b ?? '', default: () => '' }),

  approvalStatus: Annotation<'pending' | 'approved' | 'rejected' | null>({
    reducer: (_, b) => (b !== undefined ? b : null),
    default: () => null,
  }),

  // Append semantics: trace accumulates across all nodes
  traceSteps: Annotation<TraceStep[]>({
    reducer: (a, b) => [...(a ?? []), ...(b ?? [])],
    default: () => [],
  }),

  draftRound: Annotation<number>({ reducer: (_, b) => b ?? 0, default: () => 0 }),

  rejectionReason: Annotation<string>({ reducer: (_, b) => b ?? '', default: () => '' }),
})
