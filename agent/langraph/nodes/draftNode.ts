import { generateText, stepCountIs } from 'ai'
import { createOpenAI } from '@ai-sdk/openai'
import Database from 'better-sqlite3'
import { createTools } from '../../tools'
import type { TraceStep } from '../../../src/types'
import { ProposedChangeSchema, type ProposedChange } from '../../schemas'
import { WeekPlanState } from '../state'

function formatTraceStep(step: any, stepIndex: number): TraceStep[] {
  const out: TraceStep[] = []
  const now = Date.now()

  for (const tc of step.toolCalls ?? []) {
    out.push({
      type: 'tool_call',
      toolName: tc.toolName,
      summary: `Calling ${tc.toolName}`,
      status: 'done',
      timestamp: now,
      stepNumber: stepIndex,
    })
  }

  for (const tr of step.toolResults ?? []) {
    const r = tr.result as any
    let summary = `${tr.toolName}: `
    if (r?.error)             summary += `error — ${r.error}`
    else if (r?.count !== undefined)         summary += `${r.count} events`
    else if (r?.totalSwitches !== undefined) summary += `${r.totalSwitches} context switches`
    else if (r?.breakdown) {
      const top = Object.entries(r.breakdown as Record<string, number>)
        .sort((a, b) => b[1] - a[1]).slice(0, 2)
        .map(([cat, pct]) => `${cat} ${pct}%`).join(', ')
      summary += top || 'no data'
    }
    else if (r?.rate !== undefined) summary += `deep work rate ${r.rate}%`
    else if (r?.queued)             summary += `proposal queued`
    else if (r?.notice)             summary += r.notice
    else                            summary += 'done'

    out.push({
      type: 'tool_result',
      toolName: tr.toolName,
      summary,
      status: r?.error ? 'error' : 'done',
      timestamp: now,
      stepNumber: stepIndex,
    })
  }

  if (step.text?.trim()) {
    out.push({
      type: 'text',
      summary: step.text.slice(0, 120) + (step.text.length > 120 ? '…' : ''),
      status: 'done',
      timestamp: now,
      stepNumber: stepIndex,
    })
  }

  return out
}

function buildSystemPrompt(state: typeof WeekPlanState.State): string {
  const constraintBlock = state.constraints.length > 0
    ? `\nConstraints (do NOT propose moving these):\n${state.constraints.map(c => `• ${c}`).join('\n')}\n`
    : ''

  const energyBlock = state.energyProfile
    ? `\nEnergy profile (last 8 weeks):\n• High-focus days: ${state.energyProfile.highFocusDays.join(', ')}\n• Low-focus days: ${state.energyProfile.lowFocusDays.join(', ')}\n• Avg deep work: ${state.energyProfile.avgDeepWorkMinutesPerDay}min/day\n`
    : ''

  const redraftBlock = state.draftRound > 0
    ? `\nThis is draft round ${state.draftRound + 1}. The previous plan was rejected.\nReason: ${state.rejectionReason || 'No specific reason given — try a different restructuring approach.'}\nAdjust your proposals accordingly.\n`
    : ''

  return `You are Cadence, an intelligent calendar assistant. You help users understand and restructure their weekly schedule.
${constraintBlock}${energyBlock}${redraftBlock}
Your job:
1. Query the calendar to understand what's scheduled this week
2. Check context switching patterns (high-switch days = cognitive overhead)
3. Get the category breakdown to see where time is going
4. Check historical deep work rates to understand focus trends
5. Propose concrete changes: consolidate fragmented meetings, protect focus blocks, flag overloaded days

Rules:
- Always query calendar data before proposing changes
- Respect the constraints listed above — never propose moving them
- Prefer scheduling deep work on identified high-focus days
- Use propose_schedule_change once per concrete suggestion
- Proposals queue for human approval — you never write directly to the calendar
- Be specific: reference actual event titles and times
- End with a concise 2-3 sentence summary of what you found and proposed`
}

export function createDraftNode(
  db: Database.Database,
  apiKey: string,
  onStep: (s: TraceStep) => void,
) {
  return async function draftNode(
    state: typeof WeekPlanState.State,
  ): Promise<Partial<typeof WeekPlanState.State>> {
    const openai = createOpenAI({ apiKey })
    const tools = createTools(db)
    let stepIndex = 10  // offset so draft steps appear after constraint/task/energy steps

    const { text, steps } = await generateText({
      model: openai('gpt-4.1-mini'),
      tools,
      stopWhen: stepCountIs(12),
      system: buildSystemPrompt(state),
      prompt: `Plan the week of ${state.weekKey}. Query my calendar, check context switching, review category breakdown and deep work history, then propose a restructured schedule.`,
      onStepFinish: async (step) => {
        const formatted = formatTraceStep(step, stepIndex++)
        for (const s of formatted) onStep(s)
      },
    })

    // Extract proposals from tool calls
    const proposals: ProposedChange[] = []
    for (const step of steps) {
      for (const call of step.toolCalls ?? []) {
        if (call.toolName === 'propose_schedule_change') {
          try {
            const input = (call as any).args ?? (call as any).input
            proposals.push(ProposedChangeSchema.parse(input))
          } catch {
            // Invalid shape — skip
          }
        }
      }
    }

    // Parse summary from final text
    let summary = 'Week planning complete.'
    const jsonMatch = text.match(/\{[\s\S]*"summary"\s*:\s*"([^"]+)"/)
    if (jsonMatch?.[1]) {
      summary = jsonMatch[1]
    } else if (text.trim()) {
      summary = text.trim().slice(0, 300)
    }

    return {
      proposals,
      summary,
      draftRound: (state.draftRound ?? 0) + 1,
    }
  }
}
