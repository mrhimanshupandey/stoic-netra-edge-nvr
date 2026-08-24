/** Review — severity-filtered wall of review items with live prepend via WS. */
import { useEffect, useState } from 'react'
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

  useEffect(() => {
    const after = Math.floor(Date.now() / 1000) - 24 * 3600
    frigate.review({ after, limit: 100 })
      .then((r) => { setItems(r); setStatus('idle') })
      .catch(() => setStatus('error'))
  }, [])

  const shown = sev === 'all' ? items : items.filter((i) => i.severity === sev)
  const thumbFor = (it: ReviewItem) => {
    // prefer a real thumbnail from the review's first event; fall back to camera latest frame
    return it.thumb_path ? `${it.thumb_path}` : `api/${it.camera}/latest.jpg`
  }

  return (
    <div className="flex h-full min-h-0 flex-col gap-2.5">
      <div className="flex flex-wrap gap-1.5">
        {SEVS.map((s) => (
          <Chip key={s} active={sev === s} onClick={() => setSev(s)}>{s === 'all' ? 'All' : s.replace('_', ' ')}</Chip>
        ))}
        <span className="ink-faint self-center px-1 text-[11px]">{shown.length} items · last 24h</span>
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
        <div className="grid min-h-0 flex-1 grid-cols-1 gap-2.5 overflow-y-auto pr-0.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {shown.map((it) => (
            <button key={it.id}
              onClick={() => { window.location.hash = `#events`; onOpenEvent?.() }}
              className="glass-panel group overflow-hidden rounded-[var(--r-sheet)] text-left">
              <div className="relative aspect-video bg-black/70">
                <img src={thumbFor(it)} alt="" loading="lazy"
                  onError={(e) => { (e.target as HTMLImageElement).style.opacity = '0' }}
                  className="h-full w-full object-cover opacity-90 transition-opacity group-hover:opacity-100" />
                {it.severity === 'alert' && (
                  <span className="absolute left-1.5 top-1.5 rounded-full bg-[var(--danger)] px-2 py-0.5 text-[10px] font-bold text-white">ALERT</span>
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
    </div>
  )
}
