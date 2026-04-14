import EventKit
import Foundation

let store = EKEventStore()
let sema = DispatchSemaphore(value: 0)

store.requestFullAccessToEvents { granted, _ in
  guard granted else { print("[]"); sema.signal(); return }

  let cal = Calendar.current
  let start = cal.date(byAdding: .year, value: -10, to: Date())!
  let end   = cal.date(byAdding: .month, value: 3,  to: Date())!
  let pred  = store.predicateForEvents(withStart: start, end: end, calendars: nil)
  let events = store.events(matching: pred)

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

sema.wait()
