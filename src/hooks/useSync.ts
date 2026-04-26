import { useState, useEffect } from 'react'
import { SyncStatus } from '../types'
import { getBridge } from '../bridge'

export function useSync() {
  const [syncStatus, setSyncStatus] = useState<SyncStatus>({ status: 'idle' })

  useEffect(() => {
    const bridge = getBridge()
    const unsubscribe = bridge.onSyncStatus((status: SyncStatus) => {
      setSyncStatus(status)
    })
    bridge.triggerSync()

    return () => {
      if (typeof unsubscribe === 'function') unsubscribe()
    }
  }, [])

  const triggerSync = () => getBridge().triggerSync()

  return { syncStatus, triggerSync }
}
