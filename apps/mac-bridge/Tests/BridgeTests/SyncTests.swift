import XCTest

@testable import LifebaseBridge

final class SyncTests: XCTestCase {
  let item = Item(id: "a", title: "A", body: "Text", completed: false)
  func testReconciliation() {
    let prior = Link(record: UUID(), version: 3, fingerprint: item.fingerprint)
    var edited = item
    edited.completed = true
    XCTAssertEqual(
      Change.plan(item, prior, version: 3, rich: false, allowDownload: true), .unchanged)
    XCTAssertEqual(
      Change.plan(edited, prior, version: 3, rich: false, allowDownload: true), .upload)
    XCTAssertEqual(
      Change.plan(item, prior, version: 4, rich: false, allowDownload: true), .download)
    XCTAssertEqual(
      Change.plan(edited, prior, version: 4, rich: false, allowDownload: true), .conflict)
    XCTAssertEqual(
      Change.plan(edited, prior, version: 3, rich: true, allowDownload: false), .conflict)
    XCTAssertEqual(
      Change.plan(item, prior, version: nil, rich: false, allowDownload: true), .conflict)
  }
  func testPreserveCustomDataAndVersion() throws {
    let payload =
      #"{"id":"30dd48f8-980a-48ba-aeea-e7c9109d750a","title":"A","body":"Text","version":9,"data":{"status":"In progress","custom":[{"flag":true,"count":3.2}]}}"#
    let row = try JSONDecoder().decode(Record.self, from: Data(payload.utf8))
    let source = Source(id: "list", title: "Home", notes: false)
    let edit = Mutation(item, source: source, prior: row, timed: true)
    XCTAssertEqual(edit.version, 9)
    XCTAssertEqual(edit.data, row.data)
    XCTAssertNil(edit.kind)
    XCTAssertEqual(source.folder, Source(id: "list", title: "Renamed", notes: false).folder)
  }
  func testLegacyTaskSchema() throws {
    let source = Source(id: "reminders", title: "Personal", notes: false)
    let schema = Collection(
      slug: "tasks", enabled: true, hierarchy: nil,
      fields: [
        .init(key: "status", type: "select", options: ["To do", "Done"]),
        .init(key: "priority", type: "select", options: ["High", "Medium", "Low"]),
        .init(key: "due", type: "date", options: []),
      ])
    var dated = item
    dated.due = "2026-12-21"
    dated.time = "13:00"
    dated.zone = "Europe/London"
    let edit = Mutation(
      dated, source: source, prior: nil, timed: try schema.supportsTime(for: source))
    XCTAssertNil(edit.data?["due_time"])
    XCTAssertEqual(edit.data?["due"], .string("2026-12-21"))
    XCTAssertEqual(
      Mutation(dated, source: source, prior: nil, timed: true).data?["time_zone"],
      .string("Europe/London"))
    XCTAssertThrowsError(
      try schema.supportsTime(for: Source(id: "notes", title: "Notes", notes: true)))
  }
}
