import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  ApiError,
  authStart,
  authVerify,
  createDeck,
  createWorkspace,
  errorMessage,
  getHealth,
  getMe,
  gradeAnswer,
  renameWorkspace,
  updateDeck,
} from '../api'

afterEach(() => vi.unstubAllEnvs())

describe('getHealth', () => {
  it('calls /health on VITE_API_URL without a doubled slash', async () => {
    vi.stubEnv('VITE_API_URL', 'https://api.example.com/')
    const body = { status: 'ok', service: 'maple-api', version: '0.1.0', environment: 'test' }
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response(JSON.stringify(body), { status: 200 }))

    await expect(getHealth(fetchImpl)).resolves.toEqual(body)
    expect(fetchImpl).toHaveBeenCalledWith('https://api.example.com/health', expect.anything())
  })

  it('throws when VITE_API_URL is missing', async () => {
    vi.stubEnv('VITE_API_URL', '')
    await expect(getHealth(vi.fn<typeof fetch>())).rejects.toThrow('VITE_API_URL is not set')
  })

  it('throws on a non-2xx response', async () => {
    vi.stubEnv('VITE_API_URL', 'https://api.example.com')
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(new Response('nope', { status: 502 }))
    await expect(getHealth(fetchImpl)).rejects.toThrow('502')
  })
})

describe('auth requests', () => {
  it('posts the phone number to /auth/start', async () => {
    vi.stubEnv('VITE_API_URL', 'https://api.example.com')
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response(JSON.stringify({ flow: 'signup', phone: '+14155550134' })))

    await expect(authStart('+14155550134', fetchImpl)).resolves.toEqual({
      flow: 'signup',
      phone: '+14155550134',
    })
    const [url, init] = fetchImpl.mock.calls[0]!
    expect(url).toBe('https://api.example.com/auth/start')
    expect(init?.method).toBe('POST')
    expect(JSON.parse(init?.body as string)).toEqual({ phone: '+14155550134' })
  })

  it("raises the API's error code", async () => {
    vi.stubEnv('VITE_API_URL', 'https://api.example.com')
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response(JSON.stringify({ error: 'code_mismatch' }), { status: 400 }))

    const err = await authVerify(
      { flow: 'signup', phone: '+14155550134' },
      '000000',
      fetchImpl,
    ).catch((e) => e)
    expect(err).toBeInstanceOf(ApiError)
    expect(err).toMatchObject({ code: 'code_mismatch', status: 400 })
    expect(errorMessage(err)).toMatch("doesn't match")
  })

  it('reports an unreachable API as a network error', async () => {
    vi.stubEnv('VITE_API_URL', 'https://api.example.com')
    const fetchImpl = vi.fn<typeof fetch>().mockRejectedValue(new TypeError('Failed to fetch'))
    await expect(authStart('+14155550134', fetchImpl)).rejects.toMatchObject({ code: 'network' })
  })

  it('sends the access token to /me', async () => {
    vi.stubEnv('VITE_API_URL', 'https://api.example.com')
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response(JSON.stringify({ account: {} })))
    await getMe('at', fetchImpl)
    const init = fetchImpl.mock.calls[0]![1]
    expect(init?.headers).toMatchObject({ Authorization: 'Bearer at' })
  })
})

describe('workspace requests', () => {
  it('creates with a POST carrying the token and name', async () => {
    vi.stubEnv('VITE_API_URL', 'https://api.example.com')
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response(JSON.stringify({ workspace: { id: 'w1' } }), { status: 201 }))
    await createWorkspace('at', 'Spanish', fetchImpl)
    const [url, init] = fetchImpl.mock.calls[0]!
    expect(url).toBe('https://api.example.com/workspaces')
    expect(init?.method).toBe('POST')
    expect(init?.headers).toMatchObject({
      Authorization: 'Bearer at',
      'Content-Type': 'application/json',
    })
    expect(JSON.parse(init?.body as string)).toEqual({ name: 'Spanish' })
  })

  it('renames with a PATCH to the workspace', async () => {
    vi.stubEnv('VITE_API_URL', 'https://api.example.com')
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response(JSON.stringify({ workspace: { id: 'w1' } })))
    await renameWorkspace('at', 'w1', 'Español', fetchImpl)
    const [url, init] = fetchImpl.mock.calls[0]!
    expect(url).toBe('https://api.example.com/workspaces/w1')
    expect(init?.method).toBe('PATCH')
  })

  it('maps workspace errors to messages', () => {
    expect(errorMessage(new ApiError('workspace_limit', 409))).toMatch('25')
  })
})

describe('deck requests', () => {
  it('creates a deck under its workspace', async () => {
    vi.stubEnv('VITE_API_URL', 'https://api.example.com')
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response(JSON.stringify({ deck: { id: 'd1' } }), { status: 201 }))
    await createDeck('at', 'w1', { name: 'Verbs', description: '' }, fetchImpl)
    const [url, init] = fetchImpl.mock.calls[0]!
    expect(url).toBe('https://api.example.com/workspaces/w1/decks')
    expect(init?.method).toBe('POST')
    expect(init?.headers).toMatchObject({ Authorization: 'Bearer at' })
    expect(JSON.parse(init?.body as string)).toEqual({ name: 'Verbs', description: '' })
  })

  it('updates a deck with a PATCH', async () => {
    vi.stubEnv('VITE_API_URL', 'https://api.example.com')
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response(JSON.stringify({ deck: { id: 'd1' } })))
    await updateDeck('at', 'w1', 'd1', { name: 'Verbos' }, fetchImpl)
    const [url, init] = fetchImpl.mock.calls[0]!
    expect(url).toBe('https://api.example.com/workspaces/w1/decks/d1')
    expect(init?.method).toBe('PATCH')
  })

  it('explains a duplicate deck name', () => {
    expect(errorMessage(new ApiError('deck_name_taken', 409))).toMatch('already has a deck')
  })
})

describe('checking answers with Claude', () => {
  it('posts the typed answer to the card, with a time limit', async () => {
    vi.stubEnv('VITE_API_URL', 'https://api.example.com')
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response(JSON.stringify({ verdict: 'correct', feedback: 'Yes.' })))
    const res = await gradeAnswer('at', 'w1', 'd1', 'n1-0', 'B', false, fetchImpl)
    expect(res).toEqual({ verdict: 'correct', feedback: 'Yes.' })
    const [url, init] = fetchImpl.mock.calls[0]!
    expect(url).toBe('https://api.example.com/workspaces/w1/decks/d1/cards/n1-0/grade')
    expect(init?.method).toBe('POST')
    expect(JSON.parse(init?.body as string)).toEqual({ answer: 'B' })
    expect(init?.signal).toBeInstanceOf(AbortSignal)
    await gradeAnswer('at', 'w1', 'd1', 'n1-0', 'B', true, fetchImpl)
    expect(JSON.parse(fetchImpl.mock.calls[1]![1]?.body as string)).toEqual({
      answer: 'B',
      reversed: true,
    })
  })

  it('raises grading_unavailable so the local check can stand', async () => {
    vi.stubEnv('VITE_API_URL', 'https://api.example.com')
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        new Response(JSON.stringify({ error: 'grading_unavailable' }), { status: 503 }),
      )
    await expect(
      gradeAnswer('at', 'w1', 'd1', 'n1-0', 'B', false, fetchImpl),
    ).rejects.toMatchObject({
      code: 'grading_unavailable',
    })
  })
})
