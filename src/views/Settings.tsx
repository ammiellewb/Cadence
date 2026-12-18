import React, { useState, useEffect, useMemo } from 'react'
import { TermsAndHabitsSection } from './HabitSettings'
import { getBridge, BridgeCategory } from '../bridge'
import { useCategories } from '../CategoriesContext'
import { PALETTE_16 } from '../colors'

const SOURCE_LABELS: Record<string, string> = {
  user:        'You',
  openai:      'OpenAI (legacy)',
  claude:      'Claude',
  ollama:      'Ollama',
  local_model: 'Model',
  pipeline:    'Unresolved'
}

// Mirrors UNRESOLVED_CATEGORY in electron/db.ts: a title every layer failed on.
const UNRESOLVED = '__unresolved__'

interface CacheEntry {
  normalized_title: string
  category: string
  confidence: number
  source: string
  seen_count: number
  last_seen: number
  attempts?: number
  last_attempt?: number | null
  failure_reason?: string | null
}

function parseTitleKey(normalizedTitle: string): { calendar: string; pattern: string } {
  const sep = normalizedTitle.indexOf('|')
  if (sep === -1) return { calendar: '', pattern: normalizedTitle }
  return {
    calendar: normalizedTitle.slice(0, sep),
    pattern:  normalizedTitle.slice(sep + 1)
  }
}

// ─── API Key section ──────────────────────────────────────────────────────────

