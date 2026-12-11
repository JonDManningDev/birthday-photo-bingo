export const sessionCookie = '__Host-bingo_session'

export function teamSessionToken(cookie?: string) {
  const entry = cookie?.split(';').map(part => part.trim()).find(part => part.startsWith(sessionCookie + '='))
  return entry?.slice(sessionCookie.length + 1)
}
