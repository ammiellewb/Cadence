import { contextBridge, ipcRenderer } from 'electron'

contextBridge.exposeInMainWorld('cadence', {
  getWeekEvents:          (weekKey: string) => ipcRenderer.invoke('get-week-events', weekKey),
  getWeekAnalysis:        (weekKey: string) => ipcRenderer.invoke('get-week-analysis', weekKey),
  getHistoricalBreakdowns:(count: number)   => ipcRenderer.invoke('get-historical-breakdowns', count),
  getAllHistoricalBreakdowns: ()            => ipcRenderer.invoke('get-all-historical-breakdowns'),
  getIntentions:          (weekKey: string) => ipcRenderer.invoke('get-intentions', weekKey),
  saveIntentions:         (weekKey: string, intentions: string[]) => ipcRenderer.invoke('save-intentions', weekKey, intentions),
  getApiKey:              () => ipcRenderer.invoke('get-api-key'),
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
  onSyncStatus:           (cb: Function)    => ipcRenderer.on('sync-status', (_, v) => cb(v)),
})
