/** Live player: MSE via go2rtc WS, snapshot fallback. Glass chrome. */
import { useEffect, useRef, useState } from 'react'
import { StatusBadge } from '../Glass'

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

/** MSE player fed by go2rtc's /live/mse/api/ws WebSocket. */
export function MsePlayer({ stream }: { stream: string }) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const [error, setError] = useState(false)

  useEffect(() => {
    const video = videoRef.current
    if (!video) return
    let ws: WebSocket | null = null
    let sb: SourceBuffer | null = null
    const ms = new MediaSource()
    const url = URL.createObjectURL(ms)
    video.src = url

    const onSourceOpen = () => {
      const proto = location.protocol === 'https:' ? 'wss' : 'ws'
      ws = new WebSocket(`${proto}://${location.host}/live/mse/api/ws?src=${stream}`)
      ws.binaryType = 'arraybuffer'
      ws.onmessage = (ev) => {
        if (typeof ev.data === 'string') {
          // go2rtc sends the mime type as its first text message
          if (!sb && MediaSource.isTypeSupported(ev.data)) {
            sb = ms.addSourceBuffer(ev.data as string)
            sb.mode = 'segments'
          }
          return
        }
        if (sb && !sb.updating) {
          try { sb.appendBuffer(ev.data as ArrayBuffer) } catch { /* quota */ }
        }
      }
    }
    ms.addEventListener('sourceopen', onSourceOpen)

    return () => {
      ws?.close()
      URL.revokeObjectURL(url)
    }
  }, [stream])

  if (error) return <StillImage cam={stream} />
  return (
    <video ref={videoRef} muted autoPlay playsInline className="h-full w-full object-cover"
      onError={() => setError(true)} />
  )
}

export type LiveMode = 'mse' | 'snapshot'

/** Mode chooser + status badge wrapper. */
export function LivePlayer({ cameraName, config }: {
  cameraName: string
  config?: Record<string, unknown> | null
}) {
  const stream = liveStreamFor(cameraName, config)
  const [status, setStatus] = useState<'loading' | 'live' | 'error'>('loading')
  const wrapRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const v = wrapRef.current?.querySelector('video')
    if (!v) return
    const onPlay = () => setStatus('live')
    v.addEventListener('playing', onPlay)
    return () => v.removeEventListener('playing', onPlay)
  })

  return (
    <div ref={wrapRef} className="relative h-full w-full bg-black">
      <StatusBadge status={status} />
      <MsePlayer stream={stream} />
      {status === 'error' && <StillImage cam={cameraName} />}
    </div>
  )
}
