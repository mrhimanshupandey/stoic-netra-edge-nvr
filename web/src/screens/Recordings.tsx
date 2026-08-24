/** Recordings — day stepper + hour timeline (motion-heat bars) + HLS playback via /vod. */
import { useEffect, useMemo, useRef, useState } from 'react'
import Hls from 'hls.js'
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

const HOURS = [...Array(24).keys()]

/** HLS player for a /vod range. */
function VodPlayer({ src }: { src: string }) {
  const ref = useRef<HTMLVideoElement>(null)
  const [error, setError] = useState(false)

  useEffect(() => {
    const video = ref.current
    if (!video) return
    setError(false)
    let hls: Hls | null = null
    if (video.canPlayType('application/vnd.apple.mpegurl')) {
      video.src = src // Safari native HLS
    } else if (Hls.isSupported()) {
      hls = new Hls({ maxBufferLength: 30 })
      hls.loadSource(src)
      hls.attachMedia(video)
      hls.on(Hls.Events.ERROR, (_e, data) => {
        if (data.fatal) setError(true)
      })
    } else {
      setError(true)
    }
    return () => { hls?.destroy() }
  }, [src])

  if (error) {
    return (
      <div className="grid aspect-video w-full place-items-center rounded-[var(--r-sheet)] bg-black text-[12px] text-white/60">
        Playback failed for this range.
      </div>
    )
  }
  return <video ref={ref} controls autoPlay muted className="aspect-video w-full rounded-[var(--r-sheet)] bg-black" />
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
    setStatus('loading'); setPlayRange(null); setSelHour(null)
    const b = dayBounds(offset)
    frigate.recordings(cam, { after: b.after, before: b.before })
      .then((r) => {
        const list = Array.isArray(r) ? r : (r.recordings ?? [])
        setSegs(list)
        setStatus(list.length ? 'idle' : 'empty')
      })
      .catch(() => setStatus('empty'))
  }, [cam, offset])

  // group segments by hour; motion heat normalized per hour
  const hours = useMemo(() => {
    const byH = new Map<number, { segs: RecordingSegment[]; maxMotion: number }>()
    for (const s of segs) {
      const h = new Date(s.start_time * 1000).getHours()
      const bucket = byH.get(h) ?? { segs: [], maxMotion: 1 }
      bucket.segs.push(s)
      bucket.maxMotion = Math.max(bucket.maxMotion, s.motion ?? 0)
      byH.set(h, bucket)
    }
    return byH
  }, [segs])

  const [selHour, setSelHour] = useState<number | null>(null)
  const hourSegs = selHour != null ? (hours.get(selHour)?.segs ?? []) : []

  if (!cams.length && status !== 'loading') return <EmptyState title="No cameras configured" />

  const bounds = dayBounds(offset)

  return (
    <div className="flex h-full min-h-0 flex-col gap-2.5">
      <div className="flex items-center gap-2">
        <Chip onClick={() => setOffset(offset + 1)}>‹ prev</Chip>
        <span className="glass-chip px-2.5 py-1 text-[11px] font-medium">{bounds.label}{offset === 0 ? ' · today' : ''}</span>
        <Chip onClick={() => setOffset(Math.max(0, offset - 1))}>next ›</Chip>
        <span className="ink-faint ml-2 self-center text-[11px]">{segs.length} clips</span>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {cams.map((c) => (
          <Chip key={c} active={cam === c} onClick={() => setCam(c)}>{c.replace(/_/g, ' ')}</Chip>
        ))}
      </div>

      {status === 'loading' && <Spinner />}

      {status === 'empty' && (
        <EmptyState title={`No recordings for ${cam.replace(/_/g, ' ')} on this day.`}
          hint={offset === 0 ? 'Segments appear within a minute of the stream starting.' : undefined} />
      )}

      {status === 'idle' && (
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto pr-0.5">
          {/* 24h heat strip */}
          <div>
            <p className="ink-faint mb-1 text-[10px] uppercase tracking-wide">Timeline — click an hour</p>
            <div className="flex gap-[2px]">
              {HOURS.map((h) => {
                const bucket = hours.get(h)
                const has = !!bucket
                const heat = has ? Math.min(1, bucket.maxMotion / 200) : 0
                return (
                  <button key={h} disabled={!has}
                    onClick={() => { setSelHour(h === selHour ? null : h) }}
                    title={`${String(h).padStart(2, '0')}:00 · ${bucket?.segs.length ?? 0} clips`}
                    className={`group relative h-8 flex-1 rounded-sm transition-colors ${
                      has ? 'hover:ring-2 hover:ring-[var(--accent)]' : 'cursor-default bg-[var(--hover)]'
                    } ${selHour === h ? 'ring-2 ring-[var(--accent)]' : ''}`}
                    style={has ? { backgroundColor: `rgba(10,125,255,${0.15 + heat * 0.75})` } : undefined}
                  >
                    {h % 6 === 0 && (
                      <span className="ink-faint absolute -bottom-4 left-0 text-[9px]">{String(h).padStart(2, '0')}</span>
                    )}
                  </button>
                )
              })}
            </div>
            <div className="mt-5" />
          </div>

          {/* selected hour's segment list */}
          {selHour != null && (
            <>
              <p className="ink-faint text-[11px] uppercase tracking-wide">
                {String(selHour).padStart(2, '0')}:00 — {hourSegs.length} clips · click to play
              </p>
              <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3 lg:grid-cols-4">
                {hourSegs.map((s) => (
                  <button key={s.id ?? s.start_time}
                    onClick={() => setPlayRange({ s: Math.floor(s.start_time), e: Math.ceil(s.end_time) })}
                    className={`glass-panel px-2 py-1.5 text-left transition-shadow hover:shadow-md ${
                      playRange && playRange.s === Math.floor(s.start_time) ? 'ring-2 ring-[var(--accent)]' : ''
                    }`}>
                    <div className="text-[12px] font-medium">
                      {new Date(s.start_time * 1000).toLocaleTimeString([], { minute: '2-digit', second: '2-digit' })}
                    </div>
                    <div className="ink-faint text-[10px]">
                      {Math.max(1, Math.round(s.end_time - s.start_time))}s · obj {s.objects}
                    </div>
                  </button>
                ))}
              </div>
            </>
          )}

          {playRange && (
            <VodPlayer src={`vod/${cam}/start/${playRange.s}/end/${playRange.e}/master.m3u8`} />
          )}
        </div>
      )}
    </div>
  )
}
