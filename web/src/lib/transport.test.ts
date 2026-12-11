/** Unit tests: transport resolver (S3 §6) + api.ts Bearer injection. */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import {
  boxUrlFor, wsUrlFor, indexUrlFor, detectMode, isLocalHost, setMode,
  boxUrl, wsUrl, type Mode,
} from './transport'
import { api, setUnauthorizedHandler } from './api'

const local: Mode = { kind: 'local', base: '/' }
const localPrefixed: Mode = { kind: 'local', base: '/BASE_PATH/' }
const remote: Mode = { kind: 'remote', indexBase: '/index', siteId: 'demo-home', token: 'tok123' }
const loc = { protocol: 'http:', host: 'localhost:5173' }

describe('transport resolver', () => {
  afterEach(() => setMode(local))

  it('local boxUrl keeps window.baseUrl prefixing (unchanged behavior)', () => {
    expect(boxUrlFor(local, 'api/stats')).toBe('/api/stats')
    expect(boxUrlFor(local, '/api/stats')).toBe('/api/stats')
    expect(boxUrlFor(localPrefixed, 'api/stats')).toBe('/BASE_PATH/api/stats')
  })

  it('remote boxUrl prefixes /s/<site_id>/', () => {
    expect(boxUrlFor(remote, 'api/stats')).toBe('/s/demo-home/api/stats')
    expect(boxUrlFor(remote, '/api/front_door/latest.jpg')).toBe('/s/demo-home/api/front_door/latest.jpg')
    expect(boxUrlFor(remote, 'vod/front_door/start/1/end/2/master.m3u8'))
      .toBe('/s/demo-home/vod/front_door/start/1/end/2/master.m3u8')
  })

  it('wsUrl local matches old same-origin /ws construction', () => {
    expect(wsUrlFor(local, '/ws', loc)).toBe('ws://localhost:5173/ws')
    expect(wsUrlFor(localPrefixed, '/ws', loc)).toBe('ws://localhost:5173/BASE_PATH/ws')
    expect(wsUrlFor(local, '/live/mse/api/ws?src=cam', loc)).toBe('ws://localhost:5173/live/mse/api/ws?src=cam')
  })

  it('wsUrl remote goes through the gate /s/<site_id> prefix', () => {
    expect(wsUrlFor(remote, '/ws', loc)).toBe('ws://localhost:5173/s/demo-home/ws')
    expect(wsUrlFor(remote, '/live/mse/api/ws?src=cam', loc))
      .toBe('ws://localhost:5173/s/demo-home/live/mse/api/ws?src=cam')
    const other: Mode = { ...remote, siteId: 'demo-office' }
    expect(wsUrlFor(other, '/ws', loc)).toBe('ws://localhost:5173/s/demo-office/ws')
  })

  it('indexUrl builds index-relative paths', () => {
    expect(indexUrlFor(remote, '/auth/login')).toBe('/index/auth/login')
    expect(indexUrlFor({ ...remote, indexBase: 'http://127.0.0.1:8010/' }, 'auth/verify'))
      .toBe('http://127.0.0.1:8010/auth/verify')
  })

  it('current-mode builders follow setMode (site switch)', () => {
    setMode(remote)
    expect(boxUrl('api/stats')).toBe('/s/demo-home/api/stats')
    expect(wsUrl('/ws')).toContain('/s/demo-home/ws')
    setMode({ ...remote, siteId: 'demo-office' })
    expect(boxUrl('api/stats')).toBe('/s/demo-office/api/stats')
    expect(wsUrl('/ws')).toContain('/s/demo-office/ws')
  })

  it('detectMode: preference beats everything, stored session → remote', () => {
    const stored = { token: 't', email: 'a@b.c', indexBase: '/index', sites: [], siteId: 's1' }
    expect(detectMode({ hostname: '100.72.201.125', preference: 'local', stored }).kind).toBe('local')
    expect(detectMode({ hostname: '100.72.201.125', preference: 'remote', stored }).kind).toBe('remote')
    expect(detectMode({ hostname: 'app.stoicdnc.in', preference: null, stored }).kind).toBe('remote')
  })

  it('detectMode: baseUrl / box hosts → local, public host → remote', () => {
    expect(detectMode({ hostname: 'app.stoicdnc.in', baseUrl: '/BASE_PATH/', preference: null, stored: null }).kind).toBe('local')
    expect(detectMode({ hostname: 'localhost', preference: null, stored: null }).kind).toBe('local')
    expect(detectMode({ hostname: 'app.stoicdnc.in', preference: null, stored: null }).kind).toBe('remote')
  })

  it('isLocalHost recognizes box/dev hosts', () => {
    for (const h of ['localhost', '127.0.0.1', '100.72.201.125', '192.168.1.20', 'box.local']) expect(isLocalHost(h)).toBe(true)
    expect(isLocalHost('app.stoicdnc.in')).toBe(false)
  })
})

describe('api.ts transport integration', () => {
  beforeEach(() => { setUnauthorizedHandler(() => {}) })
  afterEach(() => setMode(local))

  function mockFetch(status = 200, body: unknown = {}) {
    const fn = vi.fn().mockResolvedValue(new Response(JSON.stringify(body), {
      status, headers: { 'content-type': 'application/json' },
    }))
    vi.stubGlobal('fetch', fn)
    return fn
  }

  it('remote mode: Bearer injected + gate-prefixed URL + CSRF on writes', async () => {
    setMode(remote)
    const f = mockFetch()
    await api.post('api/users', { username: 'x' })
    const [url, init] = f.mock.calls[0] as [string, RequestInit]
    expect(url).toBe('/s/demo-home/api/users')
    const h = init.headers as Record<string, string>
    expect(h['Authorization']).toBe('Bearer tok123')
    expect(h['X-CSRF-TOKEN']).toBe('1')
  })

  it('local mode: NO Authorization header, baseUrl-relative URL', async () => {
    setMode(local)
    const f = mockFetch()
    await api.get('api/stats')
    const [url, init] = f.mock.calls[0] as [string, RequestInit]
    expect(url).toBe('/api/stats')
    expect((init.headers as Record<string, string>)['Authorization']).toBeUndefined()
  })

  it('gate 502 surfaces box_offline detail (screens show error, not crash)', async () => {
    setMode(remote)
    mockFetch(502, { error: 'box_offline', site_id: 'demo-home' })
    await expect(api.get('api/stats')).rejects.toThrow(/box_offline/)
  })
})
