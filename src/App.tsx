import React, { useEffect, useState } from 'react'
import { currentWeekKey, shiftWeekKey } from './weekKeys'
import { Sidebar } from './components/Sidebar'
import { WeeklyView } from './views/WeeklyView'
import { ThematicDays } from './views/ThematicDays'
import { Insights } from './views/Insights'
import { CheckIn } from './views/CheckIn'
import { Settings } from './views/Settings'
import { CategoriesProvider } from './CategoriesContext'
import { useSync } from './hooks/useSync'

type View = 'weekly' | 'checkin' | 'themes' | 'insights' | 'settings'

// Keystrokes aimed at a form control should not also flip the week.
function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  const tag = target.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable
}

export default function App() {
  const [currentView, setCurrentView] = useState<View>('weekly')
  const [weekKey, setWeekKey] = useState<string>(currentWeekKey)
  const { syncStatus, triggerSync } = useSync()

  // ← / → step one week back / forward from any view.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return
      if (isTypingTarget(e.target)) return
      if (e.key === 'ArrowLeft') {
        e.preventDefault()
        setWeekKey(k => shiftWeekKey(k, -1))
      } else if (e.key === 'ArrowRight') {
        e.preventDefault()
        setWeekKey(k => shiftWeekKey(k, 1))
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  const renderView = () => {
    switch (currentView) {
      case 'weekly':
        return <WeeklyView weekKey={weekKey} />
      case 'checkin':
        return <CheckIn weekKey={weekKey} onOpenSettings={() => setCurrentView('settings')} />
      case 'themes':
        return <ThematicDays weekKey={weekKey} />
      case 'insights':
        return <Insights weekKey={weekKey} />
      case 'settings':
        return <Settings />
    }
  }

  return (
    <CategoriesProvider>
    <div style={styles.app}>
      <Sidebar
        currentView={currentView}
        onViewChange={setCurrentView}
        weekKey={weekKey}
        onWeekChange={setWeekKey}
        syncStatus={syncStatus}
        onSync={triggerSync}
      />
      <main style={styles.main}>
        {renderView()}
      </main>
    </div>
    </CategoriesProvider>
  )
}

const styles: Record<string, React.CSSProperties> = {
  app: {
    display: 'flex',
    height: '100vh',
    width: '100vw',
    overflow: 'hidden',
    background: 'var(--color-bg)'
  },
  main: {
    flex: 1,
    overflow: 'hidden',
    display: 'flex',
    flexDirection: 'column'
  }
}
