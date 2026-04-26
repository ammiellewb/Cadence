import React, { useState } from 'react'
import { getISOWeek, getISOWeekYear } from 'date-fns'
import { Sidebar } from './components/Sidebar'
import { WeeklyView } from './views/WeeklyView'
import { ThematicDays } from './views/ThematicDays'
import { Insights } from './views/Insights'
import { Settings } from './views/Settings'
import { AgentTrace } from './views/AgentTrace'
import { CategoriesProvider } from './CategoriesContext'
import { useSync } from './hooks/useSync'

type View = 'weekly' | 'themes' | 'insights' | 'agent' | 'settings'

function getCurrentWeekKey(): string {
  const now = new Date()
  const week = getISOWeek(now)
  const year = getISOWeekYear(now)
  return `${year}-W${String(week).padStart(2, '0')}`
}

export default function App() {
  const [currentView, setCurrentView] = useState<View>('weekly')
  const [weekKey, setWeekKey] = useState<string>(getCurrentWeekKey)
  const { syncStatus, triggerSync } = useSync()

  const renderView = () => {
    switch (currentView) {
      case 'weekly':
        return <WeeklyView weekKey={weekKey} />
      case 'themes':
        return <ThematicDays weekKey={weekKey} />
      case 'insights':
        return <Insights weekKey={weekKey} />
      case 'agent':
        return <AgentTrace weekKey={weekKey} />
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
