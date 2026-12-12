import {sessionSeconds} from './membership.js'

export const sessionCookie = '__Host-bingo_session'

export const hostCookie = '__Host-bingo_host_session'

export function teamSessionToken(cookie?: string) {
  return cookieValue(sessionCookie, cookie)
}

export function cookieValue(name: string, cookie?: string) {
  const entry = cookie?.split(';').map(part => part.trim()).find(part => part.startsWith(name + '='))
  return entry?.slice(name.length + 1)
}

export function teamCookie(token = '') {
  return `${sessionCookie}=${token}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=${token ? sessionSeconds : 0}`
}
