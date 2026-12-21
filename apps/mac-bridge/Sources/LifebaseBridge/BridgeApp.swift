import Security
import SwiftUI

@main struct BridgeApp: App {
  var body: some Scene {
    MenuBarExtra("Lifebase Bridge", systemImage: "square.3.layers.3d") {
      BridgeView()
    }.menuBarExtraStyle(.window)
  }
}

struct BridgeView: View {
  @AppStorage("server") private var server = ""
  @AppStorage("selected") private var selection = ""
  @State private var key = ""
  @State private var sources: [Source] = []
  @State private var report = "Choose a source to connect."
  @State private var busy = false
  @State private var twoWay = false
  @State private var apple = Apple()

  private func perform(_ action: @escaping @MainActor () async throws -> String) {
    busy = true
    Task {
      defer { busy = false }
      do { report = try await action() } catch let error as BridgeError {
        report = "Check \(error.rawValue) and try again."
      } catch { report = "Sync failed. Check the server and local permissions." }
    }
  }
  var body: some View {
    VStack(alignment: .leading, spacing: 12) {
      Text("Lifebase Bridge").font(.headline)
      TextField("https://lifebase.example.org", text: $server)
      SecureField("Scoped REST key (saved in Keychain)", text: $key)
      HStack {
        Button("Reminder lists") {
          perform {
            sources = try await apple.lists()
            twoWay = false
            return "Choose a reminder list."
          }
        }
        Button("Notes folders") {
          perform {
            sources = try apple.notes(nil)
            twoWay = false
            return "Import unlocked note text only."
          }
        }
      }
      if !sources.isEmpty {
        Picker("Source", selection: $selection) {
          Text("Choose…").tag("")
          ForEach(sources) { source in Text(source.title).tag(source.id) }
        }.onChange(of: selection) { _, _ in twoWay = false }
      }
      if let source = sources.first(where: { $0.id == selection }) {
        Text("Destination: \(source.kind) / \(source.folder)").font(.caption)
        if !source.notes {
          Toggle("Also write changes to this reminder list", isOn: $twoWay)
        }
        Button("Sync now") {
          perform {
            let address = server.trimmingCharacters(in: .whitespacesAndNewlines)
            let token = key.isEmpty ? try Keychain.load(address) : key
            let api = try Server(address, token: token)
            if !key.isEmpty {
              try Keychain.store(key, host: address)
              key = ""
            }
            return try await api.sync(source, apple: apple, twoWay: twoWay)
          }
        }.buttonStyle(.borderedProminent)
      }
      Text(busy ? "Working…" : report).font(.callout).foregroundStyle(.secondary)
      Divider()
      HStack {
        Button("Forget key") {
          SecItemDelete(Keychain.query(server) as CFDictionary)
          key = ""
          report = "Removed local key."
        }
        Spacer()
        Button("Quit") { NSApplication.shared.terminate(nil) }
      }
    }.padding().frame(width: 360).disabled(busy)
  }
}
