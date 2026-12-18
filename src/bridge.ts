// Returns window.cadence if running inside Electron, otherwise a no-op stub
// so the app doesn't crash when opened directly in a browser.

import type { Habit, Term, WeeklyCheckin } from './types'

export interface BridgeCategory {
  name: string
  color: string
  is_default: boolean
  sort_order: number
}

interface CadenceBridge {
  getWeekEvents: (weekKey: string) => Promise<any[]>
  getWeekAnalysis: (weekKey: string) => Promise<any | null>
  generateWeekAnalysis: (weekKey: string) => Promise<{ success: boolean; analysis?: any; error?: string }>
  getHistoricalBreakdowns: (count: number) => Promise<any[]>
  getAllHistoricalBreakdowns: () => Promise<any[]>
  getIntentions: (weekKey: string) => Promise<{ intentions: string[]; updatedAt: number } | null>
  saveIntentions: (weekKey: string, intentions: string[]) => Promise<{ success: boolean }>
  getTerms: () => Promise<Term[]>
  saveTerm: (term: Omit<Term, 'id'> & { id?: number }) => Promise<{ success: boolean; term?: Term; error?: string }>
  deleteTerm: (id: number) => Promise<{ success: boolean; error?: string }>
  getHabits: () => Promise<Habit[]>
  saveHabit: (habit: Omit<Habit, 'id'> & { id?: number }) => Promise<{ success: boolean; id?: number; error?: string }>
  deleteHabit: (id: number) => Promise<{ success: boolean; error?: string }>
  getCheckin: (weekKey: string) => Promise<WeeklyCheckin | null>
  saveCheckin: (weekKey: string, notes: Record<number, string>, reflection: string, nextWeekKey: string, nextIntentions: string[]) => Promise<{ success: boolean; error?: string }>
  getApiKey: () => Promise<{ configured: boolean; masked: string }>
  getAiStatus: () => Promise<{ lastError: string | null }>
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
  triggerWeekPlan: (weekKey: string) => Promise<{ success: boolean; summary?: string; error?: string }>
  getProposals: () => Promise<any[]>
  approveProposal: (proposalId: string) => Promise<{ success: boolean }>
  rejectProposal: (proposalId: string) => Promise<{ success: boolean }>
  resumeWeekPlan: (decision: 'approved' | 'rejected', reason?: string) => Promise<{ success: boolean }>
  onSyncStatus: (cb: (status: any) => void) => (() => void) | void
  onAgentStep: (cb: (step: any) => void) => (() => void) | void
  onAgentDone: (cb: (result: any) => void) => (() => void) | void
  onAgentInterrupted: (cb: (data: { proposals: any[]; summary: string; draftRound: number }) => void) => (() => void) | void
}

const stub: CadenceBridge = {
  getWeekEvents: async () => [],
  getWeekAnalysis: async () => null,
  generateWeekAnalysis: async () => ({ success: false }),
  getHistoricalBreakdowns: async () => [],
  getAllHistoricalBreakdowns: async () => [],
  getIntentions: async () => null,
  saveIntentions: async () => ({ success: false }),
  getTerms: async () => [],
  saveTerm: async () => ({ success: false }),
  deleteTerm: async () => ({ success: false }),
  getHabits: async () => [],
  saveHabit: async () => ({ success: false }),
  deleteHabit: async () => ({ success: false }),
  getCheckin: async () => null,
  saveCheckin: async () => ({ success: false }),
  getApiKey: async () => ({ configured: false, masked: '' }),
  getAiStatus: async () => ({ lastError: null }),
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
  triggerWeekPlan: async () => ({ success: false }),
  getProposals: async () => [],
  approveProposal: async () => ({ success: false }),
  rejectProposal: async () => ({ success: false }),
  resumeWeekPlan: async () => ({ success: false }),
  onSyncStatus: () => {},
  onAgentStep: () => {},
  onAgentDone: () => {},
  onAgentInterrupted: () => {},
}

export function getBridge(): CadenceBridge {
  return (window as any).cadence ?? stub
}
