export interface SearchEntry {
  title: string
  href: string
  text: string
}
export function match(entries: SearchEntry[], input: string) {
  const words = input.toLowerCase().trim().split(/\s+/).filter(Boolean)
  if (!words.length) return []
  return entries
    .flatMap((entry) => {
      const title = entry.title.toLowerCase()
      const text = entry.text.toLowerCase()
      if (!words.every((word) => title.includes(word) || text.includes(word))) return []
      const rank = words.filter((word) => title.includes(word)).length
      const at = words.map((word) => text.indexOf(word)).find((index) => index >= 0) ?? 0
      const start = Math.max(0, at - 40)
      return [
        {
          ...entry,
          rank,
          snippet:
            (start ? '…' : '') +
            entry.text.slice(start, start + 155).trim() +
            (start + 155 < text.length ? '…' : ''),
        },
      ]
    })
    .sort((a, b) => b.rank - a.rank)
    .slice(0, 10)
}
