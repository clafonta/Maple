import { beforeEach, describe, expect, it } from 'vitest'
import {
  SESSION_KEY,
  clearSession,
  loadSession,
  needsRefresh,
  saveSession,
  tokensFromApi,
  type StoredSession,
} from '../session'

const account = {
  userId: 'user-1',
  phone: '+14155550134',
  createdAt: '2026-12-13T00:00:00Z',
  lastSignInAt: '2026-12-13T00:00:00Z',
}

const session: StoredSession = {
  tokens: tokensFromApi(
    { accessToken: 'at', idToken: 'it', refreshToken: 'rt', expiresIn: 3600 },
    1_000,
  ),
  account,
}

beforeEach(() => localStorage.clear())

describe('tokensFromApi', () => {
  it('turns expiresIn seconds into an absolute expiry', () => {
    expect(session.tokens.expiresAt).toBe(1_000 + 3_600_000)
  })
})

describe('needsRefresh', () => {
  it('is false well before expiry and true within the last minute', () => {
    expect(needsRefresh(session.tokens, 1_000)).toBe(false)
    expect(needsRefresh(session.tokens, session.tokens.expiresAt - 30_000)).toBe(true)
    expect(needsRefresh(session.tokens, session.tokens.expiresAt + 1)).toBe(true)
  })
})

describe('localStorage', () => {
  it('round-trips a session', () => {
    saveSession(session)
    expect(loadSession()).toEqual(session)
  })

  it('clears it', () => {
    saveSession(session)
    clearSession()
    expect(loadSession()).toBeNull()
  })

  it('ignores corrupt or incomplete data', () => {
    localStorage.setItem(SESSION_KEY, '{not json')
    expect(loadSession()).toBeNull()
    localStorage.setItem(SESSION_KEY, JSON.stringify({ tokens: { accessToken: 'at' } }))
    expect(loadSession()).toBeNull()
  })
})
