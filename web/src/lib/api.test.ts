/** Unit tests for the API client (mocked fetch). */
import { describe, it, expect, vi, beforeEach } from 'vitest'

// minimal window stub for api.ts baseUrl
beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn())
})

import { api, ApiError, setUnauthorizedHandler } from './api'

function mockFetch(status: number, body: unknown = {}, ct = 'application/json') {
  const fn = vi.fn().mockResolvedValue(new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': ct },
  }))
  vi.stubGlobal('fetch', fn)
  return fn
}

describe('api client', () => {
  it('GET sends no CSRF header', async () => {
    const f = mockFetch(200, { ok: true })
    await api.get('api/stats')
    const [url, init] = f.mock.calls[0] as [string, RequestInit]
    expect(url).toContain('api/stats')
    expect(init.method).toBe('GET')
    expect((init.headers as Record<string, string>)['X-CSRF-TOKEN']).toBeUndefined()
  })

  it('POST adds X-CSRF-TOKEN and JSON content type', async () => {
    const f = mockFetch(200, { success: true })
    await api.post('api/login', { user: 'a', password: 'b' })
    const [, init] = f.mock.calls[0] as [string, RequestInit]
    expect(init.method).toBe('POST')
    const h = init.headers as Record<string, string>
    expect(h['X-CSRF-TOKEN']).toBe('1')
    expect(h['Content-Type']).toBe('application/json')
  })

  it('throws ApiError with status on failure', async () => {
    mockFetch(500, {})
    await expect(api.get('api/stats')).rejects.toThrow(ApiError)
  })

  it('fires unauthorized handler on 401', async () => {
    mockFetch(401, {})
    let fired = false
    setUnauthorizedHandler(() => { fired = true })
    await expect(api.get('api/profile')).rejects.toThrow()
    expect(fired).toBe(true)
  })
})
