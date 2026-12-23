/** Keep the screen on until the returned function runs. Does nothing where unsupported. */
export async function keepAwake() {
  // Older browsers have no wake lock, whatever the types say.
  const lock =
    'wakeLock' in navigator
      ? await navigator.wakeLock.request('screen').catch(() => undefined)
      : undefined
  return () => void lock?.release().catch(() => undefined)
}
