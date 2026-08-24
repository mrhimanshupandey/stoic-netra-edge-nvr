/** Live player: MSE via go2rtc WS, snapshot fallback. Glass chrome. */
import { useEffect, useRef, useState } from 'react'
import { StatusBadge } from '../Glass'
import { useCamHealth } from '../../hooks/useCamHealth'

const base = (): string => (window as unknown as { baseUrl?: string }).baseUrl ?? '/'

/**
 * Resolve the browser-playable go2rtc stream for a camera.
 * Real cams are HEVC (browser-undecodable) → prefer `<cam>_h264` transcode;
 * falls back to the raw name for H.264-native setups.
 */
export function liveStreamFor(cam: string, config?: Record<string, unknown> | null): string {
  const streams = ((config?.go2rtc as Record<string, unknown>)?.streams ?? {}) as Record<string, unknown>
  if (streams[`${cam}_h264`]) return `${cam}_h264`
  return cam
}

/** MJPEG/snapshot polling tile — always works. */
export function StillImage({ cam }: { cam: string }) {
  const [t, setT] = useState(Date.now())
  useEffect(() => {
    const id = setInterval(() => setT(Date.now()), 5000)
    return () => clearInterval(id)
  }, [])
  return <img src={`${base()}api/${cam}/latest.jpg?t=${t}`} alt={`${cam} live`} className="h-full w-full object-cover" />
}

/** MSE player fed by go2rtc's /live/mse/api/ws WebSocket. Pauses when tab/tile hidden. */
export function MsePlayer({ stream }: { stream: string }) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const wrapRef = useRef<HTMLDivElement>(null)
  const [error, setError] = useState(false)
  const [remount, setRemount] = useState(0)
  // visibility gating: offscreen/tab-hidden tiles stop decoding to save CPU
  const [visible, setVisible] = useState(true)

  useEffect(() => {
    setRemount(0)
    setError(false)
  }, [stream])

  // tab visibility
  useEffect(() => {
    const h = () => setVisible(!document.hidden)
    document.addEventListener('visibilitychange', h)
    return () => document.removeEventListener('visibilitychange', h)
  }, [])

  // tile visibility (IntersectionObserver on the wrapper)
  useEffect(() => {
    const el = wrapRef.current
    if (!el || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver(
      (entries) => setVisible(entries[0]?.isIntersecting ?? true),
      { threshold: 0.05 },
    )
    io.observe(el)
    return () => io.disconnect()
  }, [])

  // when invisible: just pause (ws keeps buffering cheaply); resume on show
  useEffect(() => {
    const v = videoRef.current
    if (!visible) {
      v?.pause()
    } else {
      // coming back: clear any latched error and re-mount if the player died while hidden
      setError(false)
      if (!v || v.readyState === 0) setRemount((n) => n + 1)
      else if (v.buffered.length) {
        try { v.currentTime = v.buffered.end(v.buffered.length - 1) - 0.5 } catch { /* noop */ }
        void v.play().catch(() => {})
      }
    }
  }, [visible])

  useEffect(() => {
    const video = videoRef.current
    if (!video) return
    let ws: WebSocket | null = null
    let sb: SourceBuffer | null = null
    let stallTimer: number | undefined
    let lastTime = -1
    let lastFrames = 0

    // Watchdog: if playback never starts or freezes, force a full remount.
    const checkStall = () => {
      // while tab is hidden, timers are throttled and video legitimately freezes — don't misread as stall
      if (document.hidden) {
        stallTimer = window.setTimeout(checkStall, 5000)
        return
      }
      if (video.currentTime > lastTime + 0.01) {
        lastTime = video.currentTime
      } else if (video.readyState >= 2 && video.buffered.length) {
        // data exists but not advancing — jump to live edge and retry play
        try {
          video.currentTime = video.buffered.end(video.buffered.length - 1) - 0.5
          void video.play()
        } catch { /* will remount next tick */ }
        if (Math.abs(video.currentTime - lastTime) < 0.01 && ++lastFrames > 3) {
          setRemount((n) => n + 1)
          return
        }
      }
      stallTimer = window.setTimeout(checkStall, 2000)
    }

    const ms = new MediaSource()
    const url = URL.createObjectURL(ms)
    video.src = url

    const onSourceOpen = () => {
      const proto = location.protocol === 'https:' ? 'wss' : 'ws'
      ws = new WebSocket(`${proto}://${location.host}/live/mse/api/ws?src=${stream}`)
      ws.binaryType = 'arraybuffer'
      // go2rtc >= 1.9 requires a client handshake before it streams;
      // older versions just push the mime type on connect.
      ws.onopen = () => {
        ws?.send(JSON.stringify({
          type: 'mse',
          mediacodecs: [
            'avc1.640029', 'avc1.64002A', 'avc1.640033', // H.264 high
            'avc1.42E01E', 'avc1.4D0028',                 // H.264 baseline/main
            'mp4a.40.2',                                  // AAC-LC
            'hvc1.1.6.L153.B0', 'hev1.1.6.L153.B0',       // HEVC (Safari)
          ],
        }))
      }
      ws.onmessage = (ev) => {
        if (typeof ev.data === 'string') {
          // New protocol: {"type":"mse","value":"video/mp4; codecs=..."}
          let mime: string | null = null
          try {
            const msg = JSON.parse(ev.data) as { type?: string; value?: string }
            if (msg.type === 'mse' && msg.value) mime = msg.value
          } catch {
            mime = ev.data // legacy: bare mime string
          }
          if (mime && !sb && MediaSource.isTypeSupported(mime)) {
            sb = ms.addSourceBuffer(mime)
            sb.mode = 'segments'
          }
          return
        }
        if (sb && !sb.updating) {
          try { sb.appendBuffer(ev.data as ArrayBuffer) } catch { /* quota */ }
        }
      }
    }

    // Latency control: without trimming, buffered data grows forever, playback
    // drifts behind live and stutters. Keep a tight window at the live edge.
    const LATENCY_S = 1.0   // target seconds behind live
    const MAX_BACKLOG = 4   // hard trim when further than this

    const latencyTimer = window.setInterval(() => {
      if (!sb || !video.buffered.length) return
      const edge = video.buffered.end(video.buffered.length - 1)
      const behind = edge - video.currentTime
      if (behind > MAX_BACKLOG) {
        // far behind: cut everything before the near-live point
        try { sb.remove(0, edge - LATENCY_S) } catch { /* not critical */ }
        video.currentTime = Math.max(edge - LATENCY_S, 0)
      } else if (behind > LATENCY_S * 2) {
        // drifting: nudge forward to the target window
        video.currentTime = edge - LATENCY_S
      }
      if (behind > 0.2 && video.paused && video.readyState >= 3) void video.play()
    }, 2000)

    ms.addEventListener('sourceopen', onSourceOpen)
    stallTimer = window.setTimeout(checkStall, 3000)

    return () => {
      window.clearInterval(latencyTimer)
      window.clearTimeout(stallTimer)
      ws?.close()
      URL.revokeObjectURL(url)
    }
  }, [stream, remount])

  if (error) return <StillImage cam={stream} />
  return (
    <div ref={wrapRef} className="h-full w-full">
      <video key={`${stream}-${remount}`} ref={videoRef} muted autoPlay playsInline className="h-full w-full object-cover"
        onError={() => setError(true)} />
    </div>
  )
}

