/** Unit tests (S5): events merge/sort, health age-bucket, boxes fetch mock. */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import {
  bestBoxPerSite, eventObjects, fetchAllSitesEvents, fetchBoxes, fetchIndexEvents,
  formatAgeAgo, healthBucket, mergeIndexEvents, parseStartTs, thumbUrlForIndexEvent,
  type BoxHealth, type IndexEvent,
} from './crossSite'
import { boxUrlForSite, setMode, type Mode } from './transport'

const remote: Mode = { kind: 'remote', indexBase: '/index', siteId: 'demo-home', token: 'tok123' }
const local: Mode = { kind: 'local', base: '/' }

const ev = (id: string, site: string, ts: string, extra: Partial<IndexEvent> = {}): IndexEvent =>
  ({ review_id: id, site_id: site, cam: 'front_door', start_ts: ts, ...extra })

describe('mergeIndexEvents', () => {
  it('sorts by start_ts desc across sites, caps at 200', () => {
    const a = [ev('1', 's1', '2026-01-01T10:00:00Z'), ev('2', 's1', '2026-01-01T12:00:00Z')]
    const b = Array.from({ length: 250 }, (_, i) => ev(`b${i}`, 's2', new Date(Date.UTC(2026, 0, 2, i % 24, i % 60)).toISOString()))
    const merged = mergeIndexEvents([a, b])
    expect(merged).toHaveLength(200)
    for (let i = 1; i < merged.length; i++) {
      expect(parseStartTs(merged[i - 1].start_ts)).toBeGreaterThanOrEqual(parseStartTs(merged[i].start_ts))
    }
  })

  it('dedupes on site+review_id, keeps same review_id on different sites', () => {
    const merged = mergeIndexEvents([
      [ev('r1', 's1', '2026-01-01T00:00:00Z'), ev('r1', 's1', '2026-01-01T00:00:00Z')],
      [ev('r1', 's2', '2026-01-01T01:00:00Z')],
    ])
    expect(merged.map((e) => e.site_id)).toEqual(['s2', 's1'])
  })

  it('handles numeric/epoch timestamps and unparsable ones sink last', () => {
    const merged = mergeIndexEvents([[
      ev('bad', 's1', 'not-a-date'),
      ev('num', 's1', 1767225600 as unknown as string),
      ev('iso', 's1', '2026-01-01T00:00:00Z'),
    ]])
    expect(merged[merged.length - 1].review_id).toBe('bad')
    expect(merged.map((e) => e.review_id)).toContain('num')
    expect(parseStartTs('2026-01-01T00:00:00Z')).toBe(1767225600)
    expect(parseStartTs('1767225600')).toBe(1767225600)
    expect(Number.isNaN(parseStartTs(undefined))).toBe(true)
  })

  it('respects explicit cap', () => {
    expect(mergeIndexEvents([[ev('1', 's', '2026-01-01T00:00:00Z'), ev('2', 's', '2026-01-02T00:00:00Z')]], 1))
      .toMatchObject([{ review_id: '2' }])
  })
})

describe('eventObjects + thumbUrlForIndexEvent', () => {
  it('parses JSON-string objects, passes arrays through', () => {
    expect(eventObjects(ev('1', 's', '2026-01-01T00:00:00Z', { objects: '["person","car"]' }))).toEqual(['person', 'car'])
    expect(eventObjects(ev('1', 's', '2026-01-01T00:00:00Z', { objects: ['dog'] }))).toEqual(['dog'])
    expect(eventObjects(ev('1', 's', '2026-01-01T00:00:00Z'))).toEqual([])
  })

  it('thumbnail uses the ITEM site prefix, not the current site', () => {
    setMode(remote) // current = demo-home
    expect(thumbUrlForIndexEvent(ev('r9', 'demo-office', '2026-01-01T00:00:00Z')))
      .toBe('/s/demo-office/api/events/r9/thumbnail.jpg')
    expect(thumbUrlForIndexEvent(ev('r9', 'demo-office', '2026-01-01T00:00:00Z', { thumb: '/media/frigate/clips/cam/t.jpg' })))
      .toBe('/s/demo-office/clips/cam/t.jpg')
  })

  it('boxUrlForSite: remote pins given site; local ignores it', () => {
    expect(boxUrlForSite(remote, 'demo-office', 'api/stats')).toBe('/s/demo-office/api/stats')
    expect(boxUrlForSite(remote, '', 'api/stats')).toBe('/s/demo-home/api/stats')
    expect(boxUrlForSite(local, 'demo-office', 'api/stats')).toBe('/api/stats')
  })
})

