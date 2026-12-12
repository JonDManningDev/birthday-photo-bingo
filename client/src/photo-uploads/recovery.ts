interface RecoveryPhoto {
  id: string
  scope: string
  spaceId: string
  jpeg: Blob
  expiresAt: number
}

// Wait for commit, not just a successful put. Quota failures can abort the transaction.
function changePhotos(change: (photos: IDBObjectStore) => void) {
  return new Promise<void>((resolve, reject) => {
    const open = indexedDB.open('bingo.recovery', 1)
    open.onupgradeneeded = () => open.result.createObjectStore('photos', {keyPath: 'id'})
    open.onerror = open.onblocked = reject
    open.onsuccess = () => {
      const db = open.result
      try {
        const tx = db.transaction('photos', 'readwrite')
        tx.oncomplete = () => resolve()
        tx.onabort = reject
        change(tx.objectStore('photos'))
      } catch (error) {
        reject(error)
      } finally {
        db.close()
      }
    }
  })
}

export function savePhoto(photo: RecoveryPhoto) {
  return changePhotos(photos => photos.put(photo)).then(() => true, () => false)
}

export function removePhoto(id: string) {
  return changePhotos(photos => photos.delete(id)).catch(() => {})
}

export function clearGameRecoveryPhotos(gameId: string) {
  return recoveryPhotos(gameId, null)
}

export async function recoveryPhotos(gameId: string, scope: string | null) {
  const saved = new Map<string, RecoveryPhoto>()
  await changePhotos(photos => {
    const request = photos.openCursor()
    request.onsuccess = () => {
      const cursor = request.result
      if (!cursor) return
      const photo: RecoveryPhoto = cursor.value
      const lostSession = photo.scope.startsWith(gameId + '.') && photo.scope !== scope
      if (lostSession || photo.expiresAt <= Date.now()) cursor.delete()
      else if (photo.scope === scope) saved.set(photo.spaceId, photo)
      cursor.continue()
    }
  }).catch(() => {})
  return saved
}
