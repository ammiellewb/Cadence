// Returns window.cadence if running inside Electron, otherwise a no-op stub
// so the app doesn't crash when opened directly in a browser.

export interface BridgeCategory {
  name: string
  color: string
  is_default: boolean
  sort_order: number
}

interface CadenceBridge {
  getWeekEvents: (weekKey: string) => Promise<any[]>
  getWeekAnalysis: (weekKey: string) => Promise<any | null>
  getHistoricalBreakdowns: (count: number) => Promise<any[]>
  getAllHistoricalBreakdowns: () => Promise<any[]>
  getIntentions: (weekKey: string) => Promise<{ intentions: string[]; updatedAt: number } | null>
  saveIntentions: (weekKey: string, intentions: string[]) => Promise<{ success: boolean }>
  getApiKey: () => Promise<{ configured: boolean; masked: string }>
  saveApiKey: (key: string) => Promise<{ success: boolean }>
  getCacheEntries: () => Promise<any[]>
  updateCacheEntry: (normalizedTitle: string, newCategory: string) => Promise<{ success: boolean }>
  deleteCacheEntry: (normalizedTitle: string) => Promise<{ success: boolean }>
  getCategories: () => Promise<BridgeCategory[]>
  addCategory: (name: string, color: string) => Promise<{ success: boolean }>
  updateCategoryName: (oldName: string, newName: string) => Promise<{ success: boolean }>
  updateCategoryColor: (name: string, color: string) => Promise<{ success: boolean }>
  deleteCategory: (name: string) => Promise<{ success: boolean }>
  triggerSync: () => Promise<void>
  importIcs: (filePath: string) => Promise<{ success: boolean; count: number }>
  correctCategory: (eventId: string, category: string) => Promise<{ success: boolean }>
  onSyncStatus: (cb: (status: any) => void) => void
}

const stub: CadenceBridge = {
  getWeekEvents: async () => [],
  getWeekAnalysis: async () => null,
  getHistoricalBreakdowns: async () => [],
  getAllHistoricalBreakdowns: async () => [],
  getIntentions: async () => null,
  saveIntentions: async () => ({ success: false }),
  getApiKey: async () => ({ configured: false, masked: '' }),
  saveApiKey: async () => ({ success: false }),
  getCacheEntries: async () => [],
  updateCacheEntry: async () => ({ success: false }),
  deleteCacheEntry: async () => ({ success: false }),
  getCategories: async () => [],
  addCategory: async () => ({ success: false }),
  updateCategoryName: async () => ({ success: false }),
  updateCategoryColor: async () => ({ success: false }),
  deleteCategory: async () => ({ success: false }),
  triggerSync: async () => {},
  importIcs: async () => ({ success: false, count: 0 }),
  correctCategory: async () => ({ success: false }),
  onSyncStatus: () => {}
}

export function getBridge(): CadenceBridge {
  return (window as any).cadence ?? stub
}
