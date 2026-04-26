import React from 'react'
import { getISOWeek, getISOWeekYear, addWeeks, subWeeks, startOfISOWeek, endOfISOWeek, format } from 'date-fns'
import { SyncStatus } from '../types'

interface SidebarProps {
  currentView: 'weekly' | 'themes' | 'insights' | 'agent' | 'settings'
  onViewChange: (view: 'weekly' | 'themes' | 'insights' | 'agent' | 'settings') => void
  weekKey: string
  onWeekChange: (weekKey: string) => void
  syncStatus: SyncStatus
  onSync: () => void
}

function weekKeyToDate(weekKey: string): Date {
  // Parse 'YYYY-WNN' format
  const match = weekKey.match(/^(\d{4})-W(\d{2})$/)
  if (!match) return new Date()
  const year = parseInt(match[1], 10)
  const week = parseInt(match[2], 10)

  // Get Jan 4 of the year (always in week 1), then add weeks
  const jan4 = new Date(year, 0, 4)
  const startOfWeek1 = startOfISOWeek(jan4)
  return addWeeks(startOfWeek1, week - 1)
}

function dateToWeekKey(date: Date): string {
  const week = getISOWeek(date)
  const year = getISOWeekYear(date)
  return `${year}-W${String(week).padStart(2, '0')}`
}

function formatWeekLabel(weekKey: string): string {
  const date = weekKeyToDate(weekKey)
  const start = startOfISOWeek(date)
  const end = endOfISOWeek(date)
  return `${format(start, 'MMM d')} – ${format(end, 'MMM d, yyyy')}`
}

