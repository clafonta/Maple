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
  /** New cards introduced per day when studying this deck (default 20). */
  newPerDay: number
  createdAt: string
  updatedAt: string
}

export interface DeckFields {
  name?: string
  description?: string
  newPerDay?: number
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

export type CardStyle = 'basic' | 'basic_reversed' | 'cloze'
export type CardStatus = 'new' | 'learning' | 'relearning' | 'review'

export interface NoteFields {
  front: string
  back: string
}

export interface CardSummary {
  id: string
  template: number
  status: CardStatus
  due: string | null
  /** The last answer, in Study or Practice, was Again. Clears when answered right. */
  needsWork: boolean
  /** Every Again ever, to rank weak cards. */
  misses: number
}

export interface Note {
  id: string
  deckId: string
  style: CardStyle
  fields: NoteFields
  tags: string[]
  /** Set for notes imported with a GUID (from Anki); exports use it. */
  guid?: string
  cards: CardSummary[]
  createdAt: string
  updatedAt: string
}

export interface NoteInput {
  style?: CardStyle
  fields?: Partial<NoteFields>
  tags?: string[]
}

/** 1 Again, 2 Hard, 3 Good, 4 Easy */
export type Rating = 1 | 2 | 3 | 4

export interface StudyCard extends CardSummary {
  style: CardStyle
  fields: NoteFields
  tags: string[]
  /** When the card would next be due for each rating, keyed "1".."4". */
  intervals: Record<string, string>
  /** Multiple-choice options (one is the answer), or null to study with Show answer. */
  choices: string[] | null
}

export interface StudyState {
  counts: { new: number; learning: number; review: number }
  card: StudyCard | null
  nextDueAt: string | null
  now: string
}

function notesPath(workspaceId: string, deckId: string, noteId?: string): string {
  const base = `${decksPath(workspaceId, deckId)}/notes`
  return noteId ? `${base}/${encodeURIComponent(noteId)}` : base
}

export function listNotes(
  accessToken: string,
  workspaceId: string,
  deckId: string,
  fetchImpl: typeof fetch = fetch,
) {
  return request<{ notes: Note[] }>(
    notesPath(workspaceId, deckId),
    { headers: bearer(accessToken) },
    fetchImpl,
  )
}

export function getNote(
  accessToken: string,
  workspaceId: string,
  deckId: string,
  noteId: string,
  fetchImpl: typeof fetch = fetch,
) {
  return request<{ note: Note }>(
    notesPath(workspaceId, deckId, noteId),
    { headers: bearer(accessToken) },
    fetchImpl,
  )
}

export function createNote(
  accessToken: string,
  workspaceId: string,
  deckId: string,
  input: NoteInput,
  fetchImpl: typeof fetch = fetch,
) {
  return request<{ note: Note }>(
    notesPath(workspaceId, deckId),
    jsonWithToken(accessToken, 'POST', input),
    fetchImpl,
  )
}

export function updateNote(
  accessToken: string,
  workspaceId: string,
  deckId: string,
  noteId: string,
  input: NoteInput,
  fetchImpl: typeof fetch = fetch,
) {
  return request<{ note: Note }>(
    notesPath(workspaceId, deckId, noteId),
    jsonWithToken(accessToken, 'PATCH', input),
    fetchImpl,
  )
}

export function deleteNote(
  accessToken: string,
  workspaceId: string,
  deckId: string,
  noteId: string,
  fetchImpl: typeof fetch = fetch,
) {
  return request<{ status: string }>(
    notesPath(workspaceId, deckId, noteId),
    { method: 'DELETE', headers: bearer(accessToken) },
    fetchImpl,
  )
}

/** Take back a card's latest rating; returns the study state with that card next. */
export function undoReview(
  accessToken: string,
  workspaceId: string,
  deckId: string,
  cardId: string,
  tz: string,
  fetchImpl: typeof fetch = fetch,
) {
  return request<StudyState>(
    `${decksPath(workspaceId, deckId)}/cards/${encodeURIComponent(cardId)}/undo`,
    jsonWithToken(accessToken, 'POST', { tz }),
    fetchImpl,
  )
}

/**
 * Record a Practice answer for "needs work" (the schedule doesn't change). To take one back,
 * send the same `again` with `undo` and what needsWork was before.
 */
export function practiceAnswer(
  accessToken: string,
  workspaceId: string,
  deckId: string,
  cardId: string,
  body: { again: boolean; undo?: boolean; needsWorkBefore?: boolean },
  fetchImpl: typeof fetch = fetch,
) {
  return request<{ card: CardSummary; needsWorkBefore: boolean }>(
    `${decksPath(workspaceId, deckId)}/cards/${encodeURIComponent(cardId)}/practice`,
    jsonWithToken(accessToken, 'POST', body),
    fetchImpl,
  )
}

export interface GradeResult {
  verdict: 'correct' | 'close' | 'wrong'
  /** One short sentence for the learner. */
  feedback: string
}

/** Claude's verdict on a typed answer: same meaning counts ("B" for "the letter B"). */
export function gradeAnswer(
  accessToken: string,
  workspaceId: string,
  deckId: string,
  cardId: string,
  answer: string,
  fetchImpl: typeof fetch = fetch,
) {
  return request<GradeResult>(
    `${decksPath(workspaceId, deckId)}/cards/${encodeURIComponent(cardId)}/grade`,
    // The learner is waiting: give up after 12 seconds and use the local check.
    { ...jsonWithToken(accessToken, 'POST', { answer }), signal: AbortSignal.timeout(12_000) },
    fetchImpl,
  )
}

export type DuplicateMode = 'update' | 'skip' | 'add'

export interface ImportRow {
  front: string
  back: string
  tags?: string[]
  guid?: string
}

export interface ImportResult {
  added: number
  updated: number
  unchanged: number
  skipped: number
  /** Rows the API refused, by their index in the batch sent. */
  errors: { index: number; error: string }[]
}

/** Import up to 100 notes into a deck (the screen sends a file in batches). */
export function importNotes(
  accessToken: string,
  workspaceId: string,
  deckId: string,
  batch: { style: CardStyle; duplicates: DuplicateMode; notes: ImportRow[] },
  fetchImpl: typeof fetch = fetch,
) {
  return request<ImportResult>(
    `${notesPath(workspaceId, deckId)}/import`,
    jsonWithToken(accessToken, 'POST', batch),
    fetchImpl,
  )
}

export function getStudy(
  accessToken: string,
  workspaceId: string,
  deckId: string,
  tz: string,
  fetchImpl: typeof fetch = fetch,
  first?: string,
) {
  // first: a new card to start with (Study now after adding it).
  const q = new URLSearchParams(first ? { tz, first } : { tz }).toString()
  return request<StudyState>(
    `${decksPath(workspaceId, deckId)}/study?${q}`,
    { headers: bearer(accessToken) },
    fetchImpl,
  )
}

export function reviewCard(
  accessToken: string,
  workspaceId: string,
  deckId: string,
  cardId: string,
  review: { rating: Rating; tz: string; durationMs?: number },
  fetchImpl: typeof fetch = fetch,
) {
  return request<StudyState>(
    `${decksPath(workspaceId, deckId)}/cards/${encodeURIComponent(cardId)}/review`,
    jsonWithToken(accessToken, 'POST', review),
    fetchImpl,
  )
}

const MESSAGES: Record<string, string> = {
  front_required: 'Write something on the front.',
  cloze_required: 'Add at least one cloze deletion, like {{c1::Paris}}.',
  invalid_cloze: 'Cloze numbers go from c1 to c100.',
  empty_cloze: 'Each cloze deletion needs some text, like {{c1::Paris}}.',
  invalid_guid: 'The GUID column has a value Anki would not write.',
  back_required: 'A reversed card needs a back too, since it asks with the back.',
  invalid_front: 'Keep the front to 5,000 characters.',
  invalid_back: 'Keep the back to 5,000 characters.',
  invalid_tags: 'Tags can be up to 60 characters each, with at most 30 tags.',
  invalid_style: 'Choose a card style.',
  note_not_found: "That card doesn't exist, or it isn't yours.",
  card_not_found: "That card doesn't exist anymore.",
  card_changed: 'This card was just reviewed somewhere else. Loading the next one.',
  invalid_rating: 'Choose Again, Hard, Good or Easy.',
  invalid_new_per_day: 'New cards per day must be a whole number from 0 to 9,999.',
  undo_unavailable: "That rating can't be undone anymore.",
  invalid_answer: 'Type an answer of up to 500 characters.',
  grading_unavailable: "Couldn't check that answer with Claude.",
  nothing_to_check: 'This card has no answer to check.',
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
