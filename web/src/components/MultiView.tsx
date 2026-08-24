/** Multiview: N cameras playing the same hour, one master scrub bar. */
import { useEffect, useRef, useState } from 'react'
import Hls from 'hls.js'

/** One synced tile. Parent drives position via `seekTo` counter changes. */
function SyncTile({ cam, hourStart, hourEnd, seekSeq, muted }: {
  cam: string
  hourStart: number
  hourEnd: number
  seekSeq: { t: number; n: number } | null
  muted: boolean
}) {
  const ref = useRef<HTMLVideoElement>(null)
  const [error, setError] = useState(false)
  const [ready, setReady] = useState(false)

  const src = `vod/${cam}/start/${hourStart}/end/${hourEnd}/master.m3u8`

  useEffect(() => {
    const video = ref.current
    if (!video) return
    setError(false); setReady(false)
    let hls: Hls | null = null
    if (video.canPlayType('application/vnd.apple.mpegurl')) {
      video.src = src
      video.onloadeddata = () => setReady(true)
    } else if (Hls.isSupported()) {
      hls = new Hls({ maxBufferLength: 15 })
      hls.loadSource(src)
      hls.attachMedia(video)
      hls.on(Hls.Events.ERROR, (_e, data) => { if (data.fatal) setError(true) })
      hls.on(Hls.Events.FRAG_LOADED, () => setReady(true))
    } else setError(true)
    return () => { hls?.destroy() }
  }, [src])

  // apply seeks commanded by the master bar (n increments to force same-t seeks)
  useEffect(() => {
    const v = ref.current
    if (!v || !seekSeq) return
    try { v.currentTime = seekSeq.t } catch { /* not ready yet */ }
  }, [seekSeq])

  // keep in sync drift check every 3s
  useEffect(() => {
    const iv = setInterval(() => {
      const v = ref.current
      if (!v || !seekSeq) return
      if (Math.abs(v.currentTime - seekSeq.t) > 1.5) {
        try { v.currentTime = seekSeq.t } catch { /* noop */ }
      }
    }, 3000)
    return () => clearInterval(iv)
  }, [seekSeq])

  if (error) {
    return (
      <div className="grid aspect-video w-full place-items-center bg-black text-[11px] text-white/50">
        {cam.replace(/_/g, ' ')} — failed
      </div>
    )
  }

  return (
    <div className="relative overflow-hidden rounded-[var(--r-control)] bg-black">
      {!ready && (
        <div className="absolute inset-0 grid place-items-center text-[11px] text-white/50">
          {cam.replace(/_/g, ' ')}…
        </div>
      )}
      <video ref={ref} muted={muted} autoPlay playsInline className="aspect-video w-full object-cover" />
      <span className="absolute left-1.5 top-1.5 rounded-full bg-black/55 px-2 py-0.5 text-[10px] font-medium capitalize text-white backdrop-blur">
        {cam.replace(/_/g, ' ')}
      </span>
    </div>
  )
}

