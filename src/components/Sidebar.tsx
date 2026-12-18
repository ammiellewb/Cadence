import React, { useCallback, useEffect, useRef, useState } from 'react'
import { endOfISOWeek, format, startOfISOWeek } from 'date-fns'
import { SyncStatus } from '../types'
import { currentWeekKey, shiftWeekKey, weekKeyToDate } from '../weekKeys'

// Drag the sidebar's right edge to resize; the width is remembered per machine.
const SIDEBAR_WIDTH_KEY = 'cadence.sidebarWidth'
const SIDEBAR_DEFAULT = 280
const SIDEBAR_MIN = 200
const SIDEBAR_MAX = 480

function loadSidebarWidth(): number {
  try {
    const raw = localStorage.getItem(SIDEBAR_WIDTH_KEY)
    const n = raw ? Number(raw) : NaN
    if (Number.isFinite(n)) return Math.min(SIDEBAR_MAX, Math.max(SIDEBAR_MIN, n))
  } catch { /* storage unavailable */ }
  return SIDEBAR_DEFAULT
}

interface SidebarProps {
  currentView: 'weekly' | 'checkin' | 'themes' | 'insights' | 'settings'
  onViewChange: (view: 'weekly' | 'checkin' | 'themes' | 'insights' | 'settings') => void
  weekKey: string
  onWeekChange: (weekKey: string) => void
  syncStatus: SyncStatus
  onSync: () => void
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
  const goToPrevWeek = () => onWeekChange(shiftWeekKey(weekKey, -1))
  const goToNextWeek = () => onWeekChange(shiftWeekKey(weekKey, 1))
  const goToCurrentWeek = () => onWeekChange(currentWeekKey())

  const isCurrentWeek = weekKey === currentWeekKey()

  // Resizable width
  const [width, setWidth] = useState<number>(loadSidebarWidth)
  const [dragging, setDragging] = useState(false)
  const dragStart = useRef<{ x: number; width: number } | null>(null)

  const onHandleMouseDown = useCallback((e: React.MouseEvent) => {
    e.preventDefault()
    dragStart.current = { x: e.clientX, width }
    setDragging(true)
  }, [width])

  useEffect(() => {
    if (!dragging) return
    const onMove = (e: MouseEvent) => {
      if (!dragStart.current) return
      const next = dragStart.current.width + (e.clientX - dragStart.current.x)
      setWidth(Math.min(SIDEBAR_MAX, Math.max(SIDEBAR_MIN, next)))
    }
    const onUp = () => {
      setDragging(false)
      dragStart.current = null
      setWidth(w => {
        try { localStorage.setItem(SIDEBAR_WIDTH_KEY, String(w)) } catch { /* ignore */ }
        return w
      })
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
    document.body.style.cursor = 'col-resize'
    document.body.style.userSelect = 'none'
    return () => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
      document.body.style.cursor = ''
      document.body.style.userSelect = ''
    }
  }, [dragging])

  const navItems: Array<{ id: 'weekly' | 'checkin' | 'themes' | 'insights'; label: string; icon: string }> = [
    { id: 'weekly', label: 'Weekly Breakdown', icon: '▦' },
    { id: 'checkin', label: 'Weekly Check-in', icon: '✓' },
    { id: 'themes', label: 'Thematic Days', icon: '◈' },
    { id: 'insights', label: 'Insights', icon: '◎' },
  ]

  const syncLabel = (() => {
    switch (syncStatus.status) {
      case 'idle': return 'Sync'
      case 'syncing': return 'Syncing…'
      case 'done': {
        const synced = syncStatus.totalEvents != null
          ? `Synced (${syncStatus.totalEvents.toLocaleString()} events, ${syncStatus.eventsImported} refreshed)`
          : `Synced (${syncStatus.eventsImported} events)`
        return syncStatus.aiError ? `${synced} · AI analysis failed, check the API key in Settings` : synced
      }
      case 'error': return 'Sync Error'
    }
  })()

  const syncColor = syncStatus.status === 'error' ? '#ff4d4f'
    : syncStatus.status === 'done' ? (syncStatus.aiError ? '#fa8c16' : '#52c41a')
    : syncStatus.status === 'syncing' ? '#fa8c16'
    : '#888'

  return (
    <aside style={{ ...styles.sidebar, width }}>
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

      {/* Resize handle */}
      <div
        style={{ ...styles.resizeHandle, ...(dragging ? styles.resizeHandleActive : {}) }}
        onMouseDown={onHandleMouseDown}
        onDoubleClick={() => {
          setWidth(SIDEBAR_DEFAULT)
          try { localStorage.setItem(SIDEBAR_WIDTH_KEY, String(SIDEBAR_DEFAULT)) } catch { /* ignore */ }
        }}
        title="Drag to resize · double-click to reset"
      />
    </aside>
  )
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const styles: Record<string, any> = {
  sidebar: {
    background: 'var(--color-surface)',
    borderRight: '1px solid var(--color-border)',
    display: 'flex',
    flexDirection: 'column',
    padding: '16px 0',
    height: '100vh',
    flexShrink: 0,
    position: 'relative',
    WebkitAppRegion: 'drag' as any
  },
  resizeHandle: {
    position: 'absolute',
    top: 0,
    right: -3,
    width: 6,
    height: '100%',
    cursor: 'col-resize',
    zIndex: 10,
    WebkitAppRegion: 'no-drag' as any
  },
  resizeHandleActive: {
    background: 'var(--color-accent)',
    opacity: 0.5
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
    alignItems: 'flex-start',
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
    flexShrink: 0,
    marginTop: 4
  },
  syncText: {
    flex: 1,
    lineHeight: 1.4,
    overflowWrap: 'anywhere'
  },
  syncBtn: {
    fontSize: 16,
    color: 'var(--color-text-secondary)',
    padding: '2px 4px',
    borderRadius: 4,
    transition: 'color 0.15s'
  }
}
