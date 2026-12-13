// Client for the Python API in api/ (AWS SAM: API Gateway + Lambda).

export interface HealthResponse {
  status: 'ok'
  service: string
  version: string
  environment: string
}

export interface Account {
  userId: string
  phone: string
  createdAt: string
  lastSignInAt: string
}

export interface ApiTokens {
  accessToken: string
  idToken: string
  refreshToken: string
  /** Seconds until the access token expires. */
  expiresIn: number
}

export type StartResult =
  { flow: 'signup'; phone: string } | { flow: 'signin'; phone: string; session: string }

export interface VerifyResult {
  tokens: ApiTokens
  account: Account
}

/** An error from the API: `code` is the API's error code, or "network" when it was unreachable. */
export class ApiError extends Error {
  constructor(
    public readonly code: string,
    public readonly status: number,
  ) {
    super(code)
    this.name = 'ApiError'
  }
}

export function apiBaseUrl(): string | undefined {
  const url = import.meta.env.VITE_API_URL?.trim()
  return url ? url.replace(/\/+$/, '') : undefined
}

export async function getHealth(fetchImpl: typeof fetch = fetch): Promise<HealthResponse> {
  const base = apiBaseUrl()
  if (!base) throw new Error('VITE_API_URL is not set')
  const res = await fetchImpl(`${base}/health`, { headers: { Accept: 'application/json' } })
  if (!res.ok) throw new Error(`Python API answered ${res.status}`)
  return (await res.json()) as HealthResponse
}

async function request<T>(path: string, init: RequestInit, fetchImpl: typeof fetch): Promise<T> {
  const base = apiBaseUrl()
  if (!base) throw new ApiError('not_configured', 0)
  let res: Response
  try {
    res = await fetchImpl(`${base}${path}`, {
      ...init,
      headers: { Accept: 'application/json', ...init.headers },
    })
  } catch {
    throw new ApiError('network', 0)
  }
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>
  if (!res.ok) {
    const code =
      typeof body.error === 'string'
        ? body.error
        : res.status === 401
          ? 'unauthorized'
          : `http_${res.status}`
    throw new ApiError(code, res.status)
  }
  return body as T
}

function post(body: unknown): RequestInit {
  return {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }
}

/** Text a sign-in code to a US number (E.164). */
export function authStart(phone: string, fetchImpl: typeof fetch = fetch) {
  return request<StartResult>('/auth/start', post({ phone }), fetchImpl)
}

export function authVerify(start: StartResult, code: string, fetchImpl: typeof fetch = fetch) {
  return request<VerifyResult>('/auth/verify', post({ ...start, code }), fetchImpl)
}

export function authRefresh(refreshToken: string, fetchImpl: typeof fetch = fetch) {
  return request<{ tokens: ApiTokens }>('/auth/refresh', post({ refreshToken }), fetchImpl)
}

export function authSignOut(refreshToken: string, fetchImpl: typeof fetch = fetch) {
  return request<{ status: string }>('/auth/sign-out', post({ refreshToken }), fetchImpl)
}

export function getMe(accessToken: string, fetchImpl: typeof fetch = fetch) {
  return request<{ account: Account }>('/me', { headers: bearer(accessToken) }, fetchImpl)
}

export interface Workspace {
  id: string
  name: string
  createdAt: string
  updatedAt: string
}

function bearer(accessToken: string): Record<string, string> {
  return { Authorization: `Bearer ${accessToken}` }
}

export function listWorkspaces(accessToken: string, fetchImpl: typeof fetch = fetch) {
  return request<{ workspaces: Workspace[] }>(
    '/workspaces',
    { headers: bearer(accessToken) },
    fetchImpl,
  )
}

export function createWorkspace(
  accessToken: string,
  name: string,
  fetchImpl: typeof fetch = fetch,
) {
  const init = post({ name })
  return request<{ workspace: Workspace }>(
    '/workspaces',
    { ...init, headers: { ...init.headers, ...bearer(accessToken) } },
    fetchImpl,
  )
}