function ApiKeySection() {
  const [masked, setMasked]       = useState('')
  const [configured, setConfigured] = useState(false)
  const [editing, setEditing]     = useState(false)
  const [draft, setDraft]         = useState('')
  const [saving, setSaving]       = useState(false)
  const [msg, setMsg]             = useState<string | null>(null)

  useEffect(() => {
    getBridge().getApiKey().then(r => {
      setConfigured(r.configured)
      setMasked(r.masked)
    })
  }, [])

  async function handleSave() {
    if (!draft.trim()) return
    setSaving(true)
    const r = await getBridge().saveApiKey(draft.trim())
    setSaving(false)
    if (r.success) {
      setConfigured(true)
      setMasked(draft.trim().length > 12
        ? `${draft.trim().slice(0, 10)}…${draft.trim().slice(-4)}`
        : '(configured)')
      setEditing(false)
      setDraft('')
      setMsg('Saved')
      setTimeout(() => setMsg(null), 3000)
    } else {
      setMsg('Save failed')
    }
  }

  return (
    <section style={styles.section}>
      <h3 style={styles.sectionTitle}>API Key</h3>
      <p style={styles.hint}>
        Your Anthropic API key is stored locally in the app's user data folder, never committed to the repo.
      </p>
      {editing ? (
        <div style={styles.apiKeyRow}>
          <input
            style={styles.apiKeyInput}
            type="password"
            placeholder="sk-ant-…"
            value={draft}
            onChange={e => setDraft(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter') handleSave() }}
            autoFocus
          />
          <button
            style={{ ...styles.btn, ...styles.btnPrimary }}
            onClick={handleSave}
            disabled={saving || !draft.trim()}
          >
            {saving ? 'Saving…' : 'Save'}
          </button>
          <button style={styles.btn} onClick={() => { setEditing(false); setDraft('') }}>
            Cancel
          </button>
        </div>
      ) : (
        <div style={styles.apiKeyRow}>
          <span style={styles.maskedKey}>
            {configured ? masked : 'Not configured'}
          </span>
          <button
            style={{ ...styles.btn, ...styles.btnPrimary }}
            onClick={() => setEditing(true)}
          >
            {configured ? 'Update' : 'Set key'}
          </button>
        </div>
      )}
      {msg && <span style={styles.msgText}>{msg}</span>}
    </section>
  )
}

// ─── Cache row ────────────────────────────────────────────────────────────────

function CacheRow({
  entry,
  categories,
  onUpdate,
  onDelete
}: {
  entry: CacheEntry
  categories: BridgeCategory[]
  onUpdate: (normalizedTitle: string, newCategory: string) => Promise<void>
  onDelete: (normalizedTitle: string) => void
}) {
  const { calendar, pattern } = parseTitleKey(entry.normalized_title)
  const [editing, setEditing]   = useState(false)
  const [working, setWorking]   = useState(false)
  const isUnresolved = entry.category === UNRESOLVED
  const catColor = isUnresolved
    ? '#8C8C8C'
    : categories.find(c => c.name === entry.category)?.color ?? '#8C8C8C'
  const unresolvedHint = isUnresolved
    ? `No layer could classify this title (${entry.attempts ?? 0} attempt${entry.attempts === 1 ? '' : 's'}` +
      (entry.failure_reason ? `, last: ${entry.failure_reason}` : '') +
      `). Click to assign a category.`
    : 'Click to change category'

  async function handleCategoryChange(e: React.ChangeEvent<HTMLSelectElement>) {
    const newCat = e.target.value
    setWorking(true)
    await onUpdate(entry.normalized_title, newCat)
    setWorking(false)
    setEditing(false)
  }

  return (
    <div style={styles.cacheRow}>
      {/* Calendar */}
      <span style={styles.calendarCell}>{calendar}</span>

      {/* Event pattern */}
      <span style={styles.patternCell} title={pattern}>{pattern}</span>

      {/* Category — click to edit */}
      <div style={styles.categoryCell}>
        {editing ? (
          <select
            style={styles.categorySelect}
            value={isUnresolved ? '' : entry.category}
            onChange={handleCategoryChange}
            onBlur={() => setEditing(false)}
            disabled={working}
            autoFocus
          >
            {isUnresolved && <option value="" disabled>Choose…</option>}
            {categories.map(c => (
              <option key={c.name} value={c.name}>{c.name}</option>
            ))}
          </select>
        ) : (
          <button
            style={{ ...styles.categoryBadge, background: catColor + '22', color: catColor, borderColor: catColor + '55' }}
            onClick={() => setEditing(true)}
            title={unresolvedHint}
          >
            {isUnresolved ? 'Unresolved' : entry.category}
          </button>
        )}
      </div>

      {/* Source */}
      <span style={styles.sourceCell}>
        {SOURCE_LABELS[entry.source] ?? entry.source}
      </span>

      {/* Seen count */}
      <span style={styles.seenCell}>{entry.seen_count}×</span>

      {/* Delete */}
      <button
        style={styles.deleteBtn}
        onClick={() => onDelete(entry.normalized_title)}
        title="Remove rule — this title will be re-classified on next sync"
      >
        ✕
      </button>
    </div>
  )
}

// ─── Color picker ─────────────────────────────────────────────────────────────

function ColorPicker({
  value,
  usedColors,
  onChange
}: {
  value: string
  usedColors: Set<string>
  onChange: (color: string) => void
}) {
  return (
    <div style={styles.palette}>
      {PALETTE_16.map(color => {
        const taken = usedColors.has(color) && color !== value
        const selected = color === value
        return (
          <button
            key={color}
            title={taken ? 'Already in use' : color}
            disabled={taken}
            onClick={() => onChange(color)}
            style={{
              ...styles.paletteColor,
              background: color,
              opacity: taken ? 0.25 : 1,
              outline: selected ? `2px solid #fff` : 'none',
              outlineOffset: 1,
              boxShadow: selected ? `0 0 0 3px ${color}88` : 'none'
            }}
          />
        )
      })}
    </div>
  )
}

// ─── Categories section ───────────────────────────────────────────────────────

function CategoriesSection() {
  const { categories, setCategories } = useCategories()

  const [editingName, setEditingName]   = useState<string | null>(null)
  const [nameDraft, setNameDraft]       = useState('')
  const [pickingColor, setPickingColor] = useState<string | null>(null) // which cat's swatch is open
  const [newName, setNewName]           = useState('')
  const [newColor, setNewColor]         = useState<string>(PALETTE_16[8])
  const [adding, setAdding]             = useState(false)
  const [saving, setSaving]             = useState(false)

  // Close color popover on outside click
  useEffect(() => {
    if (!pickingColor) return
    const handler = () => setPickingColor(null)
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [pickingColor])

  const usedColors = useMemo(
    () => new Set(categories.map(c => c.color)),
    [categories]
  )

  // When opening the add form, pre-select the first unused palette color
  function openAddForm() {
    const firstFree = PALETTE_16.find(c => !usedColors.has(c)) ?? PALETTE_16[8]
    setNewColor(firstFree)
    setAdding(true)
  }

  async function handleRename(cat: BridgeCategory) {
    const trimmed = nameDraft.trim()
    setEditingName(null)
    if (!trimmed || trimmed === cat.name) return
    setSaving(true)
    const r = await getBridge().updateCategoryName(cat.name, trimmed)
    setSaving(false)
    if (r.success) {
      setCategories(categories.map(c => c.name === cat.name ? { ...c, name: trimmed } : c))
    }
  }

  async function handleColorChange(cat: BridgeCategory, color: string) {
    setPickingColor(null)
    if (color === cat.color) return
    const r = await getBridge().updateCategoryColor(cat.name, color)
    if (r.success) {
      setCategories(categories.map(c => c.name === cat.name ? { ...c, color } : c))
    }
  }

  async function handleAdd() {
    const trimmed = newName.trim()
    if (!trimmed) return
    setSaving(true)
    const r = await getBridge().addCategory(trimmed, newColor)
    setSaving(false)
    if (r.success) {
      const fresh = await getBridge().getCategories()
      setCategories(fresh)
    }
    setNewName('')
    setAdding(false)
  }

  async function handleDelete(cat: BridgeCategory) {
    const r = await getBridge().deleteCategory(cat.name)
    if (r.success) {
      setCategories(categories.filter(c => c.name !== cat.name))
    }
  }

  const atMax = categories.length >= 16

  return (
    <section style={styles.section}>
      <h3 style={styles.sectionTitle}>Categories</h3>
      <p style={styles.hint}>
        Click a color swatch to repick. Click a name to rename.
        Default categories cannot be deleted. Deleting a custom category moves its events to Other.
        Maximum 16 categories (one per palette color).
      </p>

      <div style={styles.catList}>
        {categories.map(cat => (
          <div key={cat.name} style={styles.catRow}>
            {/* Color swatch — click to open picker */}
            <div style={{ position: 'relative' }}>
              <button
                style={{ ...styles.catSwatch, background: cat.color }}
                onClick={() => setPickingColor(pickingColor === cat.name ? null : cat.name)}
                title="Change color"
              />
              {pickingColor === cat.name && (
                <div style={styles.palettePopover} onMouseDown={e => e.stopPropagation()}>
                  <ColorPicker
                    value={cat.color}
                    usedColors={usedColors}
                    onChange={color => handleColorChange(cat, color)}
                  />
                </div>
              )}
            </div>

            {/* Name — click to rename */}
            {editingName === cat.name ? (
              <input
                style={styles.catNameInput}
                value={nameDraft}
                onChange={e => setNameDraft(e.target.value)}
                onKeyDown={e => {
                  if (e.key === 'Enter') handleRename(cat)
                  if (e.key === 'Escape') setEditingName(null)
                }}
                onBlur={() => handleRename(cat)}
                disabled={saving}
                autoFocus
              />
            ) : (
              <span
                style={styles.catName}
                onClick={() => { setEditingName(cat.name); setNameDraft(cat.name) }}
                title="Click to rename"
              >
                {cat.name}
              </span>
            )}

            <span style={styles.catBadge}>{cat.is_default ? 'default' : 'custom'}</span>

            {!cat.is_default && editingName !== cat.name && (
              <button
                style={styles.deleteBtn}
                onClick={() => handleDelete(cat)}
                title="Delete — events will move to Other"
              >
                ✕
              </button>
            )}
          </div>
        ))}

        {/* Add new */}
        {adding ? (
          <div style={{ ...styles.catRow, alignItems: 'flex-start', flexDirection: 'column', gap: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <div style={{ ...styles.catSwatch, background: newColor, cursor: 'default' }} />
              <input
                style={styles.catNameInput}
                value={newName}
                onChange={e => setNewName(e.target.value)}
                onKeyDown={e => {
                  if (e.key === 'Enter') handleAdd()
                  if (e.key === 'Escape') { setAdding(false); setNewName('') }
                }}
                placeholder="Category name…"
                disabled={saving}
                autoFocus
              />
              <button
                style={{ ...styles.btn, ...styles.btnPrimary }}
                onClick={handleAdd}
                disabled={saving || !newName.trim()}
              >
                {saving ? 'Adding…' : 'Add'}
              </button>
              <button style={styles.btn} onClick={() => { setAdding(false); setNewName('') }}>
                Cancel
              </button>
            </div>
            <ColorPicker
              value={newColor}
              usedColors={usedColors}
              onChange={setNewColor}
            />
          </div>
        ) : (
          <button
            style={{ ...styles.btn, marginTop: 4, opacity: atMax ? 0.4 : 1 }}
            onClick={openAddForm}
            disabled={atMax}
            title={atMax ? 'Maximum of 16 categories reached' : undefined}
          >
            + Add category
          </button>
        )}
      </div>
    </section>
  )
}

// ─── Main view ────────────────────────────────────────────────────────────────

export function Settings() {
  const { categories } = useCategories()
  const [entries, setEntries] = useState<CacheEntry[]>([])
  const [search, setSearch]   = useState('')
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    getBridge().getCacheEntries().then(rows => {
      setEntries(rows)
      setLoading(false)
    })
  }, [])

  const filtered = useMemo(() => {
    const q = search.toLowerCase()
    if (!q) return entries
    return entries.filter(e =>
      e.normalized_title.includes(q) ||
      (e.category === UNRESOLVED ? 'unresolved' : e.category.toLowerCase()).includes(q)
    )
  }, [entries, search])

  async function handleUpdate(normalizedTitle: string, newCategory: string) {
    await getBridge().updateCacheEntry(normalizedTitle, newCategory)
    setEntries(prev => prev.map(e =>
      e.normalized_title === normalizedTitle
        ? { ...e, category: newCategory, source: 'user', confidence: 1.0 }
        : e
    ))
  }

  function handleDelete(normalizedTitle: string) {
    getBridge().deleteCacheEntry(normalizedTitle)
    setEntries(prev => prev.filter(e => e.normalized_title !== normalizedTitle))
  }

  return (
    <div style={styles.container}>
      <h2 style={styles.heading}>Settings</h2>

      <ApiKeySection />

      <TermsAndHabitsSection />

      <CategoriesSection />

      <section style={styles.section}>
        <h3 style={styles.sectionTitle}>Category rules</h3>
        <p style={styles.hint}>
          Every event title Cadence has categorized is stored here. Click a category badge to correct it —
          the change applies immediately to all matching events and takes priority over future AI predictions.
          Deleting a rule re-classifies that title on the next sync.
          Titles marked <em>Unresolved</em> are ones no layer could classify; they're retried with a growing
          cooldown, and assigning a category here resolves them immediately.
        </p>

        <div style={styles.searchRow}>
          <input
            style={styles.searchInput}
            type="text"
            placeholder="Search by title or category…"
            value={search}
            onChange={e => setSearch(e.target.value)}
          />
          <span style={styles.countLabel}>
            {filtered.length} of {entries.length} rules
          </span>
        </div>

        {loading ? (
          <div style={styles.loadingText}>Loading…</div>
        ) : entries.length === 0 ? (
          <div style={styles.emptyText}>
            No rules yet — categories will appear here after your first sync with an API key configured.
          </div>
        ) : (
          <div style={styles.cacheTable}>
            {/* Header */}
            <div style={{ ...styles.cacheRow, ...styles.cacheHeader }}>
              <span style={styles.calendarCell}>Calendar</span>
              <span style={styles.patternCell}>Event pattern</span>
              <span style={styles.categoryCell}>Category</span>
              <span style={styles.sourceCell}>Source</span>
              <span style={styles.seenCell}>Seen</span>
              <span style={{ width: 24 }} />
            </div>

            {filtered.map(entry => (
              <CacheRow
                key={entry.normalized_title}
                entry={entry}
                categories={categories}
                onUpdate={handleUpdate}
                onDelete={handleDelete}
              />
            ))}

            {filtered.length === 0 && search && (
              <div style={styles.emptyText}>No rules match "{search}"</div>
            )}
          </div>
        )}
      </section>
    </div>
  )
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const styles: Record<string, React.CSSProperties> = {
  container: {
    padding: '32px 36px',
    display: 'flex',
    flexDirection: 'column',
    gap: 36,
    overflowY: 'auto',
    height: '100%'
  },
  heading: {
    fontSize: 22,
    fontWeight: 700,
    color: 'var(--color-text)'
  },
  section: {
    display: 'flex',
    flexDirection: 'column',
    gap: 12
  },
  sectionTitle: {
    fontSize: 13,
    fontWeight: 600,
    color: 'var(--color-text-secondary)',
    textTransform: 'uppercase' as const,
    letterSpacing: '0.7px'
  },
  hint: {
    fontSize: 12,
    color: 'var(--color-text-secondary)',
    lineHeight: 1.6,
    maxWidth: 640
  },
  // API key
  apiKeyRow: {
    display: 'flex',
    alignItems: 'center',
    gap: 10
  },
  maskedKey: {
    fontSize: 13,
    fontFamily: 'monospace',
    color: 'var(--color-text)',
    background: 'var(--color-surface)',
    border: '1px solid var(--color-border)',
    borderRadius: 6,
    padding: '7px 12px'
  },
  apiKeyInput: {
    fontSize: 13,
    fontFamily: 'monospace',
    color: 'var(--color-text)',
    background: 'var(--color-surface)',
    border: '1px solid var(--color-border)',
    borderRadius: 6,
    padding: '7px 12px',
    width: 320,
    outline: 'none'
  },
  btn: {
    padding: '6px 14px',
    borderRadius: 6,
    fontSize: 12,
    fontWeight: 500,
    fontFamily: 'inherit',
    background: 'transparent',
    color: 'var(--color-text-secondary)',
    border: '1px solid var(--color-border)',
    cursor: 'pointer'
  },
  btnPrimary: {
    background: 'var(--color-accent)',
    color: '#fff',
    border: '1px solid var(--color-accent)'
  },
  msgText: {
    fontSize: 12,
    color: 'var(--color-text-secondary)'
  },
  // Cache table
  searchRow: {
    display: 'flex',
    alignItems: 'center',
    gap: 12
  },
  searchInput: {
    flex: 1,
    maxWidth: 360,
    fontSize: 13,
    fontFamily: 'inherit',
    color: 'var(--color-text)',
    background: 'var(--color-surface)',
    border: '1px solid var(--color-border)',
    borderRadius: 6,
    padding: '7px 12px',
    outline: 'none'
  },
  countLabel: {
    fontSize: 12,
    color: 'var(--color-text-secondary)'
  },
  cacheTable: {
    display: 'flex',
    flexDirection: 'column',
    border: '1px solid var(--color-border)',
    borderRadius: 8,
    overflow: 'hidden'
  },
  cacheHeader: {
    background: 'var(--color-surface)',
    borderBottom: '1px solid var(--color-border)',
    fontSize: 11,
    fontWeight: 600,
    color: 'var(--color-text-secondary)',
    textTransform: 'uppercase' as const,
    letterSpacing: '0.5px'
  },
  cacheRow: {
    display: 'flex',
    alignItems: 'center',
    gap: 12,
    padding: '8px 14px',
    borderBottom: '1px solid var(--color-border)',
    fontSize: 12
  },
  calendarCell: {
    width: 100,
    flexShrink: 0,
    color: 'var(--color-text-secondary)',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap' as const
  },
  patternCell: {
    flex: 1,
    color: 'var(--color-text)',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap' as const,
    fontFamily: 'monospace',
    fontSize: 11
  },
  categoryCell: {
    width: 110,
    flexShrink: 0
  },
  categoryBadge: {
    fontSize: 11,
    fontWeight: 500,
    fontFamily: 'inherit',
    padding: '2px 9px',
    borderRadius: 10,
    border: '1px solid',
    cursor: 'pointer',
    display: 'inline-block'
  },
  categorySelect: {
    fontSize: 11,
    fontFamily: 'inherit',
    background: 'var(--color-surface)',
    color: 'var(--color-text)',
    border: '1px solid var(--color-border)',
    borderRadius: 6,
    padding: '2px 6px',
    width: '100%',
    outline: 'none'
  },
  sourceCell: {
    width: 56,
    flexShrink: 0,
    color: 'var(--color-text-secondary)',
    fontSize: 11
  },
  seenCell: {
    width: 36,
    flexShrink: 0,
    color: 'var(--color-text-secondary)',
    textAlign: 'right' as const
  },
  deleteBtn: {
    width: 24,
    height: 24,
    flexShrink: 0,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    fontSize: 10,
    color: 'var(--color-text-secondary)',
    background: 'transparent',
    border: 'none',
    borderRadius: 4,
    cursor: 'pointer',
    opacity: 0.5
  },
  loadingText: {
    fontSize: 13,
    color: 'var(--color-text-secondary)'
  },
  emptyText: {
    fontSize: 13,
    color: 'var(--color-text-secondary)',
    fontStyle: 'italic',
    padding: '24px 0'
  },
  // Categories
  catList: {
    display: 'flex',
    flexDirection: 'column',
    gap: 4
  },
  catRow: {
    display: 'flex',
    alignItems: 'center',
    gap: 10,
    padding: '6px 0'
  },
  catSwatch: {
    width: 16,
    height: 16,
    borderRadius: '50%',
    flexShrink: 0,
    border: 'none',
    cursor: 'pointer',
    padding: 0
  },
  palettePopover: {
    position: 'absolute' as const,
    top: 22,
    left: 0,
    zIndex: 200,
    background: 'var(--color-surface)',
    border: '1px solid var(--color-border)',
    borderRadius: 8,
    padding: 8,
    boxShadow: '0 4px 16px rgba(0,0,0,0.4)'
  },
  palette: {
    display: 'grid',
    gridTemplateColumns: 'repeat(8, 20px)',
    gap: 5
  },
  paletteColor: {
    width: 20,
    height: 20,
    borderRadius: '50%',
    border: 'none',
    cursor: 'pointer',
    padding: 0,
    transition: 'transform 0.1s',
  },
  catName: {
    flex: 1,
    fontSize: 13,
    color: 'var(--color-text)',
    cursor: 'pointer',
    borderRadius: 4,
    padding: '2px 4px',
    marginLeft: -4
  },
  catNameInput: {
    flex: 1,
    fontSize: 13,
    fontFamily: 'inherit',
    color: 'var(--color-text)',
    background: 'var(--color-surface)',
    border: '1px solid var(--color-border)',
    borderRadius: 6,
    padding: '4px 8px',
    outline: 'none'
  },
  catBadge: {
    fontSize: 10,
    fontFamily: 'inherit',
    color: 'var(--color-text-secondary)',
    background: 'var(--color-surface)',
    border: '1px solid var(--color-border)',
    borderRadius: 4,
    padding: '1px 6px',
    flexShrink: 0
  }
}
