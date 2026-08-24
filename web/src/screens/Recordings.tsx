/** Recordings — per-camera day view with segment bars; click a segment to play. */
import { useEffect, useState } from 'react'
import { frigate, type RecordingSegment } from '../lib/frigate'
import { useConfig } from '../hooks/useConfig'
import { Chip, Spinner, EmptyState } from '../components/Glass'

function dayBounds(offset: number) {
  const d = new Date(); d.setDate(d.getDate() - offset)
  const start = new Date(d.getFullYear(), d.getMonth(), d.getDate())
  const end = new Date(start); end.setDate(end.getDate() + 1)
  return {
    label: d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }),
    after: Math.floor(start.getTime() / 1000),
    before: Math.floor(end.getTime() / 1000),
  }
}

export default function Recordings() {
  const { config } = useConfig()
  const cams = Object.keys(config?.cameras ?? {})
  const [cam, setCam] = useState(cams[0] ?? '')
  const [offset, setOffset] = useState(0)
  const [segs, setSegs] = useState<RecordingSegment[]>([])
  const [status, setStatus] = useState<'loading' | 'idle' | 'empty'>('loading')
  const [playRange, setPlayRange] = useState<{ s: number; e: number } | null>(null)

  useEffect(() => {
    if (!cam) return
    setStatus('loading'); setPlayRange(null)
    const b = dayBounds(offset)
    frigate.recordings(cam, { after: b.after, before: b.before })
      .then((r) => { setSegs(r.recordings ?? []); setStatus((r.recordings ?? []).length ? 'idle' : 'empty') })
      .catch(() => setStatus('empty'))
  }, [cam, offset])

  if (!cams.length && status !== 'loading') return <EmptyState title="No cameras configured" />

  return (
    <div className="flex h-full min-h-0 flex-col gap-2.5">
      <div className="flex items-center gap-2">
        <Chip onClick={() => setOffset(offset + 1)}>‹ prev</Chip>
        <span className="glass-chip px-2.5 py-1 text-[11px] font-medium">{dayBounds(offset).label}{offset === 0 ? ' · today' : ''}</span>
        <Chip onClick={() => setOffset(Math.max(0, offset - 1))}>next ›</Chip>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {cams.map((c) => (
          <Chip key={c} active={cam === c} onClick={() => setCam(c)}>{c.replace(/_/g, ' ')}</Chip>
        ))}
      </div>

      {status === 'loading' && <Spinner />}

      {status === 'empty' && (
        <EmptyState title={`No recordings for ${cam.replace(/_/g, ' ')} on this day.`}
          hint={offset === 0 ? 'Recording segments appear within a minute of the stream starting.' : undefined} />
      )}

      {status === 'idle' && (
        <>
          <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto pr-0.5">
            <p className="ink-faint text-[11px] uppercase tracking-wide">Timeline — tap a bar to play</p>
            {segs.map((s) => {
              const dur = Math.max(1, Math.round(s.end_time - s.start_time))
              const width = Math.min(100, (dur / 3600) * 100 * 6)
              return (
                <button key={s.start_time} onClick={() => setPlayRange({ s: s.start_time, e: s.end_time })}
                  className="group text-left">
                  <div className="mb-0.5 flex justify-between text-[10px] ink-faint">
                    <span>{new Date(s.start_time * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                    <span>{dur}s · motion {Math.round(s.motion)}%</span>
                  </div>
                  <div className="h-4 overflow-hidden rounded-full bg-black/[0.06]">
                    <div className="h-full rounded-full bg-[var(--accent-soft)] transition-colors group-hover:bg-[var(--accent)]/30"
                      style={{ width: `${Math.max(8, width)}%` }} />
                  </div>
                </button>
              )
            })}
          </div>

          {playRange && (
            <video controls autoPlay
              src={`api/${cam}/start/${playRange.s}/end/${playRange.e}/clip.mp4`}
              className="aspect-video w-full rounded-[var(--r-sheet)] bg-black" />
          )}
        </>
      )}
    </div>
  )
}
