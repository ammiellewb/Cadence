import { useState, useEffect } from 'react'
import { CalEvent, WeeklyAnalysis } from '../types'
import { getBridge } from '../bridge'

export function useWeekData(weekKey: string) {
  const [events, setEvents] = useState<CalEvent[]>([])
  const [analysis, setAnalysis] = useState<WeeklyAnalysis | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    setLoading(true)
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

  return { events, analysis, loading }
}