export function Sidebar({
  currentView,
  onViewChange,
  weekKey,
  onWeekChange,
  syncStatus,
  onSync
}: SidebarProps) {
  const goToPrevWeek = () => {
    const date = weekKeyToDate(weekKey)
    onWeekChange(dateToWeekKey(subWeeks(date, 1)))
  }

  const goToNextWeek = () => {
    const date = weekKeyToDate(weekKey)
    onWeekChange(dateToWeekKey(addWeeks(date, 1)))
  }

  const goToCurrentWeek = () => {
    onWeekChange(dateToWeekKey(new Date()))
  }

  const isCurrentWeek = weekKey === dateToWeekKey(new Date())

  const navItems: Array<{ id: 'weekly' | 'themes' | 'insights' | 'agent'; label: string; icon: string }> = [
    { id: 'weekly', label: 'Weekly Breakdown', icon: '▦' },
    { id: 'themes', label: 'Thematic Days', icon: '◈' },
    { id: 'insights', label: 'Insights', icon: '◎' },
    { id: 'agent', label: 'Week Planner', icon: '◆' },
  ]

  const syncLabel = (() => {
    switch (syncStatus.status) {
      case 'idle': return 'Sync'
      case 'syncing': return 'Syncing…'
      case 'done': return `Synced (${syncStatus.eventsImported} events)`
      case 'error': return 'Sync Error'
    }
  })()

  const syncColor = syncStatus.status === 'error' ? '#ff4d4f'
    : syncStatus.status === 'done' ? '#52c41a'
    : syncStatus.status === 'syncing' ? '#fa8c16'
    : '#888'

  return (
    <aside style={styles.sidebar}>
      {/* App title */}
      <div style={styles.title}>
        <span style={styles.titleDot}>🗓️</span> Cadence
      </div>

      {/* Week picker */}
      <div style={styles.weekPicker}>
        <div style={styles.weekPickerRow}>
          <button style={styles.weekNavBtn} onClick={goToPrevWeek} title="Previous week">‹</button>
          <button style={styles.weekLabel} onClick={goToCurrentWeek} title="Go to current week">
            {formatWeekLabel(weekKey)}
          </button>
          <button style={styles.weekNavBtn} onClick={goToNextWeek} title="Next week">›</button>
        </div>
        <button
          style={{
            ...styles.todayBtn,
            ...(isCurrentWeek ? styles.todayBtnDisabled : {})
          }}
          onClick={goToCurrentWeek}
          disabled={isCurrentWeek}
          title="Return to this week"
        >
          Today
        </button>
      </div>

      {/* Nav */}
      <nav style={styles.nav}>
        {navItems.map(item => (
          <button
            key={item.id}
            style={{
              ...styles.navItem,
              ...(currentView === item.id ? styles.navItemActive : {})
            }}
            onClick={() => onViewChange(item.id)}
          >
            <span style={styles.navIcon}>{item.icon}</span>
            {item.label}
          </button>
        ))}
      </nav>

      {/* Spacer */}
      <div style={{ flex: 1 }} />

      {/* Settings */}
      <button
        style={{
          ...styles.navItem,
          ...(currentView === 'settings' ? styles.navItemActive : {}),
          paddingLeft: 20,
          borderTop: '1px solid var(--color-border)',
          marginTop: 4,
          WebkitAppRegion: 'no-drag'
        } as React.CSSProperties}
        onClick={() => onViewChange('settings')}
      >
        <span style={styles.navIcon}>⚙</span>
        Settings
      </button>

      {/* Sync button */}
      <div style={styles.syncSection}>
        <div style={{ ...styles.syncDot, background: syncColor }} />
        <span style={styles.syncText}>{syncLabel}</span>
        <button
          style={styles.syncBtn}
          onClick={onSync}
          disabled={syncStatus.status === 'syncing'}
        >
          ↻
        </button>
      </div>
    </aside>
  )
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const styles: Record<string, any> = {
  sidebar: {
    width: 'var(--sidebar-width)',
    background: 'var(--color-surface)',
    borderRight: '1px solid var(--color-border)',
    display: 'flex',
    flexDirection: 'column',
    padding: '16px 0',
    height: '100vh',
    flexShrink: 0,
    WebkitAppRegion: 'drag' as any
  },
  title: {
    fontSize: 18,
    fontWeight: 700,
    padding: '8px 20px 20px',
    letterSpacing: '-0.5px',
    WebkitAppRegion: 'drag' as any
  },
  titleDot: {
    color: 'var(--color-accent)',
    marginRight: 6
  },
  weekPicker: {
    display: 'flex',
    flexDirection: 'column',
    gap: 8,
    padding: '0 20px 16px',
    borderBottom: '1px solid var(--color-border)',
    WebkitAppRegion: 'no-drag' as any
  },
  weekPickerRow: {
    display: 'flex',
    alignItems: 'center',
    gap: 4,
    width: '100%'
  },
  weekNavBtn: {
    width: 28,
    height: 28,
    borderRadius: 6,
    background: 'var(--color-surface-hover)',
    color: 'var(--color-text)',
    fontSize: 18,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
    transition: 'background 0.15s'
  },
  weekLabel: {
    flex: 1,
    textAlign: 'center',
    fontSize: 10,
    color: 'var(--color-text-secondary)',
    lineHeight: 1.3,
    padding: '4px 2px',
    borderRadius: 4,
    transition: 'background 0.15s'
  },
  todayBtn: {
    width: '100%',
    borderRadius: 6,
    background: 'var(--color-surface-hover)',
    color: 'var(--color-text-secondary)',
    fontSize: 11,
    fontWeight: 600,
    letterSpacing: '0.4px',
    textTransform: 'uppercase',
    padding: '6px 8px',
    transition: 'opacity 0.15s'
  },
  todayBtnDisabled: {
    opacity: 0.45,
    cursor: 'default'
  },
  nav: {
    padding: '12px 0',
    display: 'flex',
    flexDirection: 'column',
    gap: 2,
    WebkitAppRegion: 'no-drag' as any
  },
  navItem: {
    display: 'flex',
    alignItems: 'center',
    gap: 10,
    padding: '12px 20px',
    fontSize: 13,
    color: 'var(--color-text-secondary)',
    borderRadius: 0,
    transition: 'background 0.15s, color 0.15s',
    textAlign: 'left',
    width: '100%'
  },
  navItemActive: {
    color: 'var(--color-text)',
    background: 'var(--color-surface-hover)',
    boxShadow: 'inset 2px 0 0 var(--color-accent)'
  },
  navIcon: {
    fontSize: 14,
    width: 18,
    textAlign: 'center'
  },
  syncSection: {
    display: 'flex',
    alignItems: 'center',
    gap: 8,
    padding: '12px 20px',
    borderTop: '1px solid var(--color-border)',
    fontSize: 11,
    color: 'var(--color-text-secondary)',
    WebkitAppRegion: 'no-drag' as any
  },
  syncDot: {
    width: 7,
    height: 7,
    borderRadius: '50%',
    flexShrink: 0
  },
  syncText: {
    flex: 1,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap'
  },
  syncBtn: {
    fontSize: 16,
    color: 'var(--color-text-secondary)',
    padding: '2px 4px',
    borderRadius: 4,
    transition: 'color 0.15s'
  }
}
