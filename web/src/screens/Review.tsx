/** Review — keyboard-first triage wall (j/k navigate, Enter open). Paginated + grouped by time.
 *  S5: remote mode with >1 sites gains the This site ⇄ All my sites toggle.
 *  All-sites mode renders index events (fanned out per site) as review
 *  cards: site badge per card, thumbnails via the ITEM's site prefix,
 *  click/Enter switches site context (setSite) before opening. */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { frigate, type ReviewItem } from '../lib/frigate'
import { Chip, Spinner } from '../components/Glass'
import { boxUrl, siteBoxUrl } from '../lib/transport'
import { useSession } from '../lib/session'
import { ScopeToggle, type EventScope } from '../components/ScopeToggle'
import { eventObjects, fetchAllSitesEvents, parseStartTs, type IndexEvent } from '../lib/crossSite'

type ReviewRow = ReviewItem & { site_id?: string }

const SEVS = ['all', 'alert', 'detection', 'significant_motion'] as const
type Sev = (typeof SEVS)[number]
const PAGE = 24

function fmtClock(ts: number) {
  return new Date(ts * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
}

export default function Review({ onOpenEvent }: { onOpenEvent?: () => void }) {
  const { mode, sites, siteId, setSite } = useSession()
  const showToggle = mode === 'remote' && sites.length > 1
  const siteIdsKey = sites.map((s) => s.site_id).join(',')
  const [scope, setScope] = useState<EventScope>('site')
  const [items, setItems] = useState<ReviewRow[]>([])
  const [failedSites, setFailedSites] = useState<string[]>([])
  const [sev, setSev] = useState<Sev>('all')
  const [status, setStatus] = useState<'loading' | 'idle' | 'error'>('loading')
  const [sel, setSel] = useState(0)
  const [page, setPage] = useState(0)
  const gridRef = useRef<HTMLDivElement>(null)

  const load = useCallback(() => {
    setStatus('loading')
    const after = Math.floor(Date.now() / 1000) - 24 * 3600
    if (scope === 'all') {
      fetchAllSitesEvents(siteIdsKey ? siteIdsKey.split(',') : [], { from: new Date(after * 1000).toISOString() })
        .then(({ items: merged, failedSiteIds }) => {
          setItems(merged.map(indexEventToReview))
          setFailedSites(failedSiteIds)
          setStatus('idle')
        })
        .catch(() => setStatus('error'))
      return
    }
    frigate.review({ after, limit: 100 })
      .then((r) => { setItems(r); setFailedSites([]); setStatus('idle') })
      .catch(() => setStatus('error'))
  }, [scope, siteIdsKey])

  useEffect(() => { load() }, [load])

  const shown = useMemo(() => (sev === 'all' ? items : items.filter((i) => i.severity === sev)), [items, sev])
  const pageCount = Math.max(1, Math.ceil(shown.length / PAGE))
  const safePage = Math.min(page, pageCount - 1)
  const pageItems = shown.slice(safePage * PAGE, safePage * PAGE + PAGE)

  useEffect(() => { setPage(0) }, [sev])
  useEffect(() => { if (sel >= pageItems.length) setSel(Math.max(0, pageItems.length - 1)) }, [pageItems.length, sel])

  // keep selected card visible
  useEffect(() => {
    const el = gridRef.current?.children[sel] as HTMLElement | undefined
    el?.scrollIntoView({ block: 'nearest' })
  }, [sel])

  const markViewed = useCallback(async (ids: string[]) => {
    if (!ids.length) return
    try { await frigate.markReviewed(ids) } catch { /* non-fatal */ }
    setItems((xs) => xs.map((x) => (ids.includes(x.id) ? { ...x, has_been_reviewed: true } : x)))
  }, [])

  // Open a card: switch site context FIRST for foreign items (the epoch
  // remount retargets EventDetail's gate fetch/media to that site).
  // markReviewed is skipped for foreign items — it would hit the still-
  // current box; after setSite the user lands on that site's Events tab.
  const openItem = useCallback((it: ReviewRow) => {
    if (it.site_id && it.site_id !== siteId) setSite(it.site_id)
    else void markViewed([it.id])
    window.location.hash = '#events'
    onOpenEvent?.()
  }, [markViewed, onOpenEvent, setSite, siteId])

  // keyboard triage
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const typing = ['INPUT', 'TEXTAREA', 'SELECT'].includes((e.target as HTMLElement)?.tagName ?? '')
      if (typing || !pageItems.length) return
      if (e.key === 'j' || e.key === 'ArrowDown') {
        e.preventDefault()
        if (sel < pageItems.length - 1) setSel(sel + 1)
        else if (safePage < pageCount - 1) { setPage(safePage + 1); setSel(0) }
      } else if (e.key === 'k' || e.key === 'ArrowUp') {
        e.preventDefault()
        if (sel > 0) setSel(sel - 1)
        else if (safePage > 0) { setPage(safePage - 1); setSel(PAGE - 1) }
      } else if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault()
        const it = pageItems[sel]
        if (!it) return
        openItem(it)
      }
    }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [pageItems, sel, safePage, pageCount, openItem])

  const thumbFor = (it: ReviewRow) => {
    // API returns /media/frigate/clips/...; nginx serves that tree at /clips/
    // Cross-site items: prefix with the ITEM's site, not the current one.
    const urlFor = (p: string) => (scope === 'all' && it.site_id ? siteBoxUrl(it.site_id, p) : boxUrl(p))
    if (it.thumb_path) return urlFor(it.thumb_path.replace(/^\/media\/frigate/, ''))
    return urlFor(`api/${it.camera}/latest.jpg`)
  }

  const siteName = (id?: string) => sites.find((s) => s.site_id === id)?.name ?? id ?? ''

  // group this page's items into "newer than X" buckets for scannability
  const now = Date.now() / 1000
  const bucketOf = (ts: number) => {
    const ageH = (now - ts) / 3600
    if (ageH < 1) return 'Last hour'
    if (ageH < 4) return 'Last 4 hours'
    if (ageH < 12) return 'Last 12 hours'
    return 'Older today'
  }

  let lastBucket = ''

  return (
    <div className="flex h-full min-h-0 flex-col gap-2.5">
      <div className="flex flex-wrap items-center gap-1.5">
        {showToggle && <ScopeToggle scope={scope} onChange={setScope} />}
        {SEVS.map((s) => (
          <Chip key={s} active={sev === s} onClick={() => setSev(s)}>{s === 'all' ? 'All' : s.replace('_', ' ')}</Chip>
        ))}
        <span className="ink-faint px-1 text-[11px]">{shown.length} items · last 24h</span>
        {scope === 'all' && failedSites.length > 0 && (
          <span className="ink-faint px-1 text-[11px]">Couldn't load {failedSites.map(siteName).join(', ')} — showing the rest.</span>
        )}
        <div className="flex-1" />
        {/* pager */}
        {pageCount > 1 && (
          <span className="flex items-center gap-1.5">
            <Chip onClick={() => { setPage(safePage - 1); setSel(0) }}>‹</Chip>
            <span className="ink-muted text-[11px]">{safePage + 1}/{pageCount}</span>
            <Chip onClick={() => { setPage(safePage + 1); setSel(0) }}>›</Chip>
          </span>
        )}
      </div>

      {status === 'loading' && <Spinner />}
      {status === 'error' && <p className="py-8 text-center text-[13px] text-[var(--danger)]">Couldn't load review items — is the engine up?</p>}
      {status === 'idle' && shown.length === 0 && (
        <div className="glass-panel rounded-[var(--r-sheet)] p-8 text-center">
          <p className="ink-muted text-sm">Nothing to review in the last 24 hours.</p>
          <p className="ink-faint mt-1 text-[12px]">New detections will appear here automatically.</p>
        </div>
      )}

      {status === 'idle' && pageItems.length > 0 && (
        <div ref={gridRef} className="grid min-h-0 flex-1 auto-rows-min content-start grid-cols-1 gap-x-3 gap-y-4 overflow-y-auto pb-2 pr-0.5 sm:grid-cols-2 xl:grid-cols-3">
          {pageItems.map((it, i) => {
            const bucket = bucketOf(it.start_time)
            const showHeader = bucket !== lastBucket
            lastBucket = bucket
            return (
              <div key={it.id} className={showHeader ? 'contents' : 'contents'}>
                {showHeader && (
                  <p className="col-span-full -mb-1 mt-1 text-[10px] font-semibold uppercase tracking-widest text-[var(--ink-faint)] first:mt-0">
                    {bucket}
                  </p>
                )}
                <button
                  onClick={() => openItem(it)}
                  onMouseEnter={() => setSel(i)}
                  className={`glass-panel group overflow-hidden rounded-[var(--r-sheet)] text-left transition-shadow ${
                    i === sel ? 'ring-2 ring-[var(--accent)] shadow-lg' : it.has_been_reviewed ? 'opacity-55' : ''
                  }`}>
                  <div className="relative aspect-video bg-black/70">
                    <img src={thumbFor(it)} alt="" loading="lazy"
                      onError={(e) => { (e.currentTarget as HTMLImageElement).style.visibility = 'hidden' }}
                      className="h-full w-full object-cover opacity-90 transition-opacity group-hover:opacity-100" />
                    {it.severity === 'alert' && (
                      <span className="absolute left-2 top-2 rounded-[var(--r-pill)] bg-[var(--danger)] px-2 py-0.5 text-[10px] font-bold tracking-wide text-white shadow">ALERT</span>
                    )}
                    {!it.has_been_reviewed && (
                      <span className="absolute right-2 top-2 h-2 w-2 rounded-full bg-[var(--accent)] shadow" title="unreviewed" />
                    )}
                    <span className="absolute bottom-2 right-2 rounded-full bg-black/55 px-2 py-0.5 text-[10px] font-medium text-white backdrop-blur">
                      {fmtClock(it.start_time)}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 px-2.5 py-2">
                    <span className="truncate text-[12.5px] font-medium capitalize">{it.camera.replace(/_/g, ' ')}</span>
                    {scope === 'all' && it.site_id && (
                      <span className="glass-chip shrink-0 px-1.5 py-0.5 text-[9px]">{siteName(it.site_id)}</span>
                    )}
                    <div className="flex-1" />
                    {it.data?.objects?.length ? (
                      <span className="ink-faint shrink-0 text-[11px] capitalize">{it.data.objects.slice(0, 2).join(', ')}</span>
                    ) : null}
                  </div>
                </button>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

const SEV_SET: ReviewItem['severity'][] = ['alert', 'detection', 'significant_motion']

/** Map an index event (all-sites mode) onto a review card. Index rows
 *  carry no has_been_reviewed flag — treated as unreviewed (dot shows). */
function indexEventToReview(ev: IndexEvent): ReviewRow {
  const t = parseStartTs(ev.start_ts)
  const sev = typeof ev.severity === 'string' && (SEV_SET as string[]).includes(ev.severity)
    ? (ev.severity as ReviewItem['severity'])
    : 'detection'
  return {
    id: ev.review_id,
    camera: ev.cam,
    start_time: Number.isFinite(t) ? t : 0,
    severity: sev,
    thumb_path: ev.thumb ?? undefined,
    data: { objects: eventObjects(ev) },
    has_been_reviewed: false,
    site_id: ev.site_id,
  }
}
