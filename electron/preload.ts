import { contextBridge, ipcRenderer } from 'electron'

contextBridge.exposeInMainWorld('cadence', {
  getWeekEvents:          (weekKey: string) => ipcRenderer.invoke('get-week-events', weekKey),
  getWeekAnalysis:        (weekKey: string) => ipcRenderer.invoke('get-week-analysis', weekKey),
  generateWeekAnalysis:   (weekKey: string) => ipcRenderer.invoke('generate-week-analysis', weekKey),
  getHistoricalBreakdowns:(count: number)   => ipcRenderer.invoke('get-historical-breakdowns', count),
  getAllHistoricalBreakdowns: ()            => ipcRenderer.invoke('get-all-historical-breakdowns'),
  getIntentions:          (weekKey: string) => ipcRenderer.invoke('get-intentions', weekKey),
  saveIntentions:         (weekKey: string, intentions: string[]) => ipcRenderer.invoke('save-intentions', weekKey, intentions),
  getTerms:               () => ipcRenderer.invoke('get-terms'),
  saveTerm:               (term: unknown) => ipcRenderer.invoke('save-term', term),
  deleteTerm:             (id: number) => ipcRenderer.invoke('delete-term', id),
  getHabits:              () => ipcRenderer.invoke('get-habits'),
  saveHabit:              (habit: unknown) => ipcRenderer.invoke('save-habit', habit),
  deleteHabit:            (id: number) => ipcRenderer.invoke('delete-habit', id),
  getCheckin:             (weekKey: string) => ipcRenderer.invoke('get-checkin', weekKey),
  saveCheckin:            (weekKey: string, notes: Record<number, string>, reflection: string, nextWeekKey: string, nextIntentions: string[]) =>
                            ipcRenderer.invoke('save-checkin', weekKey, notes, reflection, nextWeekKey, nextIntentions),
  getApiKey:              () => ipcRenderer.invoke('get-api-key'),
  getAiStatus:            () => ipcRenderer.invoke('get-ai-status'),
  saveApiKey:             (key: string) => ipcRenderer.invoke('save-api-key', key),
  getCacheEntries:        () => ipcRenderer.invoke('get-cache-entries'),
  updateCacheEntry:       (normalizedTitle: string, newCategory: string) => ipcRenderer.invoke('update-cache-entry', normalizedTitle, newCategory),
  deleteCacheEntry:       (normalizedTitle: string) => ipcRenderer.invoke('delete-cache-entry', normalizedTitle),
  getCategories:          () => ipcRenderer.invoke('get-categories'),
  addCategory:            (name: string, color: string) => ipcRenderer.invoke('add-category', name, color),
  updateCategoryName:     (oldName: string, newName: string) => ipcRenderer.invoke('update-category-name', oldName, newName),
  updateCategoryColor:    (name: string, color: string) => ipcRenderer.invoke('update-category-color', name, color),
  deleteCategory:         (name: string) => ipcRenderer.invoke('delete-category', name),
  triggerSync:            ()                => ipcRenderer.invoke('trigger-sync'),
  importIcs:              (filePath: string) => ipcRenderer.invoke('import-ics', filePath),
  correctCategory:        (eventId: string, category: string) => ipcRenderer.invoke('correct-category', eventId, category),
  triggerWeekPlan:        (weekKey: string) => ipcRenderer.invoke('trigger-week-plan', weekKey),
  getProposals:           () => ipcRenderer.invoke('get-proposals'),
  approveProposal:        (proposalId: string) => ipcRenderer.invoke('approve-proposal', proposalId),
  rejectProposal:         (proposalId: string) => ipcRenderer.invoke('reject-proposal', proposalId),
  resumeWeekPlan:         (decision: 'approved' | 'rejected', reason?: string) =>
                            ipcRenderer.invoke('resume-week-plan', decision, reason),
  onSyncStatus:           (cb: Function)    => {
    const listener = (_: unknown, v: unknown) => cb(v)
    ipcRenderer.on('sync-status', listener)
    return () => ipcRenderer.removeListener('sync-status', listener)
  },
  onAgentStep:            (cb: Function)    => {
    const listener = (_: unknown, v: unknown) => cb(v)
    ipcRenderer.on('agent-step', listener)
    return () => ipcRenderer.removeListener('agent-step', listener)
  },
  onAgentDone:            (cb: Function)    => {
    const listener = (_: unknown, v: unknown) => cb(v)
    ipcRenderer.on('agent-done', listener)
    return () => ipcRenderer.removeListener('agent-done', listener)
  },
  onAgentInterrupted:     (cb: Function)    => {
    const listener = (_: unknown, v: unknown) => cb(v)
    ipcRenderer.on('agent-interrupted', listener)
    return () => ipcRenderer.removeListener('agent-interrupted', listener)
  },
})
