import CryptoKit
import Foundation
import Security

enum BridgeError: String, Error {
  case server, permission, keychain, source, conflict, automation
}

func digest(_ s: String) -> String {
  SHA256.hash(data: Data(s.utf8)).map { String(format: "%02x", $0) }.joined()
}

struct Source: Identifiable, Codable, Hashable {
  let id: String
  let title: String
  let notes: Bool
  var kind: String { notes ? "notes" : "tasks" }
  var folder: String { "Apple/" + String(digest(kind + id).prefix(12)) }
}

struct Item: Codable, Equatable {
  let id: String
  let title: String
  let body: String
  var completed: Bool?
  var due: String?
  var time: String?
  var zone: String?
  var priority: String?
  var fingerprint: String {
    let encoder = JSONEncoder()
    encoder.outputFormatting = .sortedKeys
    return digest(String(decoding: (try? encoder.encode(self)) ?? Data(), as: UTF8.self))
  }
}

struct Link: Codable, Equatable {
  let record: UUID
  let version: Int
  let fingerprint: String
}

enum Change: Equatable {
  case upload, download, conflict, unchanged
  static func plan(_ item: Item, _ link: Link?, version: Int?, rich: Bool, allowDownload: Bool)
    -> Self
  {
    guard let link else { return .upload }
    guard let version else { return .conflict }
    let changed = item.fingerprint != link.fingerprint
    if version != link.version {
      return !changed && !rich && allowDownload ? .download : .conflict
    }
    return changed ? (rich ? .conflict : .upload) : .unchanged
  }
}

enum Keychain {
  static func query(_ host: String) -> [String: Any] {
    [
      kSecClass as String: kSecClassGenericPassword,
      kSecAttrService as String: "org.lifebase.bridge",
      kSecAttrAccount as String: host,
    ]
  }
  static func store(_ key: String, host: String) throws {
    guard key.hasPrefix("lb_") else { throw BridgeError.keychain }
    var attributes = query(host)
    let value = [kSecValueData as String: Data(key.utf8)]
    let status = SecItemUpdate(attributes as CFDictionary, value as CFDictionary)
    if status == errSecSuccess { return }
    attributes[kSecAttrAccessible as String] = kSecAttrAccessibleWhenUnlockedThisDeviceOnly
    attributes.merge(value) { _, new in new }
    guard status == errSecItemNotFound, SecItemAdd(attributes as CFDictionary, nil) == errSecSuccess
    else { throw BridgeError.keychain }
  }
  static func load(_ host: String) throws -> String {
    var attributes = query(host)
    attributes[kSecReturnData as String] = true
    var result: CFTypeRef?
    guard SecItemCopyMatching(attributes as CFDictionary, &result) == errSecSuccess,
      let bytes = result as? Data
    else { throw BridgeError.keychain }
    return String(decoding: bytes, as: UTF8.self)
  }
}

// Lossless JSON for custom task properties: PATCH data replaces the entire bag.
enum Value: Codable, Equatable {
  case string(String)
  case number(Decimal)
  case bool(Bool)
  case array([Value])
  case object([String: Value])
  case null
  init(from decoder: Decoder) throws {
    let c = try decoder.singleValueContainer()
    if c.decodeNil() {
      self = .null
    } else if let x = try? c.decode(String.self) {
      self = .string(x)
    } else if let x = try? c.decode(Bool.self) {
      self = .bool(x)
    } else if let x = try? c.decode(Decimal.self) {
      self = .number(x)
    } else if let x = try? c.decode([Value].self) {
      self = .array(x)
    } else {
      self = .object(try c.decode([String: Value].self))
    }
  }
  func encode(to encoder: Encoder) throws {
    var c = encoder.singleValueContainer()
    switch self {
    case .null: try c.encodeNil()
    case .number(let x): try c.encode(x)
    case .string(let x): try c.encode(x)
    case .bool(let x): try c.encode(x)
    case .array(let x): try c.encode(x)
    case .object(let x): try c.encode(x)
    }
  }
  var text: String? {
    if case .string(let x) = self { return x }
    return nil
  }
}

struct Record: Decodable {
  let id: UUID
  let version: Int
  let folderPath: String?
  let title: String
  let body: String
  let doc: Value?
  let data: [String: Value]
}
struct Collection: Decodable {
  struct Field: Decodable {
    let key: String
    let type: String
    let options: [String]
  }
  let slug: String
  let enabled: Bool
  let hierarchy: Bool?
  let fields: [Field]

  func supportsTime(for source: Source) throws -> Bool {
    guard slug == source.kind, enabled, hierarchy != false else { throw BridgeError.source }
    guard !source.notes else { return false }
    let types = Dictionary(uniqueKeysWithValues: fields.map { ($0.key, $0.type) })
    guard let status = fields.first(where: { $0.key == "status" }),
      ["select", "status"].contains(status.type), status.options.contains("To do"),
      status.options.contains("Done"),
      types["due"] == "date", types["priority"] == "select"
    else { throw BridgeError.source }
    if types["due_time"] == nil && types["time_zone"] == nil { return false }
    guard types["due_time"] == "time", types["time_zone"] == "timezone" else {
      throw BridgeError.source
    }
    return true
  }
}
struct Mutation: Encodable {
  let kind: String?
  let folderPath: String?
  let title: String
  let body: String
  let data: [String: Value]?
  let version: Int?
  init(_ item: Item, source: Source, prior: Record?, timed: Bool) {
    kind = prior == nil ? source.kind : nil
    folderPath = prior == nil ? source.folder : nil
    version = prior?.version
    title = item.title
    body = item.body
    var fields = prior?.data ?? [:]
    if let done = item.completed {
      if done {
        fields["status"] = .string("Done")
      } else if fields["status"] == nil || fields["status"] == .string("Done") {
        fields["status"] = .string("To do")
      }
      fields["due"] = item.due.map(Value.string)
      if timed {
        fields["due_time"] = item.time.map(Value.string)
        fields["time_zone"] = item.zone.map(Value.string)
      }
      fields["priority"] = item.priority.map(Value.string)
    }
    data = source.notes ? nil : fields
  }
}

