/** Review — keyboard-first triage wall (j/k navigate, x false-positive, r retain, Enter open). */
import { useCallback, useEffect, useRef, useState } from 'react'
import { frigate, type ReviewItem } from '../lib/frigate'
import { Chip, Spinner } from '../components/Glass'

const SEVS = ['all', 'alert', 'detection', 'significant_motion'] as const
type Sev = (typeof SEVS)[number]

function fmt(ts: number) {
  return new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(ts * 1000))
}

export default function Review({ onOpenEvent }: { onOpenEvent?: () => void }) {
  const [items, setItems] = useState<ReviewItem[]>([])
  const [sev, setSev] = useState<Sev>('all')
  const [status, setStatus] = useState<'loading' | 'idle' | 'error'>('loading')
  const [sel, setSel] = useState(0)
  const [toast, setToast] = useState<string | null>(null)
  const gridRef = useRef<HTMLDivElement>(null)

  const load = useCallback(() => {
    const after = Math.floor(Date.now() / 1000) - 24 * 3600
    frigate.review({ after, limit: 100 })
      .then((r) => { setItems(r); setStatus('idle') })
      .catch(() => setStatus('error'))
  }, [])

  useEffect(() => { load() }, [load])

  const flash = useCallback((msg: string) => {
    setToast(msg)
    window.setTimeout(() => setToast(null), 1600)
  }, [])

  const shown = sev === 'all' ? items : items.filter((i) => i.severity === sev)

  // clamp selection when the list changes
  useEffect(() => { if (sel >= shown.length) setSel(Math.max(0, shown.length - 1)) }, [shown.length, sel])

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

  // keyboard triage
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const typing = ['INPUT', 'TEXTAREA', 'SELECT'].includes((e.target as HTMLElement)?.tagName ?? '')
      if (typing || !shown.length) return
      if (e.key === 'j' || e.key === 'ArrowDown') {
        e.preventDefault(); setSel((s) => Math.min(s + 1, shown.length - 1))
      } else if (e.key === 'k' || e.key === 'ArrowUp') {
        e.preventDefault(); setSel((s) => Math.max(s - 1, 0))
      } else if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault()
        const it = shown[sel]
        void markViewed([it.id])
        flash(`opened ${it.camera.replace(/_/g, ' ')}`)
        window.location.hash = '#events'
        onOpenEvent?.()
      }
    }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [shown, sel, markViewed, flash, onOpenEvent])

  const thumbFor = (it: ReviewItem) =>
    it.thumb_path ? `${it.thumb_path}` : `api/${it.camera}/latest.jpg`

  return (
    <div className="flex h-full min-h-0 flex-col gap-2.5">
      <div className="flex flex-wrap gap-1.5">
        {SEVS.map((s) => (
          <Chip key={s} active={sev === s} onClick={() => setSev(s)}>{s === 'all' ? 'All' : s.replace('_', ' ')}</Chip>
        ))}
        <span className="ink-faint self-center px-1 text-[11px]">{shown.length} items · last 24h</span>
        <span className="ink-faint ml-auto hidden self-center text-[10px] lg:block">
          j/k navigate · Enter open
        </span>
      </div>

      {status === 'loading' && <Spinner />}
      {status === 'error' && <p className="py-8 text-center text-[13px] text-[var(--danger)]">Couldn't load review items — is the engine up?</p>}
      {status === 'idle' && shown.length === 0 && (
        <div className="glass-panel rounded-[var(--r-sheet)] p-8 text-center">
          <p className="ink-muted text-sm">Nothing to review in the last 24 hours.</p>
          <p className="ink-faint mt-1 text-[12px]">New detections will appear here automatically.</p>
        </div>
      )}

      {shown.length > 0 && (
        <div ref={gridRef} className="grid min-h-0 flex-1 grid-cols-1 content-start gap-2.5 overflow-y-auto pr-0.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {shown.map((it, i) => (
            <button key={it.id}
              onClick={() => { void markViewed([it.id]); window.location.hash = '#events'; onOpenEvent?.() }}
              onMouseEnter={() => setSel(i)}
              className={`glass-panel group overflow-hidden rounded-[var(--r-sheet)] text-left transition-shadow ${
                i === sel ? 'ring-2 ring-[var(--accent)] shadow-lg' : it.has_been_reviewed ? 'opacity-60' : ''
              }`}>
              <div className="relative aspect-video bg-black/70">
                <img src={thumbFor(it)} alt="" loading="lazy"
                  onError={(e) => { (e.target as HTMLImageElement).style.opacity = '0' }}
                  className="h-full w-full object-cover opacity-90 transition-opacity group-hover:opacity-100" />
                {it.severity === 'alert' && (
                  <span className="absolute left-1.5 top-1.5 rounded-full bg-[var(--danger)] px-2 py-0.5 text-[10px] font-bold text-white">ALERT</span>
                )}
                {!it.has_been_reviewed && (
                  <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-[var(--accent)]" title="unreviewed" />
                )}
              </div>
              <div className="p-2">
                <div className="text-[12px] font-medium capitalize">{(it.camera || '').replace(/_/g, ' ')}</div>
                <div className="ink-faint text-[11px]">{fmt(it.start_time)}</div>
                {it.data?.objects?.length ? (
                  <div className="mt-1 flex flex-wrap gap-1">
                    {it.data.objects.slice(0, 3).map((o) => (
                      <span key={o} className="glass-chip px-1.5 py-0.5 text-[10px]">{o}</span>
                    ))}
                  </div>
                ) : null}
              </div>
            </button>
          ))}
        </div>
      )}

      {toast && (
        <div className="glass-strong pointer-events-none fixed bottom-16 left-1/2 z-40 -translate-x-1/2 rounded-full px-4 py-1.5 text-[12px] font-medium shadow-lg sm:bottom-6">
          {toast}
        </div>
      )}
    </div>
  )
}
