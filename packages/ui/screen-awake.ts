// Wake locks expire when the document is hidden. Reacquire only while the
// caller still wants to keep the screen on.
export function keepScreenAwake(unavailable: () => void) {
  if (!navigator.wakeLock) return
  let disposed = false,
    lock: WakeLockSentinel | undefined
  const acquire = () => {
    if (document.visibilityState === 'visible')
      void navigator.wakeLock
        .request('screen')
        .then((v) => {
          if (disposed) void v.release()
          else lock = v
        })
        .catch(unavailable)
  }
  acquire()
  document.addEventListener('visibilitychange', acquire)
  return () => {
    disposed = true
    document.removeEventListener('visibilitychange', acquire)
    void lock?.release()
  }
}
