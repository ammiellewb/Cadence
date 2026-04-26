import type { TraceStep } from '../../../src/types'
import { WeekPlanState } from '../state'

// Stub — no task integrations connected yet (Linear, Notion, Reminders).
// Returns an empty task list and logs a notice so the draft node knows.
export function createTaskNode(onStep: (s: TraceStep) => void) {
  return function taskNode(
    _state: typeof WeekPlanState.State,
  ): Partial<typeof WeekPlanState.State> {
    const step: TraceStep = {
      type: 'text',
      summary: 'No task integrations connected — proceeding with calendar data only',
      status: 'done',
      timestamp: Date.now(),
      stepNumber: 1,
    }
    onStep(step)

    return { openTasks: [], traceSteps: [step] }
  }
}
