/** Recordings — calendar/day nav + 24h heat strip + continuous hour player with scrubbing. */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Hls from 'hls.js'
import { frigate, type RecordingSegment } from '../lib/frigate'
import { useConfig } from '../hooks/useConfig'
import { Chip, Spinner, EmptyState } from '../components/Glass'
import { DownloadIcon } from '../components/icons'
import { CalendarPopover } from '../components/CalendarPopover'
import { boxUrl } from '../lib/transport'
import { MultiView } from '../components/MultiView'

type ViewMode = 'single' | 'multi' | 'wall'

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

/** Continuous hour player: HLS over /vod with a custom scrub bar (motion heat marks). */
function HourPlayer({ cam, hourStart, hourEnd, segs }: {
  cam: string
  hourStart: number
  hourEnd: number
  segs: RecordingSegment[]
}) {
  const ref = useRef<HTMLVideoElement>(null)
  const hlsRef = useRef<Hls | null>(null)
  const [error, setError] = useState(false)
  const [t, setT] = useState(0)          // seconds within the hour window
  const [seeking, setSeeking] = useState(false)

  const src = boxUrl(`vod/${cam}/start/${hourStart}/end/${hourEnd}/master.m3u8`)

  useEffect(() => {
    const video = ref.current
    if (!video) return
    setError(false); setT(0)
    let hls: Hls | null = null
    if (video.canPlayType('application/vnd.apple.mpegurl')) {
      video.src = src
    } else if (Hls.isSupported()) {
      hls = new Hls({ maxBufferLength: 30 })
      hls.loadSource(src)
      hls.attachMedia(video)
      hls.on(Hls.Events.ERROR, (_e, data) => { if (data.fatal) setError(true) })
    } else setError(true)
    hlsRef.current = hls
    return () => { hls?.destroy(); hlsRef.current = null }
  }, [src])

  // track time within window
  useEffect(() => {
    const v = ref.current
    if (!v) return
    const tick = () => { if (!seeking) setT(Math.min(v.currentTime, hourEnd - hourStart)) }
    v.addEventListener('timeupdate', tick)
    return () => v.removeEventListener('timeupdate', tick)
  }, [seeking, hourStart, hourEnd])

  function seekTo(frac: number) {
    const v = ref.current
    if (!v) return
    const target = frac * (hourEnd - hourStart)
    v.currentTime = target
    setT(target)
  }

  const duration = hourEnd - hourStart
  const fmtT = (sec: number) => {
    const m = Math.floor(sec / 60), s = Math.floor(sec % 60)
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
  }

  if (error) {
    return (
      <div className="grid aspect-video w-full place-items-center rounded-[var(--r-sheet)] bg-black text-[12px] text-white/60">
        Playback failed for this hour.
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-1.5">
      <video ref={ref} controls autoPlay muted playsInline
        onSeeked={() => setSeeking(false)}
        className="aspect-video w-full rounded-[var(--r-sheet)] bg-black" />

      {/* scrub bar with motion heat */}
      <div className="flex items-center gap-2">
        <span className="ink-faint w-10 text-right font-mono text-[10px]">{fmtT(t)}</span>
        <div className="relative h-5 flex-1 select-none" role="slider" aria-label="scrub"
          aria-valuemin={0} aria-valuemax={duration} aria-valuenow={Math.round(t)}
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'ArrowRight') { e.preventDefault(); seekTo(Math.min(1, (t + 10) / duration)) }
            if (e.key === 'ArrowLeft') { e.preventDefault(); seekTo(Math.max(0, (t - 10) / duration)) }
          }}
          onMouseDown={(e) => {
            setSeeking(true)
            const el = e.currentTarget
            const move = (ev: MouseEvent | React.MouseEvent) => {
              const rect = el.getBoundingClientRect()
              seekTo(Math.max(0, Math.min(1, ((ev as MouseEvent).clientX - rect.left) / rect.width)))
            }
            move(e)
            const up = () => { setSeeking(false); window.removeEventListener('mousemove', move); window.removeEventListener('mouseup', up) }
            window.addEventListener('mousemove', move)
            window.addEventListener('mouseup', up)
          }}
        >          {/* base track */}
          <div className="absolute inset-x-0 top-1/2 h-2 -translate-y-1/2 rounded-full bg-black/[0.08] dark:bg-white/10" />
          {/* motion heat marks */}
          {segs.map((s) => {
            const left = ((s.start_time - hourStart) / duration) * 100
            const width = Math.max(0.6, ((s.end_time - s.start_time) / duration) * 100)
            const heat = Math.min(1, (s.motion ?? 0) / 200)
            if (left < 0 || left > 100) return null
            return (
              <div key={s.start_time} className="absolute top-1/2 h-2 -translate-y-1/2 rounded-sm"
                style={{ left: `${left}%`, width: `${width}%`, backgroundColor: `rgba(10,125,255,${0.25 + heat * 0.65})` }} />
            )
          })}
          {/* played portion */}
          <div className="pointer-events-none absolute top-1/2 h-2 -translate-y-1/2 rounded-full bg-[var(--accent)]"
            style={{ width: `${(t / duration) * 100}%` }} />
          {/* playhead */}
          <div className="pointer-events-none absolute top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-[var(--accent)] bg-white shadow"
            style={{ left: `${(t / duration) * 100}%` }} />
        </div>
        <span className="ink-faint w-10 font-mono text-[10px]">60:00</span>
      </div>
    </div>
  )
}

