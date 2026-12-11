/** Unit tests: session provider (S3 §2/§6) — remote login, NO password
 *  storage, sites parse, 401/expired clears session. Fetch + WebSocket mocked. */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { renderHook, act, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { SessionProvider, useSession } from './session'
import { setMode } from './transport'
import { api } from './api'

class FakeWS {
  onopen: (() => void) | null = null
  onmessage: ((ev: { data: string }) => void) | null = null
  onclose: (() => void) | null = null
  onerror: (() => void) | null = null
  binaryType = ''
  send() {}
  close() {}
}

const LOGIN_OK = {
  token: 'jwt-abc',
  email: 'demo@stoic.test',
  site: 'demo-home',
  sites: [
    { site_id: 'demo-home', name: 'Home', role: 'owner' },
    { site_id: 'demo-office', name: 'Office', role: 'viewer' },
  ],
}

function stubFetch(routes: Record<string, { status: number; body: unknown }>) {
  const fn = vi.fn(async (url: string, init?: RequestInit) => {
    const key = Object.keys(routes).find((k) => String(url).includes(k))
    const r = key ? routes[key] : { status: 404, body: {} }
    void init
    return new Response(JSON.stringify(r.body), {
      status: r.status, headers: { 'content-type': 'application/json' },
    })
  })
  vi.stubGlobal('fetch', fn)
  return fn
}

const wrapper = ({ children }: { children: ReactNode }) => <SessionProvider>{children}</SessionProvider>

// Node's experimental global localStorage shadows jsdom's in vitest — stub an
// in-memory Storage (same interface the app code uses).
class FakeStorage {
  private m = new Map<string, string>()
  get length() { return this.m.size }
  key(i: number) { return [...this.m.keys()][i] ?? null }
  getItem(k: string) { return this.m.get(k) ?? null }
  setItem(k: string, v: string) { this.m.set(k, String(v)) }
  removeItem(k: string) { this.m.delete(k) }
  clear() { this.m.clear() }
}

beforeEach(() => {
  vi.stubGlobal('localStorage', new FakeStorage())
  localStorage.clear()
  vi.stubGlobal('WebSocket', FakeWS)
  setMode({ kind: 'local', base: '/' })
  // local probe at bootstrap: not first-time, profile 401 → unauthed cleanly
  stubFetch({
    '/api/auth/first_time_login': { status: 200, body: { admin_first_time_login: false } },
    '/api/profile': { status: 401, body: {} },
  })
})
afterEach(() => { try { localStorage.clear() } catch { /* stub already gone */ } vi.unstubAllGlobals() })

describe('session provider', () => {
  it('loginRemote persists token+sites, sets cookie, and NEVER stores the password', async () => {
    const f = stubFetch({
      '/api/auth/first_time_login': { status: 200, body: { admin_first_time_login: false } },
      '/api/profile': { status: 401, body: {} },
      '/auth/login': { status: 200, body: LOGIN_OK },
    })
    const { result } = renderHook(() => useSession(), { wrapper })
    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.authed).toBe(false)

    await act(async () => { await result.current.loginRemote('Demo@Stoic.test', 's3cret-pw') })

    expect(result.current.mode).toBe('remote')
    expect(result.current.authed).toBe(true)
    expect(result.current.user).toBe('demo@stoic.test')
    expect(result.current.sites).toHaveLength(2)
    expect(result.current.siteId).toBe('demo-home')
    expect(result.current.role).toBe('owner')
    expect(result.current.canWrite).toBe(true)

    const loginCall = f.mock.calls.find(([u]) => String(u).includes('/auth/login'))!
    expect(String(loginCall[0])).toContain('/index/auth/login')
    expect(JSON.parse(String((loginCall[1] as RequestInit).body)).password).toBe('s3cret-pw')

    const stored = localStorage.getItem('netra.session.v1') ?? ''
    expect(stored).toContain('jwt-abc')
    expect(stored).not.toContain('s3cret-pw') // password never persisted
    expect(localStorage.getItem('netra.vps')).toBeNull()
    expect(document.cookie).toContain('netra_token=jwt-abc')
  })

  it('loginRemote failure throws and does not authed', async () => {
    stubFetch({
      '/api/auth/first_time_login': { status: 200, body: { admin_first_time_login: false } },
      '/api/profile': { status: 401, body: {} },
      '/auth/login': { status: 401, body: { detail: 'invalid credentials' } },
    })
    const { result } = renderHook(() => useSession(), { wrapper })
    await waitFor(() => expect(result.current.loading).toBe(false))
    await expect(result.current.loginRemote('a@b.c', 'wrong')).rejects.toThrow(/Invalid/)
    expect(result.current.authed).toBe(false)
    expect(localStorage.getItem('netra.session.v1')).toBeNull()
  })

  it('401 in remote mode clears the session and sets expired message (no silent re-login)', async () => {
    stubFetch({
      '/api/auth/first_time_login': { status: 200, body: { admin_first_time_login: false } },
      '/api/profile': { status: 401, body: {} },
      '/auth/login': { status: 200, body: LOGIN_OK },
      '/s/demo-home/api/stats': { status: 401, body: {} },
    })
    const { result } = renderHook(() => useSession(), { wrapper })
    await waitFor(() => expect(result.current.loading).toBe(false))
    await act(async () => { await result.current.loginRemote('demo@stoic.test', 'pw') })
    expect(result.current.authed).toBe(true)

    await act(async () => { await expect(api.get('api/stats')).rejects.toThrow() })
    expect(result.current.authed).toBe(false)
    expect(result.current.expiredMsg).toMatch(/Session expired/)
    expect(localStorage.getItem('netra.session.v1')).toBeNull()
    expect(document.cookie).not.toContain('netra_token=jwt-abc')
  })

  it('refreshSites with 200 + sites=[] keeps login but exposes no-sites state', async () => {
    stubFetch({
      '/api/auth/first_time_login': { status: 200, body: { admin_first_time_login: false } },
      '/api/profile': { status: 401, body: {} },
      '/auth/login': { status: 200, body: LOGIN_OK },
      '/auth/verify': { status: 200, body: { sub: 'demo@stoic.test', sites: [] } },
    })
    const { result } = renderHook(() => useSession(), { wrapper })
    await waitFor(() => expect(result.current.loading).toBe(false))
    await act(async () => { await result.current.loginRemote('demo@stoic.test', 'pw') })
    await act(async () => { await result.current.refreshSites() })
    expect(result.current.authed).toBe(true) // revoked ≠ logged out (spec §2)
    expect(result.current.sites).toEqual([])
  })

  it('setSite switches site, bumps epoch, viewer site is not canWrite', async () => {
    stubFetch({
      '/api/auth/first_time_login': { status: 200, body: { admin_first_time_login: false } },
      '/api/profile': { status: 401, body: {} },
      '/auth/login': { status: 200, body: LOGIN_OK },
    })
    const { result } = renderHook(() => useSession(), { wrapper })
    await waitFor(() => expect(result.current.loading).toBe(false))
    await act(async () => { await result.current.loginRemote('demo@stoic.test', 'pw') })
    const epoch0 = result.current.siteEpoch
    await act(async () => { result.current.setSite('demo-office') })
    expect(result.current.siteId).toBe('demo-office')
    expect(result.current.siteEpoch).toBeGreaterThan(epoch0)
    expect(result.current.canWrite).toBe(false)
    expect(localStorage.getItem('netra.session.v1')).toContain('demo-office')
  })

  it('legacy netra.vps config (with password) is purged on load, base kept', async () => {
    localStorage.setItem('netra.vps', JSON.stringify({
      base: 'http://127.0.0.1:8010', email: 'old@x.y', password: 'old-pw',
    }))
    stubFetch({
      '/api/auth/first_time_login': { status: 200, body: { admin_first_time_login: false } },
      '/api/profile': { status: 401, body: {} },
    })
    const { defaultIndexBase } = await import('./transport')
    expect(defaultIndexBase()).toBe('http://127.0.0.1:8010')
    expect(localStorage.getItem('netra.vps')).toBeNull()
    expect(JSON.stringify(localStorage).length).toBeGreaterThan(0)
    for (let i = 0; i < localStorage.length; i++) {
      expect(localStorage.getItem(localStorage.key(i)!)).not.toContain('old-pw')
    }
  })
})