describe('healthBucket + formatAgeAgo', () => {
  it('buckets: <3min online, <15min warn, older offline, null never', () => {
    expect(healthBucket(0)).toBe('online')
    expect(healthBucket(179)).toBe('online')
    expect(healthBucket(180)).toBe('warn')
    expect(healthBucket(899)).toBe('warn')
    expect(healthBucket(900)).toBe('offline')
    expect(healthBucket(86400)).toBe('offline')
    expect(healthBucket(null)).toBe('never')
    expect(healthBucket(undefined)).toBe('never')
    expect(healthBucket(-5)).toBe('never')
  })

  it('formatAgeAgo: x min ago / never / just now / hours-days', () => {
    expect(formatAgeAgo(null)).toBe('never')
    expect(formatAgeAgo(undefined)).toBe('never')
    expect(formatAgeAgo(10)).toBe('just now')
    expect(formatAgeAgo(60)).toBe('1 min ago')
    expect(formatAgeAgo(754)).toBe('12 min ago')
    expect(formatAgeAgo(7200)).toBe('2h ago')
    expect(formatAgeAgo(172800)).toBe('2d ago')
  })

  it('bestBoxPerSite keeps freshest box per site', () => {
    const boxes: BoxHealth[] = [
      { id: 'a-hb', site_id: 's1', last_seen_ago_s: 5000 },
      { id: 'a', site_id: 's1', last_seen_ago_s: 30 },
      { id: 'b-hb', site_id: 's2', last_seen_ago_s: null },
    ]
    const m = bestBoxPerSite(boxes)
    expect(m.get('s1')?.id).toBe('a')
    expect(m.get('s2')?.id).toBe('b-hb')
    expect(m.size).toBe(2)
  })
})

describe('session fetchers (mocked fetch)', () => {
  beforeEach(() => { setMode(remote) })
  afterEach(() => { setMode(local); vi.unstubAllGlobals() })

  function mockFetch(handler: (url: string) => Response) {
    const fn = vi.fn(async (url: string) => handler(url))
    vi.stubGlobal('fetch', fn)
    return fn
  }
  const jsonRes = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
    status, headers: { 'content-type': 'application/json' },
  })

  it('fetchBoxes: GET /index/boxes with Bearer, parses {boxes} incl. S5 fields', async () => {
    const f = mockFetch(() => jsonRes({ boxes: [
      { id: 'bx1', site_id: 'demo-home', wg_ip: '100.1.1.2', last_seen: 1767225600, version: '1.2', cams_online: 3, online: true, last_seen_ago_s: 42 },
      { id: 'bx2', site_id: 'demo-office', wg_ip: '', last_seen: null, version: null, cams_online: null, online: false, last_seen_ago_s: null },
    ] }))
    const boxes = await fetchBoxes()
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('/index/boxes')
    expect((init.headers as Record<string, string>)['Authorization']).toBe('Bearer tok123')
    expect(boxes).toHaveLength(2)
    expect(boxes[0]).toMatchObject({ site_id: 'demo-home', online: true, last_seen_ago_s: 42, cams_online: 3 })
    expect(healthBucket(boxes[1].last_seen_ago_s)).toBe('never')
    expect(formatAgeAgo(boxes[1].last_seen_ago_s)).toBe('never')
  })

  it('fetchBoxes: non-200 throws (caller keeps last-known)', async () => {
    mockFetch(() => jsonRes({ detail: 'nope' }, 401))
    await expect(fetchBoxes()).rejects.toThrow(/401/)
  })

  it('fetchIndexEvents: scopes ?site_id= and stamps site on rows', async () => {
    const f = mockFetch(() => jsonRes({ count: 1, events: [ev('r1', 'demo-office', '2026-01-01T00:00:00Z')] }))
    const items = await fetchIndexEvents('demo-office')
    const [url] = f.mock.calls[0] as unknown as [string]
    expect(url).toBe('/index/events?site_id=demo-office')
    expect(items[0].site_id).toBe('demo-office')
  })

  it('fetchAllSitesEvents: fans out, merges desc, tolerates a per-site failure', async () => {
    mockFetch((url) => url.includes('site_id=demo-office')
      ? jsonRes({ detail: 'forbidden' }, 403)
      : jsonRes({ count: 2, events: [
          ev('h1', 'demo-home', '2026-01-01T00:00:00Z'),
          ev('h2', 'demo-home', '2026-01-03T00:00:00Z'),
        ] }))
    const { items, failedSiteIds } = await fetchAllSitesEvents(['demo-home', 'demo-office'])
    expect(items.map((e) => e.review_id)).toEqual(['h2', 'h1'])
    expect(failedSiteIds).toEqual(['demo-office'])
  })
})
