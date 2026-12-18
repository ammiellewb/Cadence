import { useState, useEffect, useCallback } from 'react'
import { CalEvent, WeeklyAnalysis } from '../types'
import { getBridge } from '../bridge'

export function useWeekData(weekKey: string) {
  const [events, setEvents] = useState<CalEvent[]>([])
  const [analysis, setAnalysis] = useState<WeeklyAnalysis | null>(null)
  const [loading, setLoading] = useState(true)
  const [generating, setGenerating] = useState(false)
  const [generateError, setGenerateError] = useState<string | null>(null)

  useEffect(() => {
    setLoading(true)
    setGenerateError(null)
    const bridge = getBridge()
    Promise.all([
      bridge.getWeekEvents(weekKey),
      bridge.getWeekAnalysis(weekKey)
    ]).then(([evs, ana]: [any[], WeeklyAnalysis | null]) => {
      // Deserialize dates that come as ISO strings over IPC
      const parsed: CalEvent[] = (evs || []).map((e: any) => ({
        ...e,
        start: new Date(e.start),
        end: new Date(e.end)
      }))
      setEvents(parsed)
      setAnalysis(ana)
      setLoading(false)
    }).catch(err => {
      console.error('[useWeekData] Error fetching week data:', err)
      setLoading(false)
    })
  }, [weekKey])

  // Analysis for a past week is only produced when asked for: it costs API calls.
  const generate = useCallback(async () => {
    setGenerating(true)
    setGenerateError(null)
    const requested = weekKey
    const result = await getBridge().generateWeekAnalysis(requested)
    setGenerating(false)
    if (result.success && result.analysis) setAnalysis(result.analysis)
    else setGenerateError(result.error ?? 'Could not generate the analysis')
  }, [weekKey])

  return { events, analysis, loading, generate, generating, generateError }
}
