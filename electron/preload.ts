import { contextBridge, ipcRenderer } from 'electron'

contextBridge.exposeInMainWorld('cadence', {
  getWeekEvents:   (weekKey: string) => ipcRenderer.invoke('get-week-events', weekKey),
  getWeekAnalysis: (weekKey: string) => ipcRenderer.invoke('get-week-analysis', weekKey),
  triggerSync:     ()                => ipcRenderer.invoke('trigger-sync'),
  importIcs:       (filePath: string) => ipcRenderer.invoke('import-ics', filePath),
  correctCategory: (eventId: string, category: string) => ipcRenderer.invoke('correct-category', eventId, category),
  onSyncStatus:    (cb: Function)    => ipcRenderer.on('sync-status', (_, v) => cb(v)),
})
