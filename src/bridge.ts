// Returns window.cadence if running inside Electron, otherwise a no-op stub
// so the app doesn't crash when opened directly in a browser.

interface CadenceBridge {
  getWeekEvents: (weekKey: string) => Promise<any[]>
  getWeekAnalysis: (weekKey: string) => Promise<any | null>
  triggerSync: () => Promise<void>
  importIcs: (filePath: string) => Promise<{ success: boolean; count: number }>
  onSyncStatus: (cb: (status: any) => void) => void
}

const stub: CadenceBridge = {
  getWeekEvents: async () => [],
  getWeekAnalysis: async () => null,
  triggerSync: async () => {},
  importIcs: async () => ({ success: false, count: 0 }),
  onSyncStatus: () => {}
}

export function getBridge(): CadenceBridge {
  return (window as any).cadence ?? stub
}
