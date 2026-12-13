import { afterEach, describe, expect, it, vi } from 'vitest'
import { getHealth } from '../api'

afterEach(() => vi.unstubAllEnvs())

describe('getHealth', () => {
  it('calls /health on VITE_API_URL without a doubled slash', async () => {
    vi.stubEnv('VITE_API_URL', 'https://api.example.com/')
    const body = { status: 'ok', service: 'mochi-api', version: '0.1.0', environment: 'test' }
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify(body), { status: 200 }))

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
