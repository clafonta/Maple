// The app-wide sign-in state. The session lives in localStorage (see session.ts) and in AWS:
// Cognito holds the user and the refresh token, DynamoDB holds the account (GET /me).
// Or, with no account, "device": Maple on this device only (lib/device), chosen on the home
// page and remembered in localStorage. Signing in leaves device mode; the decks saved on the
// device can then be moved to the account (MoveDeviceDecks).

import { reactive, readonly } from 'vue'
import { ApiError, authRefresh, authSignOut, getMe, type Account, type VerifyResult } from './api'
import { DEVICE_TOKEN } from './device'
import {
  SESSION_KEY,
  clearSession,
  loadSession,
  needsRefresh,
  saveSession,
  tokensFromApi,
  type Tokens,
} from './session'

type Status = 'loading' | 'signed-out' | 'signed-in' | 'device'

/** Set while using Maple without an account. */
export const DEVICE_KEY = 'maple.device'

const state = reactive<{ status: Status; account: Account | null }>({
  status: 'loading',
  account: null,
})

let tokens: Tokens | null = null
let refreshing: Promise<void> | null = null
let started = false

function persist() {
  if (tokens && state.account) saveSession({ tokens, account: state.account })
}

function signOutLocally() {
  tokens = null
  state.account = null
  state.status = 'signed-out'
  clearSession()
  localStorage.removeItem(DEVICE_KEY)
}

function adopt(session: ReturnType<typeof loadSession>) {
  if (session) {
    tokens = session.tokens
    state.account = session.account
    state.status = 'signed-in'
  } else {
    tokens = null
    state.account = null
    state.status = localStorage.getItem(DEVICE_KEY) ? 'device' : 'signed-out'
  }
}

function refresh(): Promise<void> {
  // One refresh at a time: refresh tokens rotate, so a second concurrent refresh would fail.
  refreshing ??= (async () => {
    try {
      const { tokens: next } = await authRefresh(tokens!.refreshToken)
      tokens = tokensFromApi(next)
      persist()
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) signOutLocally()
      throw err
    } finally {
      refreshing = null
    }
  })()
  return refreshing
}

/** A valid access token for API calls, refreshed first when it's about to expire. */
export async function accessToken(): Promise<string> {
  if (state.status === 'device') return DEVICE_TOKEN
  if (!tokens) throw new ApiError('signed_out', 401)
  if (needsRefresh(tokens)) await refresh()
  if (!tokens) throw new ApiError('signed_out', 401)
  return tokens.accessToken
}

/**
 * Call the API as the signed-in user. If the access token was rejected (expired early or
 * revoked), refresh once and retry; a failed refresh signs the user out.
 */
export async function authed<T>(call: (accessToken: string) => Promise<T>): Promise<T> {
  try {
    return await call(await accessToken())
  } catch (err) {
    if (!(err instanceof ApiError) || err.status !== 401 || !tokens) throw err
    await refresh()
    return call(await accessToken())
  }
}

/** Restore the session from localStorage, then sync the account from AWS. */
async function init() {
  if (started) return
  started = true

  // Another tab signed in or out: follow it.
  window.addEventListener('storage', (e) => {
    if (e.key === SESSION_KEY || e.key === DEVICE_KEY || e.key === null) adopt(loadSession())
  })

  adopt(loadSession())
  if (!tokens) return
  try {
    const { account } = await getMe(await accessToken())
    state.account = account
    persist()
  } catch (err) {
    // Signed out on the server (expired or revoked): drop the local session.
    // Offline or a server error: keep the cached account and try again next visit.
    if (err instanceof ApiError && err.status === 401) signOutLocally()
  }
}

/** Finish sign-in with the API's answer to POST /auth/verify. */
function completeSignIn(result: VerifyResult) {
  localStorage.removeItem(DEVICE_KEY)
  tokens = tokensFromApi(result.tokens)
  state.account = result.account
  state.status = 'signed-in'
  persist()
}

async function signOut() {
  const refreshToken = tokens?.refreshToken
  signOutLocally()
  if (refreshToken) {
    // Revoke on the server too; the local sign-out already happened either way.
    await authSignOut(refreshToken).catch(() => undefined)
  }
}

/** Use Maple without an account: everything is saved in this browser only. */
function startDevice() {
  localStorage.setItem(DEVICE_KEY, '1')
  state.status = 'device'
  // Ask the browser not to clear this site's storage when space runs low.
  void navigator.storage?.persist?.().catch(() => false)
}

/** Stop using Maple on this device only (after its data is deleted): back to signed out. */
function leaveDevice() {
  localStorage.removeItem(DEVICE_KEY)
  if (state.status === 'device') state.status = 'signed-out'
}

export function useAuth() {
  return { state: readonly(state), init, completeSignIn, signOut, startDevice, leaveDevice }
}
