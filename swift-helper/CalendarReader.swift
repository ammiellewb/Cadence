import EventKit
import Foundation

// cadence-helper: dumps macOS Calendar events as a JSON array on stdout.
//
//   cadence-helper [--since <epoch_ms>] [--until <epoch_ms>]
//
// Defaults: 10 years back, 3 months ahead. EventKit silently truncates any
// predicate to a 4-year span, so the range is queried in 1-year windows.

let store = EKEventStore()
let sema = DispatchSemaphore(value: 0)

func logErr(_ message: String) {
  let line = "[cadence-helper] \(message)\n"
  if let data = line.data(using: .utf8) {
    FileHandle.standardError.write(data)
  }
}

struct Window { var since: Date; var until: Date }

func parseArgs() -> Window {
  let cal = Calendar.current
  var since = cal.date(byAdding: .year, value: -10, to: Date())!
  var until = cal.date(byAdding: .month, value: 3, to: Date())!
  let argv = CommandLine.arguments
  var i = 1
  while i < argv.count {
    let flag = argv[i]
    let value = i + 1 < argv.count ? Double(argv[i + 1]) : nil
    switch (flag, value) {
    case ("--since", let ms?): since = Date(timeIntervalSince1970: ms / 1000); i += 1
    case ("--until", let ms?): until = Date(timeIntervalSince1970: ms / 1000); i += 1
    default: logErr("ignoring argument \(flag)")
    }
    i += 1
  }
  return Window(since: since, until: until)
}

func hexColor(_ cg: CGColor?) -> String? {
  guard let cg = cg,
        let srgb = CGColorSpace(name: CGColorSpace.sRGB),
        let converted = cg.converted(to: srgb, intent: .defaultIntent, options: nil),
        let c = converted.components, c.count >= 3 else { return nil }
  let r = Int((c[0] * 255).rounded()), g = Int((c[1] * 255).rounded()), b = Int((c[2] * 255).rounded())
  return String(format: "#%02X%02X%02X", r, g, b)
}

func emitEvents() {
  let window = parseArgs()
  let cal = Calendar.current
  let allCalendars = store.calendars(for: .event)
  logErr("Calendars visible: \(allCalendars.count)")
  logErr("Query window: \(window.since) -> \(window.until)")

  // Calendar colors are per-calendar; resolve once.
  var colorByCalendar: [String: String] = [:]
  for c in allCalendars {
    colorByCalendar[c.calendarIdentifier] = hexColor(c.cgColor) ?? "#888888"
  }

  var seen = Set<String>()
  var output: [[String: Any]] = []
  output.reserveCapacity(4096)

  var windowStart = window.since
  var windows = 0
  while windowStart < window.until {
    let windowEnd = min(cal.date(byAdding: .year, value: 1, to: windowStart)!, window.until)
    let pred = store.predicateForEvents(withStart: windowStart, end: windowEnd, calendars: allCalendars)
    windows += 1

    for e in store.events(matching: pred) {
      guard let start = e.startDate, let end = e.endDate else { continue }
      let baseId = e.eventIdentifier ?? UUID().uuidString
      // Every occurrence of a recurring event shares one eventIdentifier; without
      // this suffix a weekly meeting collapses into a single row in SQLite.
      let id = e.hasRecurrenceRules
        ? "\(baseId)@\(Int(start.timeIntervalSince1970))"
        : baseId
      // A multi-day event straddling a window boundary is returned by both windows.
      if !seen.insert(id).inserted { continue }

      let calendarId = e.calendar?.calendarIdentifier ?? ""
      output.append([
        "id":            id,
        "title":         e.title ?? "",
        "calendarName":  e.calendar?.title ?? "",
        "calendarColor": colorByCalendar[calendarId] ?? "#888888",
        "start":         start.timeIntervalSince1970 * 1000,
        "end":           end.timeIntervalSince1970 * 1000,
        "isAllDay":      e.isAllDay,
        "source":        "eventkit",
      ])
    }
    windowStart = windowEnd
  }
  logErr("Events fetched: \(output.count) across \(windows) windows")

  do {
    let data = try JSONSerialization.data(withJSONObject: output)
    FileHandle.standardOutput.write(data)
    FileHandle.standardOutput.write("\n".data(using: .utf8)!)
  } catch {
    logErr("JSON encode failed: \(error)")
    FileHandle.standardOutput.write("[]\n".data(using: .utf8)!)
  }
  sema.signal()
}

store.requestFullAccessToEvents { granted, _ in
  if granted {
    logErr("requestFullAccessToEvents granted")
    emitEvents()
    return
  }

  logErr("requestFullAccessToEvents denied; trying requestAccess(to: .event)")
  store.requestAccess(to: .event) { legacyGranted, _ in
    guard legacyGranted else {
      logErr("EventKit access denied by both APIs")
      print("[]")
      sema.signal()
      return
    }

    logErr("requestAccess(to: .event) granted")
    emitEvents()
  }
}

sema.wait()