export default function Recordings() {
  const { config } = useConfig()
  const cams = Object.keys(config?.cameras ?? {})
  const [cam, setCam] = useState('')
  const [offset, setOffset] = useState(0)
  const [segs, setSegs] = useState<RecordingSegment[]>([])
  const [status, setStatus] = useState<'loading' | 'idle' | 'empty'>('loading')
  const [selHour, setSelHour] = useState<number | null>(null)
  const [mode, setMode] = useState<ViewMode>('single')

  useEffect(() => { if (!cam && cams.length) setCam(cams[0]) }, [cams, cam])

  const bounds = useMemo(() => dayBounds(offset), [offset])

  const load = useCallback(() => {
    if (!cam) return
    setStatus('loading'); setSelHour(null); setSegs([])
    frigate.recordings(cam, { after: bounds.after, before: bounds.before })
      .then((r) => {
        const list = Array.isArray(r) ? r : (r.recordings ?? [])
        setSegs(list)
        setStatus(list.length ? 'idle' : 'empty')
      })
      .catch(() => setStatus('empty'))
  }, [cam, bounds])

  useEffect(() => { load() }, [load])

  // hours with data
  const hours = useMemo(() => {
    const byH = new Map<number, { count: number; maxMotion: number; segs: RecordingSegment[] }>()
    for (const s of segs) {
      const h = new Date(s.start_time * 1000).getHours()
      const b = byH.get(h) ?? { count: 0, maxMotion: 1, segs: [] }
      b.count++; b.segs.push(s)
      b.maxMotion = Math.max(b.maxMotion, s.motion ?? 0)
      byH.set(h, b)
    }
    return byH
  }, [segs])

  const selSegs = selHour != null ? (hours.get(selHour)?.segs ?? []) : []
  const selHourStart = useMemo(() => {
    if (selHour == null) return null
    const d = new Date(); d.setDate(d.getDate() - offset)
    d.setHours(selHour, 0, 0, 0)
    return Math.floor(d.getTime() / 1000)
  }, [selHour, offset])

  if (!cams.length && status !== 'loading') return <EmptyState title="No cameras configured" />

  return (
    <div className="flex h-full min-h-0 flex-col gap-2.5">
      <div className="flex items-center gap-2">
        <CalendarPopover
          offset={offset}
          onSelect={setOffset}
          camKey={cam}
          daysWithRecordings={async () => {
            const summary = await frigate.recordingsSummary(cam) as { day: string }[] | null
            return (summary ?? []).map((d) => d.day)
          }}
        />
        <Chip onClick={() => setOffset(offset + 1)}>‹ prev</Chip>
        <Chip onClick={() => setOffset(Math.max(0, offset - 1))}>next ›</Chip>
        <span className="ink-faint ml-2 text-[11px]">{segs.length} clips</span>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {mode === 'single' && cams.map((c) => (
          <Chip key={c} active={cam === c} onClick={() => setCam(c)}>{c.replace(/_/g, ' ')}</Chip>
        ))}
        <div className="flex-1" />
        {/* view mode switch */}
        <span className="glass-chip flex items-center gap-0.5 p-0.5" role="group" aria-label="view mode">
          {([['single', 'Single'], ['multi', `4-up`], ['wall', `${cams.length}-up`]] as const).map(([m, label]) => (
            <button key={m} onClick={() => setMode(m as ViewMode)}
              aria-pressed={mode === m}
              className={`rounded-[var(--r-pill)] px-2.5 py-0.5 text-[11px] font-medium transition-colors ${
                mode === m ? 'bg-black/[0.08] text-[var(--accent-ink)] dark:bg-white/10' : 'ink-muted hover:bg-[var(--hover)]'
              }`}>
              {label}
            </button>
          ))}
        </span>
      </div>

      {status === 'loading' && <Spinner />}

      {status === 'empty' && (
        <EmptyState title={`No recordings for ${cam.replace(/_/g, ' ')} on this day.`}
          hint={offset === 0 ? 'Segments appear within a minute of the stream starting.' : undefined} />
      )}

      {status === 'idle' && (
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto pr-0.5">
          {/* 24h strip */}
          <div>
            <p className="ink-faint mb-1 text-[10px] uppercase tracking-wide">Timeline — click an hour to play it continuously</p>
            <div className="flex gap-[2px]">
              {HOURS.map((h) => {
                const bucket = hours.get(h)
                const has = !!bucket
                const heat = has ? Math.min(1, bucket.maxMotion / 200) : 0
                return (
                  <button key={h} disabled={!has}
                    onClick={() => setSelHour(h === selHour ? null : h)}
                    title={`${String(h).padStart(2, '0')}:00 · ${bucket?.count ?? 0} clips`}
                    aria-label={`${String(h).padStart(2, '0')}:00, ${bucket?.count ?? 0} clips`}
                    className={`relative h-8 flex-1 rounded-sm transition-colors ${
                      has ? 'hover:ring-2 hover:ring-[var(--accent)]' : 'cursor-default bg-black/[0.04]'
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

          {/* continuous hour player / multiview / wall */}
          {selHour != null && selHourStart != null && mode === 'single' && (
            <>
              <div className="flex items-center gap-2">
                <p className="text-[12px] font-semibold uppercase tracking-wide ink-muted">
                  {String(selHour).padStart(2, '0')}:00 — {selSegs.length} clips · continuous playback
                </p>
                <div className="flex-1" />
                <Chip onClick={() => setSelHour(Math.max(0, (selHour ?? 0) - 1))}>‹ hour</Chip>
                <Chip onClick={() => setSelHour(Math.min(23, (selHour ?? 0) + 1))}>hour ›</Chip>
                <a href={boxUrl(`api/${cam}/start/${selHourStart}/end/${(selHourStart + 3600)}/clip.mp4`)} download
                  className="glass-btn-secondary flex items-center gap-1.5 px-2.5 py-1 text-xs" title="download this hour">
                  <DownloadIcon size={12} /> hour
                </a>
              </div>
              <HourPlayer cam={cam} hourStart={selHourStart} hourEnd={selHourStart + 3600} segs={selSegs} />
            </>
          )}

          {selHour != null && selHourStart != null && mode === 'multi' && (
            <>
              <p className="text-[12px] font-semibold uppercase tracking-wide ink-muted">
                4-up synced — all cameras at {String(selHour).padStart(2, '0')}:00
              </p>
              <MultiView cams={cams.slice(0, 4)} hourStart={selHourStart} hourEnd={selHourStart + 3600} />
            </>
          )}

          {selHour != null && selHourStart != null && mode === 'wall' && (
            <>
              <p className="text-[12px] font-semibold uppercase tracking-wide ink-muted">
                {cams.length}-up wall — sub-quality playback at {String(selHour).padStart(2, '0')}:00
              </p>
              <MultiView cams={cams} hourStart={selHourStart} hourEnd={selHourStart + 3600} />
            </>
          )}

          {!selHour && status === 'idle' && (
            <EmptyState title="Pick an hour above" hint="The whole hour plays continuously — scrub through it below the video. Or switch to 4-up / wall modes." />
          )}
        </div>
      )}
    </div>
  )
}
