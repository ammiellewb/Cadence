import EventKit
import Foundation

let store = EKEventStore()
let sema = DispatchSemaphore(value: 0)

func logErr(_ message: String) {
  let line = "[cadence-helper] \(message)\n"
  if let data = line.data(using: .utf8) {
    FileHandle.standardError.write(data)
  }
}

func emitEvents() {
  let cal = Calendar.current
  let start = cal.date(byAdding: .year, value: -10, to: Date())!
  let end   = cal.date(byAdding: .month, value: 3,  to: Date())!
  let allCalendars = store.calendars(for: .event)
  logErr("Calendars visible: \(allCalendars.count)")
  logErr("Query window: \(start) -> \(end)")

  let pred  = store.predicateForEvents(withStart: start, end: end, calendars: allCalendars)
  let events = store.events(matching: pred)
  logErr("Events fetched: \(events.count)")

  let output = events.map { e -> [String: Any] in [
    "id":           e.eventIdentifier ?? UUID().uuidString,
    "title":        e.title ?? "",
    "calendarName": e.calendar.title,
    "calendarColor": e.calendar.cgColor.map { _ in "#888" } ?? "#888",
    "start":        e.startDate.timeIntervalSince1970 * 1000,
    "end":          e.endDate.timeIntervalSince1970   * 1000,
    "isAllDay":     e.isAllDay,
    "source":       "eventkit"
  ]}

  let data = try! JSONSerialization.data(withJSONObject: output)
  print(String(data: data, encoding: .utf8)!)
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
