// Client for the Python API in api/ (AWS SAM: API Gateway + Lambda).

export interface HealthResponse {
  status: 'ok'
  service: string
  version: string
  environment: string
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
