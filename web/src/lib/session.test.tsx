/** Unit tests: session provider (S3 §2/§6) — remote login, NO password
 *  storage, sites parse, 401/expired clears session. Fetch + WebSocket mocked. */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { renderHook, act, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { SessionProvider, TfaError, useSession } from './session'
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

const TFA_LOGIN = { tfa_required: true, temp_token: 'temp-token-xyz', expires_in: 300 }
const BOOT = {
  '/api/auth/first_time_login': { status: 200, body: { admin_first_time_login: false } },
  '/api/profile': { status: 401, body: {} },
} as const

function allStorageValues(): string {
  let out = ''
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i)
    if (k) out += `${k}=${localStorage.getItem(k) ?? ''}\n`
  }
  return out
}

describe('session TFA (S4)', () => {
  it('loginRemote tfa_required: not authed, temp token in memory ONLY (never localStorage/cookie)', async () => {
    stubFetch({ ...BOOT, '/auth/login': { status: 200, body: TFA_LOGIN } })
    const { result } = renderHook(() => useSession(), { wrapper })
    await waitFor(() => expect(result.current.loading).toBe(false))

    let r: { tfaRequired: boolean } | undefined
    await act(async () => { r = await result.current.loginRemote('demo@stoic.test', 'pw') })

    expect(r).toEqual({ tfaRequired: true })
    expect(result.current.tfaRequired).toBe(true)
    expect(result.current.authed).toBe(false)
    expect(result.current.mode).not.toBe('remote')
    expect(localStorage.getItem('netra.session.v1')).toBeNull()
    expect(allStorageValues()).not.toContain('temp-token-xyz')
    expect(allStorageValues()).not.toContain('temp') // spec assertion: no "temp" anywhere persisted
    expect(document.cookie).not.toContain('temp-token-xyz')
  })

  it('verifyTfa success exchanges temp for full token; temp cleared afterwards', async () => {
    const f = stubFetch({
      ...BOOT,
      '/auth/login': { status: 200, body: TFA_LOGIN },
      '/auth/tfa/verify': { status: 200, body: LOGIN_OK },
    })
    const { result } = renderHook(() => useSession(), { wrapper })
    await waitFor(() => expect(result.current.loading).toBe(false))
    await act(async () => { await result.current.loginRemote('demo@stoic.test', 'pw') })
    await act(async () => { await result.current.verifyTfa('123456') })

    const call = f.mock.calls.find(([u]) => String(u).includes('/auth/tfa/verify'))!
    expect(JSON.parse(String((call[1] as RequestInit).body))).toEqual({ temp_token: 'temp-token-xyz', code: '123456' })
    expect(result.current.authed).toBe(true)
    expect(result.current.tfaRequired).toBe(false)
    expect(result.current.tfaEnabled).toBe(true)
    expect(localStorage.getItem('netra.session.v1')).toContain('jwt-abc')
    expect(allStorageValues()).not.toContain('temp-token-xyz')
    // temp consumed: a second verify fails locally without a network call
    const before = f.mock.calls.length
    await expect(result.current.verifyTfa('123456')).rejects.toMatchObject({ detail: 'invalid_token' })
    expect(f.mock.calls.length).toBe(before)
  })

  it('verifyTfa wrong code: TfaError with attempts_left, stays on step 2, temp kept', async () => {
    stubFetch({
      ...BOOT,
      '/auth/login': { status: 200, body: TFA_LOGIN },
      '/auth/tfa/verify': { status: 401, body: { detail: 'invalid_code', attempts_left: 3 } },
    })
    const { result } = renderHook(() => useSession(), { wrapper })
    await waitFor(() => expect(result.current.loading).toBe(false))
    await act(async () => { await result.current.loginRemote('demo@stoic.test', 'pw') })

    let caught: unknown
    await act(async () => { await result.current.verifyTfa('000000').catch((e) => { caught = e }) })
    expect(caught).toBeInstanceOf(TfaError)
    expect((caught as TfaError).detail).toBe('invalid_code')
    expect((caught as TfaError).attemptsLeft).toBe(3)
    expect(result.current.tfaAttemptsLeft).toBe(3)
    expect(result.current.tfaRequired).toBe(true) // still step 2, temp retained for retry
    expect(result.current.authed).toBe(false)
    expect(allStorageValues()).not.toContain('temp')
  })

  it('verifyTfa expired temp (invalid_token): back to step 1 with Session expired', async () => {
    stubFetch({
      ...BOOT,
      '/auth/login': { status: 200, body: TFA_LOGIN },
      '/auth/tfa/verify': { status: 401, body: { detail: 'invalid_token' } },
    })
    const { result } = renderHook(() => useSession(), { wrapper })
    await waitFor(() => expect(result.current.loading).toBe(false))
    await act(async () => { await result.current.loginRemote('demo@stoic.test', 'pw') })
    await act(async () => { await expect(result.current.verifyTfa('123456')).rejects.toMatchObject({ detail: 'invalid_token' }) })
    expect(result.current.tfaRequired).toBe(false)
    expect(result.current.authed).toBe(false)
    expect(result.current.expiredMsg).toMatch(/Session expired/)
  })

  it('verifyTfa 429 too_many_attempts: pending cleared, distinct expired message', async () => {
    stubFetch({
      ...BOOT,
      '/auth/login': { status: 200, body: TFA_LOGIN },
      '/auth/tfa/verify': { status: 429, body: { detail: 'too_many_attempts' } },
    })
    const { result } = renderHook(() => useSession(), { wrapper })
    await waitFor(() => expect(result.current.loading).toBe(false))
    await act(async () => { await result.current.loginRemote('demo@stoic.test', 'pw') })
    await act(async () => { await expect(result.current.verifyTfa('123456')).rejects.toMatchObject({ detail: 'too_many_attempts' }) })
    expect(result.current.tfaRequired).toBe(false)
    expect(result.current.expiredMsg).toMatch(/Too many attempts/)
  })

  it('recoverWithCode: full token on success, generic error on failure', async () => {
    const f = stubFetch({
      ...BOOT,
      '/auth/login': { status: 200, body: TFA_LOGIN },
      '/auth/tfa/recover': { status: 200, body: LOGIN_OK },
    })
    const { result } = renderHook(() => useSession(), { wrapper })
    await waitFor(() => expect(result.current.loading).toBe(false))
    await act(async () => { await result.current.loginRemote('demo@stoic.test', 'pw') })
    await act(async () => { await result.current.recoverWithCode('demo@stoic.test', 'ABCD-EFGH') })
    const call = f.mock.calls.find(([u]) => String(u).includes('/auth/tfa/recover'))!
    expect(JSON.parse(String((call[1] as RequestInit).body))).toEqual({ email: 'demo@stoic.test', recovery_code: 'ABCD-EFGH' })
    expect(result.current.authed).toBe(true)
    expect(result.current.tfaEnabled).toBe(true)
    expect(localStorage.getItem('netra.session.v1')).toContain('jwt-abc')
    expect(allStorageValues()).not.toContain('temp')
  })

  it('recoverWithCode invalid code rejects generically and does not authed', async () => {
    stubFetch({
      ...BOOT,
      '/auth/login': { status: 200, body: TFA_LOGIN },
      '/auth/tfa/recover': { status: 401, body: { detail: 'invalid_code' } },
    })
    const { result } = renderHook(() => useSession(), { wrapper })
    await waitFor(() => expect(result.current.loading).toBe(false))
    await expect(result.current.recoverWithCode('demo@stoic.test', 'WRONG123')).rejects.toThrow(/Invalid recovery code/)
    expect(result.current.authed).toBe(false)
    expect(localStorage.getItem('netra.session.v1')).toBeNull()
  })

  it('setup/enable/disable use the full JWT; enable returns codes once and flips known state', async () => {
    const f = stubFetch({
      ...BOOT,
      '/auth/login': { status: 200, body: LOGIN_OK },
      '/auth/tfa/setup': { status: 200, body: { secret: 'JBSWY3DPEHPK3PXP', otpauth_url: 'otpauth://totp/x' } },
      '/auth/tfa/enable': { status: 200, body: { ok: true, recovery_codes: ['AAAA1111', 'BBBB2222'], warning: 'Save these now — shown once' } },
      '/auth/tfa/disable': { status: 200, body: { ok: true } },
    })
    const { result } = renderHook(() => useSession(), { wrapper })
    await waitFor(() => expect(result.current.loading).toBe(false))
    await act(async () => { await result.current.loginRemote('demo@stoic.test', 'pw') })
    expect(result.current.tfaEnabled).toBe(false) // legacy login => known off

    let setup: { secret: string; otpauth_url: string } | undefined
    await act(async () => { setup = await result.current.setupTfa() })
    expect(setup).toEqual({ secret: 'JBSWY3DPEHPK3PXP', otpauth_url: 'otpauth://totp/x' })

    let enabled: { ok: boolean; recovery_codes: string[]; warning?: string } | undefined
    await act(async () => { enabled = await result.current.enableTfa('123456') })
    expect(enabled?.recovery_codes).toHaveLength(2)
    expect(result.current.tfaEnabled).toBe(true)
    expect(localStorage.getItem('netra.session.v1')).toContain('"tfaEnabled":true')

    await act(async () => { await result.current.disableTfa('123456') })
    expect(result.current.tfaEnabled).toBe(false)
    expect(localStorage.getItem('netra.session.v1')).toContain('"tfaEnabled":false')

    for (const path of ['/auth/tfa/setup', '/auth/tfa/enable', '/auth/tfa/disable']) {
      const call = f.mock.calls.find(([u]) => String(u).includes(path))!
      expect((call[1] as RequestInit).headers).toMatchObject({ Authorization: 'Bearer jwt-abc' })
    }
  })

  it('setupTfa 409 already_enabled marks known state on and throws TfaError 409', async () => {
    stubFetch({
      ...BOOT,
      '/auth/login': { status: 200, body: LOGIN_OK },
      '/auth/tfa/setup': { status: 409, body: { detail: 'already_enabled_use_rotate' } },
    })
    const { result } = renderHook(() => useSession(), { wrapper })
    await waitFor(() => expect(result.current.loading).toBe(false))
    await act(async () => { await result.current.loginRemote('demo@stoic.test', 'pw') })
    await act(async () => { await expect(result.current.setupTfa()).rejects.toMatchObject({ status: 409, detail: 'already_enabled_use_rotate' }) })
    expect(result.current.tfaEnabled).toBe(true)
  })

  it('cancelTfa drops the pending temp token (step 2 -> step 1)', async () => {
    stubFetch({ ...BOOT, '/auth/login': { status: 200, body: TFA_LOGIN } })
    const { result } = renderHook(() => useSession(), { wrapper })
    await waitFor(() => expect(result.current.loading).toBe(false))
    await act(async () => { await result.current.loginRemote('demo@stoic.test', 'pw') })
    expect(result.current.tfaRequired).toBe(true)
    act(() => { result.current.cancelTfa() })
    expect(result.current.tfaRequired).toBe(false)
    await expect(result.current.verifyTfa('123456')).rejects.toMatchObject({ detail: 'invalid_token' })
  })
})