export function getWorkspace(accessToken: string, id: string, fetchImpl: typeof fetch = fetch) {
  return request<{ workspace: Workspace }>(
    `/workspaces/${encodeURIComponent(id)}`,
    { headers: bearer(accessToken) },
    fetchImpl,
  )
}

export function renameWorkspace(
  accessToken: string,
  id: string,
  name: string,
  fetchImpl: typeof fetch = fetch,
) {
  return request<{ workspace: Workspace }>(
    `/workspaces/${encodeURIComponent(id)}`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', ...bearer(accessToken) },
      body: JSON.stringify({ name }),
    },
    fetchImpl,
  )
}

export interface Deck {
  id: string
  workspaceId: string
  name: string
  description: string
  cardCount: number
  createdAt: string
  updatedAt: string
}

export interface DeckFields {
  name?: string
  description?: string
}

function jsonWithToken(accessToken: string, method: string, body: unknown): RequestInit {
  return {
    method,
    headers: { 'Content-Type': 'application/json', ...bearer(accessToken) },
    body: JSON.stringify(body),
  }
}

function decksPath(workspaceId: string, deckId?: string): string {
  const base = `/workspaces/${encodeURIComponent(workspaceId)}/decks`
  return deckId ? `${base}/${encodeURIComponent(deckId)}` : base
}

export function listDecks(
  accessToken: string,
  workspaceId: string,
  fetchImpl: typeof fetch = fetch,
) {
  return request<{ decks: Deck[] }>(
    decksPath(workspaceId),
    { headers: bearer(accessToken) },
    fetchImpl,
  )
}

export function createDeck(
  accessToken: string,
  workspaceId: string,
  fields: DeckFields,
  fetchImpl: typeof fetch = fetch,
) {
  return request<{ deck: Deck }>(
    decksPath(workspaceId),
    jsonWithToken(accessToken, 'POST', fields),
    fetchImpl,
  )
}

export function getDeck(
  accessToken: string,
  workspaceId: string,
  deckId: string,
  fetchImpl: typeof fetch = fetch,
) {
  return request<{ deck: Deck }>(
    decksPath(workspaceId, deckId),
    { headers: bearer(accessToken) },
    fetchImpl,
  )
}

export function updateDeck(
  accessToken: string,
  workspaceId: string,
  deckId: string,
  fields: DeckFields,
  fetchImpl: typeof fetch = fetch,
) {
  return request<{ deck: Deck }>(
    decksPath(workspaceId, deckId),
    jsonWithToken(accessToken, 'PATCH', fields),
    fetchImpl,
  )
}

const MESSAGES: Record<string, string> = {
  invalid_deck_name: 'Give the deck a name of up to 100 characters.',
  invalid_description: 'Keep the description to 280 characters.',
  deck_name_taken: 'This workspace already has a deck with that name.',
  deck_limit: 'This workspace has reached the limit of 200 decks.',
  deck_not_found: "That deck doesn't exist, or it isn't yours.",
  invalid_name: 'Give the workspace a name of up to 60 characters.',
  workspace_limit: 'You have reached the limit of 25 workspaces.',
  workspace_not_found: "That workspace doesn't exist, or it isn't yours.",
  invalid_phone: 'Enter a 10-digit US phone number.',
  code_mismatch: "That code doesn't match. Check the text and try again.",
  code_expired: 'That code expired. Send a new one.',
  session_expired: 'That code expired. Send a new one.',
  too_many_attempts: 'Too many tries. Send a new code.',
  too_many_requests: 'Too many requests. Wait a minute, then try again.',
  sms_failed: "We couldn't text that number. Check it and try again.",
  network: "Can't reach Mochi. Check your connection and try again.",
  not_configured: 'Sign-in is not set up here (VITE_API_URL is missing).',
}

/** A sentence to show the user for an error from the API. */
export function errorMessage(err: unknown): string {
  if (err instanceof ApiError && MESSAGES[err.code]) return MESSAGES[err.code]!
  return 'Something went wrong. Please try again.'
}
