# Cadence Demo Script

Short voiceover for a screen recording.

## Opening

“This is Cadence. I built it because I’ve been timeboxing for over five years, and I wanted a better way to look at my schedule historically, see where my time actually goes, and understand the patterns hiding in my calendar.”

## Sync

“It reads from macOS Calendar through a Swift helper, and it can also import `.ics` files if needed. Everything stays local in SQLite.”

## Weekly view

“The main view shows how time is split across categories, plus a timeline for each day. This is the part I use to check how full my calendar is and get a high-level view of a given week.”

## Analysis

“Cadence builds weekly insights on top of the data. It also tracks category trends over time and suggests thematic days based on calendar history.”

“From there, I can move through different weeks at a high level and compare how my schedule changes over time.”

## Planning

“There’s also a Week Planner. It runs a LangGraph flow, shows the trace step by step, and pauses for review before any plan is finalized.”

## Local and cloud processing

“The app uses a layered classification pipeline. It starts with cache and local rules, then Ollama when available, and only sends unresolved titles to OpenAI.”

## MCP

“Cadence also exposes local calendar data through an MCP server, so other configured tools can read the same local data.”

## Closing

“The goal is simple: keep the calendar data local, reduce repeated work, and make the week easier to understand at a glance.”

## On-screen order

1. Open the app on the Weekly Breakdown view.
2. Show sync status and the weekly category bar.
3. Scroll through the day timelines.
4. Switch to Thematic Days and Insights.
5. Open Week Planner and show the trace flow.
6. End on Settings or MCP-related configuration if needed.
