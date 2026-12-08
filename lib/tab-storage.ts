// The tab's sessionStorage, where a form keeps its draft: Back, a reload or a
// trip to WhatsApp keeps what was typed, and it dies with the tab. Nothing
// here throws: with storage blocked or full, the form carries on without one.

export function tabStorage(): Storage | null {
  try {
    return window.sessionStorage
  } catch {
    return null
  }
}

// What `read` makes of the stored text, which is null when there is none or
// storage is blocked. A throw on the way reads as nothing stored.
export function readTabItem<T>(key: string, read: (raw: string | null) => T | null): T | null {
  try {
    return read(tabStorage()?.getItem(key) ?? null)
  } catch {
    return null
  }
}

// Stores what `value` gives, or removes the key when it gives null.
export function writeTabItem(key: string, value: () => string | null): void {
  try {
    const store = tabStorage()
    if (!store) return
    const text = value()
    if (text === null) store.removeItem(key)
    else store.setItem(key, text)
  } catch {
    // Storage full or blocked: nothing kept.
  }
}

export function removeTabItem(key: string): void {
  try {
    tabStorage()?.removeItem(key)
  } catch {
    // Blocked storage holds nothing to remove.
  }
}
