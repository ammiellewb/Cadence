import { useEffect, useState } from 'react'
import { getBridge } from '../bridge'
import { TraceStep, WeekPlanProposal } from '../types'

type AgentStatus = 'idle' | 'running' | 'interrupted' | 'done' | 'error'

interface AgentStreamSnapshot {
  steps: TraceStep[]
  status: AgentStatus
  summary: string
  error: string
  proposals: WeekPlanProposal[]
  draftRound: number
}

const initialSnapshot: AgentStreamSnapshot = {
  steps: [],
  status: 'idle',
  summary: '',
  error: '',
  proposals: [],
  draftRound: 0,
}

let snapshot: AgentStreamSnapshot = initialSnapshot
let listenersInitialized = false
const subscribers = new Set<(next: AgentStreamSnapshot) => void>()

function emit(patch: Partial<AgentStreamSnapshot>) {
  snapshot = { ...snapshot, ...patch }
  subscribers.forEach(listener => listener(snapshot))
}

function replace(next: AgentStreamSnapshot) {
  snapshot = next
  subscribers.forEach(listener => listener(snapshot))
}

function ensureAgentListeners() {
  if (listenersInitialized) return
  listenersInitialized = true

  const bridge = getBridge()

  bridge.onAgentStep((step: TraceStep) => {
    emit({
      steps: [...snapshot.steps, step],
      status: 'running',
    })
  })

  bridge.onAgentInterrupted((payload: { proposals?: WeekPlanProposal[]; summary?: string; draftRound?: number }) => {
    emit({
      status: 'interrupted',
      summary: payload?.summary ?? 'Draft ready for review.',
      proposals: payload?.proposals ?? [],
      draftRound: payload?.draftRound ?? 0,
    })
  })

  bridge.onAgentDone((payload: { summary?: string; error?: string }) => {
    if (payload?.error) {
      emit({
        status: 'error',
        error: payload.error,
      })
      return
    }

    emit({
      status: 'done',
      summary: payload?.summary ?? 'Week planning complete.',
      error: '',
    })
  })
}

export function useAgentStream(weekKey: string) {
  const [state, setState] = useState<AgentStreamSnapshot>(snapshot)

  useEffect(() => {
    ensureAgentListeners()
    subscribers.add(setState)
    setState(snapshot)

    return () => {
      subscribers.delete(setState)
    }
  }, [])

  useEffect(() => {
    if (snapshot.proposals.length > 0 || snapshot.status === 'running' || snapshot.status === 'interrupted') return

    let cancelled = false
    getBridge().getProposals().then((loaded: WeekPlanProposal[]) => {
      if (cancelled || loaded.length === 0) return
      emit({ proposals: loaded })
    })

    return () => {
      cancelled = true
    }
  }, [weekKey])

  async function trigger() {
    replace({
      steps: [],
      status: 'running',
      summary: '',
      error: '',
      proposals: [],
      draftRound: 0,
    })

    const result = await getBridge().triggerWeekPlan(weekKey)
    if (!result.success && result.error) {
      emit({
        status: 'error',
        error: result.error,
      })
    }
  }

  async function resume(decision: 'approved' | 'rejected', reason?: string) {
    emit({
      status: 'running',
      error: '',
    })

    const result = await getBridge().resumeWeekPlan(decision, reason)
    if (!result.success) {
      emit({
        status: 'error',
        error: 'Failed to resume planner',
      })
    }
  }

  return {
    steps: state.steps,
    status: state.status,
    summary: state.summary,
    error: state.error,
    proposals: state.proposals,
    draftRound: state.draftRound,
    trigger,
    resume,
  }
}