export type LiveMode = 'mse' | 'snapshot'

/** Mode chooser + status badge wrapper. Camera-health aware. */
export function LivePlayer({ cameraName, config }: {
  cameraName: string
  config?: Record<string, unknown> | null
}) {
  const stream = liveStreamFor(cameraName, config)
  const [status, setStatus] = useState<'loading' | 'live' | 'error'>('loading')
  const wrapRef = useRef<HTMLDivElement>(null)
  const health = useCamHealth(cameraName)
  const offline = health ? !health.online : false

  useEffect(() => {
    const v = wrapRef.current?.querySelector('video')
    if (!v) return
    const onPlay = () => setStatus('live')
    v.addEventListener('playing', onPlay)
    return () => v.removeEventListener('playing', onPlay)
  })

  return (
    <div ref={wrapRef} className="relative h-full w-full bg-black">
      {!offline && <StatusBadge status={status} />}
      {offline ? (
        <div className="flex h-full w-full flex-col items-center justify-center gap-2 text-white/70">
          <span className="text-2xl opacity-60">⚠</span>
          <p className="text-[12px] font-medium">Camera offline</p>
          <p className="text-[10px] opacity-70">No signal — will reconnect automatically</p>
        </div>
      ) : (
        <>
          <MsePlayer stream={stream} />
          {status === 'error' && <StillImage cam={cameraName} />}
        </>
      )}
    </div>
  )
}
