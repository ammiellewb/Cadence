# Cadence Demo Script

Voiceover and screen order for a 5–7 minute walkthrough.

## Before recording

- Ollama is running and the sidebar shows `Synced (… events, … refreshed)`.
- Start on the current week, Weekly Breakdown view, all-day toggle off.
- Run the Week Planner once beforehand so you know how long it takes.
- Have Settings scrolled to the Category rules table.

## 1. The problem (0:00–0:40) — Weekly Breakdown, current week

- "I've timeboxed my calendar for over five years. That's ten years of data about where my time went, and Calendar.app gives me no way to look at it."
- "Cadence is a local macOS app I built to answer three questions: where is my time going, what patterns repeat week to week, and how do I plan the next week more intentionally."
- "Everything runs on my machine. Events live in SQLite. AI is used only for the steps that can't be done locally."

## 2. Sync and data (0:40–1:20) — sidebar sync status, click refresh

- "It reads macOS Calendar through a small Swift helper using EventKit. Twenty-five calendars, about 16,000 events back to 2016."
- "A full pass runs daily; hourly syncs only re-read the last 30 days, so it stays cheap."
- "It can also import `.ics` exports as a fallback."
- Press ← a few times: "Arrow keys step through weeks, so I can scrub through history fast." Press → to come back.

## 3. Weekly Breakdown (1:20–2:20) — category bar, then day timelines

- "The bar is time by category for the week, timed events only. All-day events are excluded from every calculation so a 'Vacation' block doesn't swallow the week."
- Hover a few blocks: "Each row is a day, midnight to midnight. Colour is category. Overlaps get their own lane."
- Point at a red dot: "The dots are context switches: back-to-back events in different categories with under 30 minutes between them. That's cognitive overhead I couldn't see before."
- Toggle All-day events on, then off: "All-day items can be shown as a band for context, but they never enter the numbers."

## 4. Categorization pipeline (2:20–3:30) — Settings, Category rules

- "Nobody wants to tag 16,000 events by hand, so categorization is layered to minimise cost."
- "Exact-title cache first. Then a keyword model trained on my own past categories. Then a small local model through Ollama on the GPU. Only titles none of those can place go to Claude Haiku, batched fifty at a time."
- Scroll the table: "Every decision is a rule I can see and correct. Fix one here and it reclassifies every matching event and overrides the AI going forward."
- Search `unresolved`: "Titles nothing could classify get parked with a growing cooldown instead of being retried every hour. They show up here for me to assign."

## 5. Thematic Days (3:30–4:15)

- "This is where history turns into advice. Claude looks at the last eight weeks and tells me which days naturally cluster: deep work, meetings, admin."
- Point at fit scores: "Fit score is how well the day matches its theme historically. High-switching flags days that are fragmented."
- Show the intentions box: "I can write intentions for the week, and both the themes and the insights are checked against them."

## 6. Insights (4:15–5:00)

- Trend chart: "Ten years of category trends, computed straight from the events."
- Read one card aloud: "Cards have to cite specific evidence from the data: hours, percentages, changes. No generic productivity advice. Two to five per week, fewer if the signal is weak."

## 7. Week Planner (5:00–6:15) — click run

- "The planner is a LangGraph state machine: constraints, tasks, energy profile, draft, human review, write."
- As the trace streams: "It calls the same tools I'd use: query the calendar, score context switches, get the breakdown, check my deep-work rate over past weeks. Every step is visible."
- Proposals appear: "Each proposal is a concrete move, consolidate, protect, or flag, tied to a real event, and it queues. Nothing writes to my calendar without approval."
- "If I reject, it redrafts with my reason, up to three rounds."

## 8. MCP and close (6:15–7:00) — back to Weekly Breakdown

- "The same local data is exposed through an MCP server, so Claude Desktop or any MCP client can query my week without the data leaving the machine."
- "The calendar already holds years of ground truth about how I spend time. Cadence turns that into something I can actually read, keeps it private, and uses AI narrowly where it earns its cost."
- "Stack: Electron, React, SQLite, Swift EventKit, Ollama, the Anthropic SDK, LangGraph."

## Capabilities checklist

- Local-first: SQLite on disk, no cloud sync.
- Four-layer classification with user-correctable rules and a negative cache.
- Context-switch detection.
- Thematic day suggestions and evidence-based weekly insights, both intention-aware.
- Ten-year trend history.
- Agentic week planner with streamed trace and human-in-the-loop approval.
- MCP server.
