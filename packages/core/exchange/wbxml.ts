// MS-ASWBXML: high byte = code page, low byte = tag token.
export const tag = {
  Sync: 5,
  Responses: 6,
  Add: 7,
  Change: 8,
  Delete: 9,
  Fetch: 10,
  Key: 11,
  ClientId: 12,
  ServerId: 13,
  Status: 14,
  Collection: 15,
  Class: 16,
  CollectionId: 18,
  GetChanges: 19,
  MoreAvailable: 20,
  WindowSize: 21,
  Commands: 22,
  Options: 23,
  Collections: 28,
  ApplicationData: 29,
  Birthday: 0x108,
  BusinessPhone: 0x113,
  Company: 0x119,
  Email: 0x11b,
  FileAs: 0x11e,
  FirstName: 0x11f,
  HomePhone: 0x127,
  JobTitle: 0x128,
  LastName: 0x129,
  Mobile: 0x12b,
  TimeZone: 0x405,
  Attendees: 0x407,
  AllDay: 0x406,
  Stamp: 0x411,
  End: 0x412,
  Location: 0x417,
  Recurrence: 0x41b,
  Sensitivity: 0x425,
  Subject: 0x426,
  Start: 0x427,
  UID: 0x428,
  GetItemEstimate: 0x605,
  EstimateCollections: 0x607,
  EstimateCollection: 0x608,
  EstimateId: 0x60a,
  Estimate: 0x60c,
  EstimateResponse: 0x60d,
  EstimateStatus: 0x60e,
  DisplayName: 0x707,
  FolderId: 0x708,
  ParentId: 0x709,
  FolderType: 0x70a,
  FolderStatus: 0x70c,
  Changes: 0x70e,
  FolderAdd: 0x70f,
  FolderDelete: 0x710,
  FolderUpdate: 0x711,
  FolderKey: 0x712,
  FolderSync: 0x716,
  Count: 0x717,
  Complete: 0x90a,
  CompletedAt: 0x90b,
  Due: 0x90c,
  UtcDue: 0x90d,
  Importance: 0x90e,
  Repeat: 0x90f,
  TaskSubject: 0x920,
  Provision: 0xe05,
  Policies: 0xe06,
  Policy: 0xe07,
  PolicyType: 0xe08,
  PolicyStatus: 0xe0b,
  BodyPreference: 0x1105,
  BodyType: 0x1106,
  Body: 0x110a,
  Data: 0x110b,
  Size: 0x110c,
  Truncated: 0x110d,
  Attachments: 0x110e,
  Settings: 0x1205,
  SettingsStatus: 0x1206,
  DeviceInformation: 0x1216,
  NoteSubject: 0x1705,
  MessageClass: 0x1706,
  Modified: 0x1707,
} as const
export type Tag = (typeof tag)[keyof typeof tag]
export type Element = { id: number; value: string; children: Element[] }
export function node(id: Tag, content: string | number | Element[] = ''): Element {
  return Array.isArray(content)
    ? { id, value: '', children: content }
    : { id, value: String(content), children: [] }
}
export class InvalidMessage extends Error {}
function invalid(): never {
  throw new InvalidMessage('Invalid ActiveSync message')
}
export function child(parent: Element, id: Tag) {
  const found = parent.children.filter((x) => x.id === id)
  if (found.length > 1) invalid()
  return found[0]
}
export const field = (parent: Element, id: Tag) => child(parent, id)?.value
export function decode(bytes: Uint8Array): Element {
  const decoder = new TextDecoder('utf-8', { fatal: true })
  let pos = 0,
    page = 0,
    count = 0
  const read = () => bytes[pos++] ?? invalid()
  function length() {
    let n = 0
    for (let i = 0; i < 5; i++) {
      const b = read()
      n = n * 128 + (b & 127)
      if (!(b & 128)) return n
    }
    return invalid()
  }
  if (read() !== 3 || length() !== 1 || length() !== 106 || length() !== 0) invalid()
  const stack: Element[] = []
  let root: Element | undefined
  while (pos < bytes.length) {
    const code = read()
    const top = stack.at(-1)
    if (++count > 30000 || stack.length > 32) invalid()
    if (code === 0) {
      page = read()
      continue
    }
    if (code === 1) {
      if (!stack.pop()) invalid()
      continue
    }
    if (code === 3 || code === 195) {
      if (!top || top.children.length) invalid()
      const size = code === 3 ? bytes.indexOf(0, pos) - pos : length()
      if (size < 0 || pos + size > bytes.length) invalid()
      try {
        const value = decoder.decode(bytes.subarray(pos, pos + size))
        if (value.includes('\0')) invalid()
        top.value += value
      } catch {
        invalid()
      }
      pos += size + Number(code === 3)
      continue
    }
    if (code & 128 || (code & 63) < 5 || top?.value || (!top && root)) invalid()
    const el: Element = { id: (page << 8) | (code & 63), value: '', children: [] }
    if (top) top.children.push(el)
    else root = el
    if (code & 64) stack.push(el)
  }
  if (!root || stack.length) invalid()
  return root
}
export function encode(root: Element) {
  const chunks: Uint8Array[] = [Uint8Array.of(3, 1, 106, 0)]
  let page = 0
  function emit(el: Element) {
    if (page !== el.id >> 8) {
      page = el.id >> 8
      chunks.push(Uint8Array.of(0, page))
    }
    const content = el.children.length || el.value
    chunks.push(Uint8Array.of((el.id & 63) | (content ? 64 : 0)))
    if (el.value)
      chunks.push(Uint8Array.of(3), Buffer.from(el.value.replaceAll('\0', '')), Uint8Array.of(0))
    for (const c of el.children) emit(c)
    if (content) chunks.push(Uint8Array.of(1))
  }
  emit(root)
  return Buffer.concat(chunks)
}
