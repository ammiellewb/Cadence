import Anthropic from '@anthropic-ai/sdk'
import { betaZodTool } from '@anthropic-ai/sdk/helpers/beta/zod'
import Database from 'better-sqlite3'
import type { z } from 'zod'
import { createTools, type ToolDef } from '../../tools'
import type { TraceStep } from '../../../src/types'
import { ProposedChangeSchema, type ProposedChange } from '../../schemas'
import { WeekPlanState } from '../state'
import { describeHabitsForPlanner } from '../../../electron/habits'
import { getIntentions } from '../../../electron/db'

const PLANNER_MODEL = 'claude-opus-5-5'
// Each iteration is one model turn; the brief asks for 4 queries plus proposals.
const MAX_ITERATIONS = 12

function summarizeToolResult(toolName: string, r: any): string {
  let summary = `${toolName}: `
  if (r?.error)                            summary += `error — ${r.error}`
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
  return summary
}

function buildSystemPrompt(state: typeof WeekPlanState.State, intentions: string[], habits: string): string {
  const constraintBlock = state.constraints.length > 0
    ? `\nConstraints (do NOT propose moving these):\n${state.constraints.map(c => `• ${c}`).join('\n')}\n`
    : ''

  const energyBlock = state.energyProfile
    ? `\nEnergy profile (last 8 weeks):\n• High-focus days: ${state.energyProfile.highFocusDays.join(', ')}\n• Low-focus days: ${state.energyProfile.lowFocusDays.join(', ')}\n• Avg deep work: ${state.energyProfile.avgDeepWorkMinutesPerDay}min/day\n`
    : ''

  const intentionsBlock = intentions.length > 0
    ? `\nThe user's intentions for this week (set at their weekly check-in):\n${intentions.map(i => `• ${i}`).join('\n')}\n`
    : ''

  const habitsBlock = habits ? `\n${habits}\n` : ''

  const redraftBlock = state.draftRound > 0
    ? `\nThis is draft round ${state.draftRound + 1}. The previous plan was rejected.\nReason: ${state.rejectionReason || 'No specific reason given — try a different restructuring approach.'}\nAdjust your proposals accordingly.\n`
    : ''

  return `You are Cadence, an intelligent calendar assistant. You help users understand and restructure their weekly schedule.
${constraintBlock}${energyBlock}${intentionsBlock}${habitsBlock}${redraftBlock}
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
- When habits are listed above, protect the blocks already planned for a habit that is behind its goal, and flag any that sit outside the times the habit has usually happened
- Never propose moving a habit block onto a day that already has one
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
    const client = new Anthropic({ apiKey })
    let stepIndex = 10  // offset so draft steps appear after constraint/task/energy steps
    const proposals: ProposedChange[] = []

    // Wrap each tool so its result lands in the trace as soon as it runs.
    const defs = createTools(db) as Record<string, ToolDef<z.ZodType<any>>>
    const tools = Object.entries(defs).map(([name, def]) =>
      betaZodTool({
        name,
        description: def.description,
        inputSchema: def.inputSchema,
        run: async (input) => {
          const result = await def.execute(input)
          onStep({
            type: 'tool_result',
            toolName: name,
            summary: summarizeToolResult(name, result),
            status: (result as any)?.error ? 'error' : 'done',
            timestamp: Date.now(),
            stepNumber: stepIndex,
          })
          return JSON.stringify(result)
        },
      }),
    )

    const intentionsFor = (weekKey: string): string[] => getIntentions(db, weekKey)?.intentions ?? []
    let habitContext = ''
    try {
      habitContext = describeHabitsForPlanner(db, state.weekKey, intentionsFor)
    } catch (err) {
      console.error('[draftNode] habit context unavailable:', err)
    }

    const runner = client.beta.messages.toolRunner({
      model: PLANNER_MODEL,
      max_tokens: 8192,
      max_iterations: MAX_ITERATIONS,
      output_config: { effort: 'medium' },
      tools,
      system: buildSystemPrompt(state, intentionsFor(state.weekKey), habitContext),
      messages: [{
        role: 'user',
        content: `Plan the week of ${state.weekKey}. Query my calendar, check context switching, review category breakdown and deep work history, then propose a restructured schedule.`,
      }],
    })

    // Each iteration yields the assistant turn before its tools run.
    let finalText = ''
    for await (const message of runner) {
      const idx = stepIndex++
      if (message.stop_reason === 'refusal') {
        throw new Error(`Claude declined to plan: ${message.stop_details?.explanation ?? 'no explanation'}`)
      }
      for (const block of message.content) {
        if (block.type === 'tool_use') {
          onStep({
            type: 'tool_call',
            toolName: block.name,
            summary: `Calling ${block.name}`,
            status: 'done',
            timestamp: Date.now(),
            stepNumber: idx,
          })
          if (block.name === 'propose_schedule_change') {
            const parsed = ProposedChangeSchema.safeParse(block.input)
            if (parsed.success) proposals.push(parsed.data)
          }
        } else if (block.type === 'text' && block.text.trim()) {
          finalText = block.text
          onStep({
            type: 'text',
            summary: block.text.slice(0, 120) + (block.text.length > 120 ? '…' : ''),
            status: 'done',
            timestamp: Date.now(),
            stepNumber: idx,
          })
        }
      }
    }

    // Parse summary from final text
    let summary = 'Week planning complete.'
    const jsonMatch = finalText.match(/\{[\s\S]*"summary"\s*:\s*"([^"]+)"/)
    if (jsonMatch?.[1]) {
      summary = jsonMatch[1]
    } else if (finalText.trim()) {
      summary = finalText.trim().slice(0, 300)
    }

    return {
      proposals,
      summary,
      draftRound: (state.draftRound ?? 0) + 1,
    }
  }
}
