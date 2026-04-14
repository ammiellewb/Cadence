# CLAUDE.md — Cadence

Local desktop app for weekly calendar analysis, thematic day recommendations, and time breakdown across multiple calendars.

---

## Project overview

Cadence is an Electron + React app that reads calendar data from macOS Calendar (via a Swift EventKit CLI helper) and exported `.ics` files, categorizes events using the Claude API, and surfaces weekly breakdowns and thematic day recommendations. All data stays local.

---

## Tech stack

| Layer | Choice | Reason |
|---|---|---|
| Shell | Electron | Native macOS desktop, file system access, can spawn subprocesses |
| UI | React + Vite | Familiar stack, hot reload in dev |
| Styling | CSS Modules or Tailwind | No UI lib dependency |
| Calendar sync | Swift CLI binary (EventKit) | Only way to read macOS Calendar without sandboxing issues |
| .ics fallback | `ical.js` | Pure JS, no native deps |
| Local DB | `better-sqlite3` | Synchronous, fast, no server |
| AI categorization | Claude API (`claude-sonnet-4-6`) | Event title → category inference, thematic day scoring |
| Build | `electron-builder` | Packages Swift binary alongside app |

---

## Repo structure

```
Cadence/
├── CLAUDE.md
├── package.json
├── vite.config.ts
├── electron/
│   ├── main.ts               # Electron main process
│   ├── preload.ts            # IPC bridge
│   ├── calendarSync.ts       # Spawns Swift helper, falls back to .ics
│   ├── icsParser.ts          # ical.js wrapper, normalizes to CalEvent[]
│   ├── db.ts                 # SQLite schema + queries (better-sqlite3)
│   ├── localClassifier.ts    # Keyword model built from user's own history
│   └── claudeClient.ts       # Claude API calls (categorization, insights)
├── swift-helper/
│   ├── CalendarReader.swift  # EventKit → JSON stdout, compile to binary
│   └── build.sh              # swiftc CalendarReader.swift -o cadence-helper
├── src/
│   ├── App.tsx
│   ├── views/
│   │   ├── WeeklyView.tsx    # Time breakdown + context switching strip
│   │   ├── ThematicDays.tsx  # Day theme recommendations + fit scores
│   │   └── Insights.tsx      # AI insight cards
│   ├── components/
│   │   ├── Sidebar.tsx
│   │   ├── BreakdownBar.tsx
│   │   ├── ContextStrip.tsx  # Color-coded context switching timeline
│   │   └── ThemeDayCard.tsx
│   ├── hooks/
│   │   ├── useWeekData.ts    # Fetches + caches week from SQLite via IPC
│   │   └── useSync.ts        # Triggers sync on mount + interval
│   └── types.ts
└── resources/
    └── cadence-helper        # Compiled Swift binary (committed to repo)
```

---

## Data model

### `CalEvent` (normalized from both EventKit and .ics)

```typescript
interface CalEvent {
  id: string
  title: string
  calendarName: string       // source calendar (e.g. "Work", "Research")
  calendarColor: string      // hex, preserved from source
  start: Date
  end: Date
  durationMinutes: number
  category?: string          // assigned by Claude API
  source: 'eventkit' | 'ics'
}
```

### SQLite tables

```sql
CREATE TABLE events (
  id TEXT PRIMARY KEY,
  title TEXT,
  calendar_name TEXT,
  calendar_color TEXT,
  start_ts INTEGER,          -- unix ms
  end_ts INTEGER,
  duration_minutes INTEGER,
  category TEXT,
  source TEXT,
  week_key TEXT              -- 'YYYY-WW' for fast weekly queries
);

CREATE TABLE weekly_analysis (
  week_key TEXT PRIMARY KEY,
  breakdown_json TEXT,       -- { category: pct }[]
  themes_json TEXT,          -- ThematicDay[]
  insights_json TEXT,        -- InsightCard[]
  generated_at INTEGER
);

CREATE TABLE sync_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  synced_at INTEGER,
  source TEXT,
  events_imported INTEGER
);

CREATE TABLE title_category_cache (
  normalized_title TEXT PRIMARY KEY,  -- calendarName|normalized title
  category TEXT NOT NULL,
  confidence REAL DEFAULT 1.0,        -- 1.0 = user-confirmed, 0.8 = Claude-assigned, 0.65+ = local model
  source TEXT,                        -- 'claude' | 'user' | 'local_model'
  seen_count INTEGER DEFAULT 1,
  last_seen INTEGER                   -- unix ms
);
```

