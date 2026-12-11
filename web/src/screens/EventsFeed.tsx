/** Events — searchable/filterable event list. */
import { useEffect, useState } from 'react'
import { frigate, type FrigateEvent } from '../lib/frigate'
import { useConfig } from '../hooks/useConfig'
import { Chip, Spinner, EmptyState } from '../components/Glass'
import { boxUrl } from '../lib/transport'

function fmt(ts: number) {
  return new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(ts * 1000))
}

export default function EventsFeed({ onOpen }: { onOpen: (id: string) => void }) {
  const { config } = useConfig()
  const cams = Object.keys(config?.cameras ?? {})
  const [items, setItems] = useState<FrigateEvent[]>([])
  const [status, setStatus] = useState<'loading' | 'idle' | 'error'>('loading')
  const [cam, setCam] = useState('all')

  useEffect(() => {
    frigate.events({ cameras: cam !== 'all' ? cam : undefined, limit: 200 })
      .then((r) => { setItems(r); setStatus('idle') })
      .catch(() => setStatus('error'))
  }, [cam])

  return (
    <div className="flex h-full min-h-0 flex-col gap-2.5">
      <div className="flex flex-wrap gap-1.5">
        <Chip active={cam === 'all'} onClick={() => setCam('all')}>All cameras</Chip>
        {cams.map((c) => (
          <Chip key={c} active={cam === c} onClick={() => setCam(c)}>{c.replace(/_/g, ' ')}</Chip>
        ))}
        <span className="ink-faint self-center px-1 text-[11px]">{items.length} events</span>
      </div>

      {status === 'loading' && <Spinner />}
      {status === 'error' && <p className="py-8 text-center text-[13px] text-[var(--danger)]">Couldn't load events.</p>}
      {status === 'idle' && items.length === 0 && (
        <EmptyState title="No events yet" hint="Detections appear here once the engine spots objects." />
      )}

      {items.length > 0 && (
        <div className="min-h-0 flex-1 overflow-y-auto pr-0.5">
          <ul className="divide-y divide-black/5">
            {items.map((ev) => (
              <li key={ev.id}>
                <button onClick={() => onOpen(ev.id)} className="flex w-full items-center gap-3 px-1 py-2.5 text-left hover:bg-[var(--hover)]">
                  <img src={boxUrl(`api/events/${ev.id}/thumbnail.jpg`)} alt="" loading="lazy"
                    onError={(e) => { (e.target as HTMLImageElement).style.visibility = 'hidden' }}
                    className="h-12 w-20 rounded-md object-cover" />
                  <span className="w-24 shrink-0 text-[12px] font-semibold capitalize">{ev.label}</span>
                  <span className="ink-muted w-28 shrink-0 text-[12px] capitalize">{ev.camera.replace(/_/g, ' ')}</span>
                  <span className="ink-faint flex-1 text-[12px]">{fmt(ev.start_time)}</span>
                  <span className="glass-chip px-1.5 py-0.5 text-[10px]">{Math.round((ev.top_score ?? 0) * 100)}%</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}
