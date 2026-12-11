export function readStoredValue(key: string) {
  try { return localStorage.getItem(key) } catch { return null }
}
export function storeValue(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key)
    else localStorage.setItem(key, value)
  } catch { /* The current page still works without persistence. */ }
}