---

## Calendar sync flow

```
App launch / hourly tick
  └── calendarSync.ts
        ├── try: spawn swift-helper/cadence-helper
        │         → reads EventKit → prints CalEvent[] as JSON to stdout
        │         → parse + upsert into SQLite
        └── catch / no binary: prompt user to drag .ics files
                  → icsParser.ts parses file
                  → upsert into SQLite
```

The Swift helper requires Calendar permission on first run. Electron handles the permission prompt via `systemPreferences.askForMediaAccess` equivalent — the Swift binary will trigger it natively on first exec.

---

## Swift helper

`swift-helper/CalendarReader.swift` — compile once, ship alongside app.

```swift
import EventKit
import Foundation

let store = EKEventStore()
let sema = DispatchSemaphore(value: 0)

store.requestFullAccessToEvents { granted, _ in
  guard granted else { print("[]"); sema.signal(); return }

  let cal = Calendar.current
  let start = cal.date(byAdding: .month, value: -6, to: Date())!
  let end   = cal.date(byAdding: .month, value: 3,  to: Date())!
  let pred  = store.predicateForEvents(withStart: start, end: end, calendars: nil)
  let events = store.events(matching: pred)

  let output = events.map { e -> [String: Any] in [
    "id":             e.eventIdentifier ?? UUID().uuidString,
    "title":          e.title ?? "",
    "calendarName":   e.calendar.title,
    "calendarColor":  e.calendar.cgColor.map { _ in "#888" } ?? "#888",
    "start":          e.startDate.timeIntervalSince1970 * 1000,
    "end":            e.endDate.timeIntervalSince1970   * 1000,
    "source":         "eventkit"
  ]}

  let data = try! JSONSerialization.data(withJSONObject: output)
  print(String(data: data, encoding: .utf8)!)
  sema.signal()
}

sema.wait()
```

Build: `swiftc CalendarReader.swift -o ../resources/cadence-helper`

---

## Claude API integration

### Categorization pipeline (layered, local-first)

Categorization is a 3-layer pipeline. Claude is only called for events that pass through all local layers. Over time the local layers handle ~90%+ of events and API calls drop to near zero.

```
New uncategorized event
        │
        ▼
Layer 1: title_category_cache lookup (exact normalized title match)
        │ hit → assign category, bump seen_count, done
        │ miss ↓
Layer 2: localClassifier.ts keyword model (built from user's own history)
        │ confidence ≥ 0.65 → assign, write to cache, done
        │ low confidence ↓
Layer 3: Claude API (batch novel titles only, deduplicated)
        └→ write result back to cache (confidence 0.8, source 'claude')
```

**Title normalization** — strip meeting codes, dates, and punctuation; prepend calendar name:
`calendarName + '|' + title.replace(/\[.*?\]|\(.*?\)|\d{4}-\d{2}-\d{2}/g, '').trim().toLowerCase()`

**Deduplication before Claude** — group all Layer-3 events by normalized title; send only unique titles. Fan results back out to all matching event IDs. "Weekly standup" is never sent twice.

**Never re-categorize** — only events with `category IS NULL` enter the pipeline. Once categorized, an event is never re-sent.

**User correction loop** — when the user corrects a category in the UI, update the event and write/overwrite the cache entry with `confidence = 1.0, source = 'user'`. This is the highest-confidence signal and overrides future Claude or model predictions for that title.

### Local keyword model (`electron/localClassifier.ts`)

After ~50 categorized events exist in `title_category_cache`, build per-user tf-idf-style weights entirely from the user's own history. No hardcoded keywords — the model learns what "standup" means to *this user* based on how their own events have been categorized.