export function MultiView({ cams, hourStart, hourEnd }: {
  cams: string[]
  hourStart: number
  hourEnd: number
}) {
  const duration = hourEnd - hourStart
  const [t, setT] = useState(0)
  const [playing, setPlaying] = useState(true)
  const [mutedAll, setMutedAll] = useState(true)
  const [seekSeq, setSeekSeq] = useState<{ t: number; n: number } | null>(null)
  const seqRef = useRef(0)

  function commandSeek(frac?: number) {
    seqRef.current += 1
    const target = frac != null ? frac * duration : t
    setT(target)
    setSeekSeq({ t: target, n: seqRef.current })
  }

  // master clock: advance from the first tile's playback
  const masterRef = useRef<HTMLVideoElement | null>(null)
  useEffect(() => {
    const iv = setInterval(() => {
      const m = masterRef.current
      if (m && !m.paused) setT(Math.min(m.currentTime, duration))
    }, 500)
    return () => clearInterval(iv)
  }, [duration])

  function togglePlay() {
    const vids = [masterRef.current]
    // pause/play all via data attribute lookup is unreliable; simplest: re-seek command toggles nothing.
    // Instead use document query scoped to the container via ref callback below.
    setPlaying((p) => {
      const next = !p
      document.querySelectorAll<HTMLVideoElement>('[data-sync-tile] video').forEach((v) => {
        if (next) void v.play().catch(() => {})
        else v.pause()
      })
      void vids
      return next
    })
  }

  const fmtT = (sec: number) => {
    const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = Math.floor(sec % 60)
    return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
  }

  return (
    <div className="flex flex-col gap-2">
      {/* grid of tiles */}
      <div className={`grid gap-1.5 ${cams.length <= 2 ? 'grid-cols-1 sm:grid-cols-2' : cams.length <= 4 ? 'grid-cols-2' : 'grid-cols-2 lg:grid-cols-3 xl:grid-cols-4'}`}>
        {cams.map((c, i) => (
          <div key={c} data-sync-tile>
            {i === 0 ? (
              <SyncTileWithMaster cam={c} hourStart={hourStart} hourEnd={hourEnd} seekSeq={seekSeq} muted={mutedAll} masterRef={masterRef} />
            ) : (
              <SyncTile cam={c} hourStart={hourStart} hourEnd={hourEnd} seekSeq={seekSeq} muted />
            )}
          </div>
        ))}
      </div>

      {/* master controls */}
      <div className="flex items-center gap-2 rounded-[var(--r-control)] bg-[var(--panel-tint)] px-2.5 py-1.5">
        <button onClick={togglePlay} aria-label={playing ? 'pause all' : 'play all'}
          className="glass-btn-secondary flex h-7 w-7 items-center justify-center text-[11px] leading-none">
          {playing ? '❚❚' : '▶'}
        </button>
        <span className="ink-faint w-12 font-mono text-[10px]">{fmtT(t)}</span>
        <input type="range" min={0} max={duration} value={t}
          onChange={(e) => commandSeek(Number(e.target.value) / duration)}
          onMouseUp={(e) => commandSeek(Number((e.target as HTMLInputElement).value) / duration)}
          className="h-1.5 flex-1 accent-[var(--accent)]" aria-label="scrub all cameras" />
        <span className="ink-faint font-mono text-[10px]">{fmtT(duration)}</span>
        <button onClick={() => setMutedAll(!mutedAll)} className="glass-btn-secondary px-2 py-0.5 text-[10px]" title="mute/unmute main tile">
          {mutedAll ? '🔇' : '🔊'}
        </button>
      </div>
    </div>
  )
}

/** First tile doubles as the master clock. */
function SyncTileWithMaster({ cam, hourStart, hourEnd, seekSeq, muted, masterRef }: {
  cam: string
  hourStart: number
  hourEnd: number
  seekSeq: { t: number; n: number } | null
  muted: boolean
  masterRef: React.MutableRefObject<HTMLVideoElement | null>
}) {
  return (
    <div data-sync-tile className="relative overflow-hidden rounded-[var(--r-control)] bg-black [&>video]:aspect-video [&>video]:w-full">
      <MasterVideo cam={cam} hourStart={hourStart} hourEnd={hourEnd} seekSeq={seekSeq} muted={muted} masterRef={masterRef} />
      <span className="pointer-events-none absolute left-1.5 top-1.5 rounded-full bg-black/55 px-2 py-0.5 text-[10px] font-medium capitalize text-white backdrop-blur">
        {cam.replace(/_/g, ' ')}
      </span>
    </div>
  )
}

function MasterVideo({ cam, hourStart, hourEnd, seekSeq, muted, masterRef }: {
  cam: string
  hourStart: number
  hourEnd: number
  seekSeq: { t: number; n: number } | null
  muted: boolean
  masterRef: React.MutableRefObject<HTMLVideoElement | null>
}) {
  const ref = useRef<HTMLVideoElement | null>(null)
  const [error, setError] = useState(false)
  const src = `vod/${cam}/start/${hourStart}/end/${hourEnd}/master.m3u8`

  useEffect(() => {
    const video = ref.current
    masterRef.current = video
    if (!video) return
    setError(false)
    let hls: Hls | null = null
    if (video.canPlayType('application/vnd.apple.mpegurl')) video.src = src
    else if (Hls.isSupported()) {
      hls = new Hls({ maxBufferLength: 15 })
      hls.loadSource(src); hls.attachMedia(video)
      hls.on(Hls.Events.ERROR, (_e, d) => { if (d.fatal) setError(true) })
    } else setError(true)
    return () => { hls?.destroy(); masterRef.current = null }
  }, [src])

  useEffect(() => {
    const v = ref.current
    if (!v || !seekSeq) return
    try { v.currentTime = seekSeq.t } catch { /* noop */ }
  }, [seekSeq])

  if (error) return <div className="grid aspect-video w-full place-items-center bg-black text-[11px] text-white/50">failed</div>
  return <video ref={ref} muted={muted} autoPlay playsInline className="object-cover" />
}
