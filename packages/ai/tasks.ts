// Match one physical line at a time. Whitespace after a marker must never
// consume the next line or turn an empty checkbox into a task.
export function taskTitles(text: string) {
  const titles: string[] = []
  for (const match of text.matchAll(/^(?:- \[ \]|todo:|task:)(.+)$/gim)) {
    const title = match[1]?.trim()
    if (title) titles.push(title.slice(0, 300))
  }
  return titles
}