```typescript
export function buildKeywordModel(db: Database): KeywordModel
// Returns: Record<category, Record<word, weight>>

export function classifyLocally(
  title: string, calName: string, model: KeywordModel
): { category: string; confidence: number } | null
// Returns null if model has < 50 training examples or confidence < 0.65
```

Rebuild the model at the start of each sync (fast — in-memory only, not persisted).

### Event categorization (Claude — Layer 3 only)

Only novel titles reach this function. Batch in groups of 50 unique titles, not raw event IDs.

```typescript
// electron/claudeClient.ts
export async function categorizeUniqueTitles(
  uniqueTitles: string[],   // already normalized, deduplicated
  apiKey: string
): Promise<Record<string, string>>
// Returns: { normalizedTitle: category }
```

### Thematic day recommendations

Called after categorization, uses 4+ weeks of history for pattern detection.

- Prompt Claude to detect which days naturally cluster by category
- Score fit (0–100) for each suggested theme
- Flag high-switching days
- Return structured `ThematicDay[]` JSON

Cache results in `weekly_analysis` table. Only re-generate if events for that week change.

### Expected API call trajectory

| Week | Cache hit rate | Titles sent to Claude |
|---|---|---|
| 1 | 0% | ~30–50 unique titles |
| 2 | ~60% | ~10–20 |
| 3 | ~80% | ~5–10 |
| 4+ | ~90–95% | 0–5 (only new event types) |

---

## IPC bridge (main ↔ renderer)

```typescript
// preload.ts — exposed to renderer
contextBridge.exposeInMainWorld('cadence', {
  getWeekEvents:     (weekKey: string) => ipcRenderer.invoke('get-week-events', weekKey),
  getWeekAnalysis:   (weekKey: string) => ipcRenderer.invoke('get-week-analysis', weekKey),
  triggerSync:       ()               => ipcRenderer.invoke('trigger-sync'),
  importIcs:         (filePath: string) => ipcRenderer.invoke('import-ics', filePath),
  correctCategory:   (eventId: string, category: string) => ipcRenderer.invoke('correct-category', eventId, category),
  onSyncStatus:      (cb: Function)   => ipcRenderer.on('sync-status', (_, v) => cb(v)),
})
```

---

## Build & dev

```bash
# install
npm install

# compile Swift helper (macOS only, requires Xcode CLI tools)
cd swift-helper && bash build.sh && cd ..

# dev (Vite + Electron)
npm run dev

# production build
npm run build        # vite build
npm run package      # electron-builder → dist/

# electron-builder config: include resources/cadence-helper as extraResource
```

`electron-builder.yml`:
```yaml
extraResources:
  - from: resources/cadence-helper
    to: cadence-helper
files:
  - dist/**
  - electron/**
```

Access in main process: `path.join(process.resourcesPath, 'cadence-helper')`

---

## Key implementation notes

**Context switching metric** — a "switch" is counted when consecutive events on the same day belong to different categories with < 30 min gap between them. Calculated locally in `db.ts`, not via Claude.

**Week key format** — use ISO week: `2026-W12`. Helper: `import { getISOWeek, getYear } from 'date-fns'`.

**Fit score** — computed as: `(days where actual category matches theme / total days in history) * 100`. Local math, no AI call needed.

**Rate limiting** — Claude API (Layer 3) is only called for events with `category IS NULL` that also miss the local cache and keyword model. After a few weeks of usage this is typically 0–5 titles per sync. Never called on every render, and never re-categorizes already-categorized events.

**Privacy** — event titles are sent to the Claude API for categorization. Add a settings toggle to send only `calendarName + duration` (no titles) for users who want full local processing. Document this clearly in onboarding.

**No .env in renderer** — API key lives in Electron main process only, never exposed to renderer via preload.

---

## Suggested build order

1. `.ics` parser → SQLite storage → weekly breakdown UI (pure local, no API)
2. Swift EventKit helper → auto-sync plumbing
3. Claude API categorization → category colors + breakdown bars update
4. Thematic day recommendations (needs 3-4 weeks of categorized history)
5. AI insight cards
6. Seasonal pattern view (needs 3+ months of data)
