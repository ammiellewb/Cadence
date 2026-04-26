import type { TraceStep } from '../../../src/types'
import { WeekPlanState } from '../state'

const CONSTRAINT_KEYWORDS = [
  'standup', 'stand-up', 'all-hands', 'all hands', 'interview',
  'external', 'client', 'board', 'ceremony', 'sprint', 'retro',
  'review', 'sync with', 'check-in', 'check in',
]

function formatTime(ts: number): string {
  return new Date(ts).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true })
}

export function createConstraintNode(onStep: (s: TraceStep) => void) {
  return function constraintNode(
    state: typeof WeekPlanState.State,
  ): Partial<typeof WeekPlanState.State> {
    const constraints: string[] = []
    const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

    for (const event of state.events) {
      const title = event.title.toLowerCase()
      const dow = DAY_NAMES[event.start.getDay()]

      if (event.isAllDay) {
        constraints.push(`${event.title} (${dow}, all day) — all-day block, treat as constraint`)
        continue
      }

      const isRecurringKeyword = CONSTRAINT_KEYWORDS.some(kw => title.includes(kw))
      if (isRecurringKeyword) {
        const t = `${formatTime(event.start.getTime())}–${formatTime(event.end.getTime())}`
        constraints.push(`${event.title} (${dow}, ${t}) — likely recurring or external, cannot move`)
      }
    }

    const step: TraceStep = {
      type: 'text',
      summary: constraints.length > 0
        ? `Identified ${constraints.length} constraint${constraints.length !== 1 ? 's' : ''} (unmovable events)`
        : 'No constraints identified — all events are movable',
      status: 'done',
      timestamp: Date.now(),
      stepNumber: 0,
    }
    onStep(step)

    return { constraints, traceSteps: [step] }
  }
}