final class NoRedirects: NSObject, URLSessionTaskDelegate {
  func urlSession(
    _ session: URLSession, task: URLSessionTask,
    willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest,
    completionHandler: @escaping @Sendable (URLRequest?) -> Void
  ) {
    completionHandler(nil)
  }
}

@MainActor final class Server {
  let base: URL
  let key: String
  var identity: String?
  var tenant: String?
  let session = URLSession(configuration: .ephemeral, delegate: NoRedirects(), delegateQueue: nil)
  init(_ address: String, token: String) throws {
    guard let url = URL(string: address), url.scheme == "https", url.host != nil,
      url.user == nil, url.password == nil, url.query == nil, url.fragment == nil,
      url.path == "" || url.path == "/"
    else { throw BridgeError.server }
    base = url.appending(path: "api/v1/records")
    key = token
  }
  func request<T: Decodable>(_ url: URL, body: Mutation? = nil, once: String? = nil) async throws
    -> T
  {
    var r = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 20)
    r.setValue("Bearer " + key, forHTTPHeaderField: "Authorization")
    r.setValue(identity, forHTTPHeaderField: "X-Lifebase-Principal")
    r.setValue(tenant, forHTTPHeaderField: "X-Lifebase-Workspace")
    if let body {
      r.httpMethod = body.version == nil ? "POST" : "PATCH"
      r.setValue(once, forHTTPHeaderField: "Idempotency-Key")
      r.setValue("application/json", forHTTPHeaderField: "Content-Type")
      r.httpBody = try JSONEncoder().encode(body)
    }
    let (bytes, response) = try await session.data(for: r)
    guard let http = response as? HTTPURLResponse else { throw BridgeError.server }
    if http.statusCode == 409 { throw BridgeError.conflict }
    guard http.statusCode == 200, let who = http.value(forHTTPHeaderField: "X-Lifebase-Principal"),
      let workspace = http.value(forHTTPHeaderField: "X-Lifebase-Workspace"),
      identity == nil || identity == who, tenant == nil || tenant == workspace
    else { throw BridgeError.permission }
    identity = who
    tenant = workspace
    return try JSONDecoder().decode(T.self, from: bytes)
  }
  struct Page: Decodable {
    let items: [Record]
    let next: String?
  }
  func records(_ source: Source) async throws -> [UUID: Record] {
    var result: [UUID: Record] = [:]
    var cursor: String?
    repeat {
      var query = [
        URLQueryItem(name: "kind", value: source.kind), URLQueryItem(name: "limit", value: "500"),
      ]
      if let cursor { query.append(URLQueryItem(name: "after", value: cursor)) }
      let page: Page = try await request(base.appending(queryItems: query))
      for row in page.items where row.folderPath == source.folder { result[row.id] = row }
      cursor = page.next
    } while cursor != nil
    return result
  }
  func sync(_ source: Source, apple: Apple, twoWay: Bool) async throws -> String {
    defer { session.finishTasksAndInvalidate() }
    let definitions: [Collection] = try await request(
      base.deletingLastPathComponent().appending(path: "objects"))
    guard let collection = definitions.first(where: { $0.slug == source.kind }) else {
      throw BridgeError.permission
    }
    let timed = try collection.supportsTime(for: source)
    let remote = try await records(source)
    let local = try await apple.items(source)
    let store = try FileManager.default.url(
      for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true
    ).appending(path: "LifebaseBridge")
    try FileManager.default.createDirectory(
      at: store, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
    let namespace = digest(
      [base.absoluteString, identity ?? "", tenant ?? "", source.kind, source.id].joined(
        separator: "\n"))
    let file = store.appending(path: namespace + ".json")
    let tracked = FileManager.default.fileExists(atPath: file.path)
    // A lost state file is not a new pairing. Re-importing both sides
    // here would duplicate the entire source on the next sync.
    guard tracked || remote.isEmpty else { throw BridgeError.conflict }
    var links =
      tracked ? try JSONDecoder().decode([String: Link].self, from: Data(contentsOf: file)) : [:]
    var count = 0
    var conflicts = 0
    func remember(_ item: Item, _ record: Record) throws {
      links[digest(item.id)] = Link(
        record: record.id, version: record.version, fingerprint: item.fingerprint)
      try JSONEncoder().encode(links).write(to: file, options: .atomic)
      count += 1
    }
    for item in local {
      let link = links[digest(item.id)]
      let old = link.flatMap { remote[$0.record] }
      switch Change.plan(
        item, link, version: old?.version, rich: old?.doc != nil,
        allowDownload: twoWay && !source.notes)
      {
      case .unchanged: continue
      case .conflict: conflicts += 1
      case .download:
        guard let old else { throw BridgeError.conflict }
        try remember(apple.save(old, source: source, prior: item, timed: timed), old)
      case .upload:
        let url = old.map { base.appending(path: $0.id.uuidString.lowercased()) } ?? base
        let saved: Record = try await request(
          url, body: Mutation(item, source: source, prior: old, timed: timed),
          once: old == nil ? digest(namespace + item.id) : nil)
        try remember(item, saved)
      }
    }
    if twoWay && !source.notes {
      let known = Set(links.values.map(\.record))
      for record in remote.values where !known.contains(record.id) && record.doc == nil {
        try remember(apple.save(record, source: source, prior: nil, timed: timed), record)
      }
    }
    return "\(count) synced · \(conflicts) conflicts"
  }
}
