// Client for the Python API in api/ (AWS SAM: API Gateway + Lambda). Calls made with the
// device token go to this browser instead (device-only use, see lib/device).

import { DEVICE_BASE, DEVICE_TOKEN, deviceFetch } from './device'
import type { CardStyle, PublishedDeck } from './types'
export type { CardStyle, PublishedDeck } from './types'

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
  /** In the admins group: may publish decks to the Library. */
  admin?: boolean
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
  const device =
    (init.headers as Record<string, string> | undefined)?.Authorization === `Bearer ${DEVICE_TOKEN}`
  const base = device ? DEVICE_BASE : apiBaseUrl()
  if (device) fetchImpl = deviceFetch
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

/** How Study brings cards back in this workspace (the Repetition page). */
export interface Repetition {
  /** "Again" puts a card back this many cards later (1-10). */
  againGap: number
  /** Right answers in a row before a card counts as known (2-10). */
  knownStreak: number
  /** A known card still shows at least 1 round in this many (1-10; 1 = every round). */
  knownRarest: number
}

export interface Workspace {
  id: string
  name: string
  repetition: Repetition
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

export type ImageType = 'image/png' | 'image/jpeg'

export interface ImageUpload {
  id: string
  /** Post the file here as a form, with `fields` first. */
  url: string
  fields: Record<string, string>
}

/** Ask for a signed form to upload one image into a workspace. */
export function createImageUpload(
  accessToken: string,
  workspaceId: string,
  type: ImageType,
  fetchImpl: typeof fetch = fetch,
) {
  return request<{ upload: ImageUpload }>(
    `/workspaces/${encodeURIComponent(workspaceId)}/images`,
    jsonWithToken(accessToken, 'POST', { type }),
    fetchImpl,
  )
}

/** Upload the file with the signed form (straight to storage, not through the API). */
export async function uploadImage(
  upload: ImageUpload,
  file: Blob,
  fetchImpl: typeof fetch = fetch,
): Promise<void> {
  const form = new FormData()
  for (const [k, v] of Object.entries(upload.fields)) form.append(k, v)
  form.append('file', file) // the file goes last
  let res: Response
  // Device-only: the "upload" saves the image in this browser.
  if (upload.url.startsWith(DEVICE_BASE)) fetchImpl = deviceFetch
  try {
    res = await fetchImpl(upload.url, { method: 'POST', body: form })
  } catch {
    throw new ApiError('network', 0)
  }
  if (!res.ok) throw new ApiError('upload_failed', res.status)
}

/** Add up to 50 notes to a deck at once (importing a deck file). All or nothing. */
export function importNotes(
  accessToken: string,
  workspaceId: string,
  deckId: string,
  notes: NoteInput[],
  fetchImpl: typeof fetch = fetch,
) {
  return request<{ notes: number; cards: number }>(
    `${notesPath(workspaceId, deckId)}/import`,
    jsonWithToken(accessToken, 'POST', { notes }),
    fetchImpl,
  )
}

/** Have an uploaded image checked for content Maple doesn't allow. Refused images are deleted
 * (image_not_allowed); only a checked image can be saved on a card. */
export function checkImage(
  accessToken: string,
  workspaceId: string,
  imageId: string,
  fetchImpl: typeof fetch = fetch,
) {
  return request<{ status: string }>(
    `/workspaces/${encodeURIComponent(workspaceId)}/images/${encodeURIComponent(imageId)}/check`,
    jsonWithToken(accessToken, 'POST', {}),
    fetchImpl,
  )
}

/** Save a workspace's repetition settings, or with everyWorkspace, every workspace's. */
export function setRepetition(
  accessToken: string,
  id: string,
  repetition: Repetition,
  everyWorkspace = false,
  fetchImpl: typeof fetch = fetch,
) {
  return request<{ workspace: Workspace; updated: number }>(
    `/workspaces/${encodeURIComponent(id)}/repetition`,
    jsonWithToken(accessToken, 'PUT', { ...repetition, everyWorkspace }),
    fetchImpl,
  )
}

/** Delete a workspace and everything in it. */
export function deleteWorkspace(accessToken: string, id: string, fetchImpl: typeof fetch = fetch) {
  return request<{ status: 'deleted'; decks: number; cards: number }>(
    `/workspaces/${encodeURIComponent(id)}`,
    { method: 'DELETE', headers: bearer(accessToken) },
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

export interface NoteFields {
  front: string
  back: string
  /** Image ids, one per side at most (see createImageUpload). */
  frontImage?: string
  backImage?: string
}

/** Short-lived links to a note's images, by side. */
export interface NoteImages {
  front?: string
  back?: string
}

export interface CardSummary {
  id: string
  template: number
  /** The last answer was Again. Clears when answered right. */
  needsWork: boolean
  /** Every Again ever, to rank weak cards. */
  misses: number
  /** Right answers in a row since the last Again; long streaks sit some rounds out. */
  streak: number
}

export interface Note {
  id: string
  deckId: string
  style: CardStyle
  fields: NoteFields
  /** Links to show the images (they stop working after a few hours; reload the note). */
  images: NoteImages
  tags: string[]
  cards: CardSummary[]
  createdAt: string
  updatedAt: string
}

export interface NoteInput {
  style?: CardStyle
  /** An image field set to null removes that side's image. */
  fields?: { front?: string; back?: string; frontImage?: string | null; backImage?: string | null }
  tags?: string[]
}

/** A card as studied: its summary plus the note's content. */
export interface StudyCard extends CardSummary {
  style: CardStyle
  fields: NoteFields
  images: NoteImages
  tags: string[]
  /** Multiple-choice options (one is the answer), or null to study with Show answer. */
  choices: string[] | null
  /** The same, studying reversed (answering with the other side). */
  reversedChoices: string[] | null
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

/**
 * Record an answer, for "needs work". To take one back, send the same `again` with `undo`
 * and what needsWork was before.
 */
export function answerCard(
  accessToken: string,
  workspaceId: string,
  deckId: string,
  cardId: string,
  body: { again: boolean; undo?: boolean; needsWorkBefore?: boolean; streakBefore?: number },
  fetchImpl: typeof fetch = fetch,
) {
  return request<{ card: CardSummary; needsWorkBefore: boolean; streakBefore: number }>(
    `${decksPath(workspaceId, deckId)}/cards/${encodeURIComponent(cardId)}/answer`,
    jsonWithToken(accessToken, 'POST', body),
    fetchImpl,
  )
}

/** Start a deck fresh: forget which cards need work and how often each was missed. */
/** Move a deck, with its cards, progress and images, to another workspace. It keeps its id;
 * a name the other workspace already has becomes "Name (2)". */

/** The published Library: open to everyone, no sign-in. */
export function getLibrary(fetchImpl: typeof fetch = fetch) {
  return request<{ decks: PublishedDeck[] }>('/library', { method: 'GET' }, fetchImpl)
}

/** Copy one of your decks into the Library, or update the copy (admins only). */
export function publishDeck(
  accessToken: string,
  workspaceId: string,
  deckId: string,
  body: { topic: string; name: string; description: string },
  fetchImpl: typeof fetch = fetch,
) {
  return request<{ deck: PublishedDeck; skipped: number; updated: boolean }>(
    `${decksPath(workspaceId, deckId)}/publish`,
    jsonWithToken(accessToken, 'POST', body),
    fetchImpl,
  )
}

/** Take a deck out of the Library (admins only). Copies people added stay theirs. */
export function unpublishDeck(accessToken: string, id: string, fetchImpl: typeof fetch = fetch) {
  return request<{ status: string }>(
    `/library/${encodeURIComponent(id)}`,
    { method: 'DELETE', headers: bearer(accessToken) },
    fetchImpl,
  )
}

export function moveDeck(
  accessToken: string,
  workspaceId: string,
  deckId: string,
  toWorkspaceId: string,
  fetchImpl: typeof fetch = fetch,
) {
  return request<{ deck: Deck }>(
    `${decksPath(workspaceId, deckId)}/move`,
    jsonWithToken(accessToken, 'POST', { workspaceId: toWorkspaceId }),
    fetchImpl,
  )
}

export function resetDeck(
  accessToken: string,
  workspaceId: string,
  deckId: string,
  fetchImpl: typeof fetch = fetch,
) {
  return request<{ cleared: number }>(
    `${decksPath(workspaceId, deckId)}/reset`,
    jsonWithToken(accessToken, 'POST', {}),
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
  reversed = false,
  fetchImpl: typeof fetch = fetch,
) {
  // Reversed study asks a front/back card with its other side (askedTemplate in lib/cards).
  const body = reversed ? { answer, reversed } : { answer }
  return request<GradeResult>(
    `${decksPath(workspaceId, deckId)}/cards/${encodeURIComponent(cardId)}/grade`,
    // The learner is waiting: give up after 12 seconds and use the local check.
    { ...jsonWithToken(accessToken, 'POST', body), signal: AbortSignal.timeout(12_000) },
    fetchImpl,
  )
}

const MESSAGES: Record<string, string> = {
  invalid_image: "That image couldn't be used. Try adding it again.",
  upload_failed: "The image didn't upload. Try a smaller one, or try again.",
  image_not_allowed:
    "This image can't be used in Maple. Images can't show explicit content, graphic violence or hate symbols.",
  invalid_repetition: 'Those settings are out of range. Reload the page and try again.',
  front_required: 'Write something on the front.',
  cloze_required: 'Add at least one cloze deletion, like {{c1::Paris}}.',
  invalid_cloze: 'Cloze numbers go from c1 to c100.',
  empty_cloze: 'Each cloze deletion needs some text, like {{c1::Paris}}.',
  back_required: 'A reversed card needs a back too, since it asks with the back.',
  invalid_front: 'Keep the front to 5,000 characters.',
  invalid_back: 'Keep the back to 5,000 characters.',
  invalid_tags: 'Tags can be up to 60 characters each, with at most 30 tags.',
  invalid_style: 'Choose a card style.',
  note_not_found: "That card doesn't exist, or it isn't yours.",
  card_not_found: "That card doesn't exist anymore.",
  invalid_rating: 'Choose Again or Got it.',
  invalid_answer: 'Type an answer of up to 500 characters.',
  grading_unavailable: "Couldn't check that answer with Claude.",
  nothing_to_check: 'This card has no answer to check.',
  invalid_deck_name: 'Give the deck a name of up to 100 characters.',
  invalid_description: 'Keep the description to 280 characters.',
  deck_name_taken: 'This workspace already has a deck with that name.',
  forbidden: 'Only Maple admins can do that.',
  invalid_topic: 'Choose a topic.',
  nothing_to_publish: 'Add cards with text before publishing this deck.',
  deck_too_large: 'Decks of up to 1,000 cards can be published.',
  library_deck_not_found: 'That deck isn’t in the Library anymore.',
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
  network: "Can't reach Maple. Check your connection and try again.",
  not_configured: 'Sign-in is not set up here (VITE_API_URL is missing).',
}

/** A sentence to show the user for an error from the API. */
export function errorMessage(err: unknown): string {
  if (err instanceof ApiError && MESSAGES[err.code]) return MESSAGES[err.code]!
  return 'Something went wrong. Please try again.'
}
