@preconcurrency import EventKit
import Foundation
import OSAKit

@MainActor final class Apple {
  private let events = EKEventStore()

  func lists() async throws -> [Source] {
    guard try await events.requestFullAccessToReminders() else { throw BridgeError.permission }
    return events.calendars(for: .reminder).map {
      Source(id: $0.calendarIdentifier, title: "\($0.source.title) / \($0.title)", notes: false)
    }
  }
  // Use Notes' public scripting dictionary. No account database or private
  // framework access. Pass the opaque folder ID as a JSON string literal.
  func notes<T: Decodable>(_ folder: String?) throws -> [T] {
    let value = String(decoding: try JSONEncoder().encode(folder), as: UTF8.self)
    let script = """
      const wanted = \(value);
      const result = [];
      function visit(f, path) {
        const title = path + " / " + f.name();
        if (wanted === null) result.push({id:f.id(), title:title, notes:true});
        if (wanted === f.id()) {
          for (const n of f.notes()) {
            if (!n.passwordProtected()) result.push({id:n.id(),title:n.name() || "Note",body:n.plaintext()});
          }
        }
        for (const child of f.folders()) visit(child,title);
      }
      for (const account of Application("Notes").accounts()) {
        for (const f of account.folders()) visit(f,account.name());
      }
      JSON.stringify(result);
      """
    guard let js = OSALanguage(forName: "JavaScript") else { throw BridgeError.automation }
    let program = OSAScript(source: script, language: js)
    var error: NSDictionary?
    guard let result = program.executeAndReturnError(&error)?.stringValue, error == nil else {
      throw BridgeError.automation
    }
    return try JSONDecoder().decode([T].self, from: Data(result.utf8))
  }
  private func item(_ reminder: EKReminder) -> Item {
    let due = reminder.dueDateComponents
    var result = Item(
      id: reminder.calendarItemIdentifier, title: reminder.title ?? "Reminder",
      body: reminder.notes ?? "", completed: reminder.isCompleted)
    if let year = due?.year, let month = due?.month, let day = due?.day {
      result.due = String(format: "%04d-%02d-%02d", year, month, day)
      if let hour = due?.hour, let minute = due?.minute {
        result.time = String(format: "%02d:%02d", hour, minute)
        result.zone = due?.timeZone?.identifier
      }
    }
    switch reminder.priority {
    case 1...4: result.priority = "High"
    case 5: result.priority = "Medium"
    case 6...9: result.priority = "Low"
    default: break
    }
    return result
  }
  func items(_ source: Source) async throws -> [Item] {
    if source.notes { return try notes(source.id) }
    guard let list = events.calendar(withIdentifier: source.id) else { throw BridgeError.source }
    let predicate = events.predicateForReminders(in: [list])
    return try await withCheckedThrowingContinuation { continuation in
      events.fetchReminders(matching: predicate) { reminders in
        guard let reminders else {
          continuation.resume(throwing: BridgeError.permission)
          return
        }
        Task { @MainActor in continuation.resume(returning: reminders.map { self.item($0) }) }
      }
    }
  }
  func save(_ record: Record, source: Source, prior: Item?, timed: Bool) throws -> Item {
    guard !source.notes, let list = events.calendar(withIdentifier: source.id),
      list.allowsContentModifications
    else { throw BridgeError.permission }
    let target: EKReminder
    if let prior {
      guard let current = events.calendarItem(withIdentifier: prior.id) as? EKReminder,
        current.calendar.calendarIdentifier == source.id, item(current) == prior,
        !current.hasRecurrenceRules
      else { throw BridgeError.conflict }
      target = current
    } else {
      target = EKReminder(eventStore: events)
      target.calendar = list
    }
    var due: DateComponents?
    if let date = record.data["due"]?.text {
      let parts = date.split(separator: "-").compactMap { Int($0) }
      guard parts.count == 3 else { throw BridgeError.conflict }
      due = DateComponents(
        calendar: Calendar(identifier: .gregorian), year: parts[0], month: parts[1], day: parts[2])
      if let time = timed ? record.data["due_time"]?.text : prior?.time {
        let clock = time.split(separator: ":").compactMap { Int($0) }
        guard clock.count == 2 else { throw BridgeError.conflict }
        due?.hour = clock[0]
        due?.minute = clock[1]
        due?.timeZone = (timed ? record.data["time_zone"]?.text : prior?.zone).flatMap(
          TimeZone.init(identifier:))
      }
    }
    target.title = record.title
    target.notes = record.body
    target.priority =
      record.data["priority"]?.text.flatMap { ["High": 1, "Medium": 5, "Low": 9][$0] } ?? 0
    target.dueDateComponents = due
    target.isCompleted = record.data["status"] == .string("Done")
    try events.save(target, commit: true)
    return item(target)
  }
}
