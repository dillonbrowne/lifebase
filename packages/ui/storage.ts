// The property getter itself can throw in restricted browsers. Preferences are
// optional; callers that need persistence (such as a reload guard) check the result.
function storage(name: 'localStorage' | 'sessionStorage') {
  function access<T>(fn: (store: Storage) => T) {
    try {
      return fn(window[name])
    } catch {
      return undefined
    }
  }
  return {
    get: (key: string) => access((s) => s.getItem(key)) ?? null,
    set: (key: string, value: string | null) =>
      access((s) => {
        if (value === null) s.removeItem(key)
        else s.setItem(key, value)
        return true
      }) === true,
    access,
  }
}

export const deviceStorage = storage('localStorage')
export const tabStorage = storage('sessionStorage')
