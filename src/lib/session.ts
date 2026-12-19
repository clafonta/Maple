// The signed-in session, kept in localStorage so the next visit starts signed in.
// The refresh token (valid 90 days, rotated on every refresh) is what carries the session
// across visits; access tokens last an hour and are refreshed shortly before they expire.

import type { Account, ApiTokens } from './api'

export interface Tokens {
  accessToken: string
  idToken: string
  refreshToken: string
  /** Epoch milliseconds when the access token expires. */
  expiresAt: number
}

export interface StoredSession {
  tokens: Tokens
  account: Account
}

export const SESSION_KEY = 'maple.session'

export function tokensFromApi(t: ApiTokens, now: number = Date.now()): Tokens {
  return {
    accessToken: t.accessToken,
    idToken: t.idToken,
    refreshToken: t.refreshToken,
    expiresAt: now + t.expiresIn * 1000,
  }
}

/** True when the access token expires within skewMs (default one minute). */
export function needsRefresh(tokens: Tokens, now: number = Date.now(), skewMs = 60_000): boolean {
  return tokens.expiresAt - now <= skewMs
}

function isSession(value: unknown): value is StoredSession {
  const v = value as StoredSession | null
  return (
    !!v &&
    typeof v.tokens?.accessToken === 'string' &&
    typeof v.tokens?.refreshToken === 'string' &&
    typeof v.tokens?.expiresAt === 'number' &&
    typeof v.account?.userId === 'string'
  )
}

export function loadSession(storage: Storage = localStorage): StoredSession | null {
  try {
    const parsed: unknown = JSON.parse(storage.getItem(SESSION_KEY) ?? 'null')
    return isSession(parsed) ? parsed : null
  } catch {
    return null
  }
}

export function saveSession(session: StoredSession, storage: Storage = localStorage): void {
  storage.setItem(SESSION_KEY, JSON.stringify(session))
}

export function clearSession(storage: Storage = localStorage): void {
  storage.removeItem(SESSION_KEY)
}
