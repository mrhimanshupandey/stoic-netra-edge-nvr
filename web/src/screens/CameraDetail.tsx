/** Fullscreen camera overlay: live feed, snapshot download, mode switch. */
import { useEffect, useState } from 'react'
import { Modal, Chip } from '../components/Glass'
import { MsePlayer, StillImage, liveStreamFor } from '../components/player/LivePlayer'
import { useConfig } from '../hooks/useConfig'
import { boxUrl } from '../lib/transport'

type Mode = 'live' | 'snapshot'

export default function CameraDetail({ cam, onClose }: { cam: string; onClose: () => void }) {
  const { config } = useConfig()
  const [mode, setMode] = useState<Mode>(() => (localStorage.getItem(`netra.mode.${cam}`) as Mode) || 'live')

  useEffect(() => { localStorage.setItem(`netra.mode.${cam}`, mode) }, [cam, mode])

  // Esc closes
  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [onClose])

  return (
    <Modal onClose={onClose}>
      <div className="mb-2 flex items-center gap-2">
        <h3 className="text-[14px] font-semibold capitalize">{cam.replace(/_/g, ' ')}</h3>
        <div className="flex-1" />
        <Chip active={mode === 'live'} onClick={() => setMode('live')}>Live</Chip>
        <Chip active={mode === 'snapshot'} onClick={() => setMode('snapshot')}>Snapshot</Chip>
        <a href={boxUrl(`api/${cam}/latest.jpg`)} download={`${cam}.jpg`} className="glass-btn-secondary px-2.5 py-1 text-xs">⭳ jpg</a>
        <button onClick={onClose} className="glass-btn-secondary px-2.5 py-1 text-xs" aria-label="Close">✕</button>
      </div>

      <div className="aspect-video w-full overflow-hidden rounded-[var(--r-control)] bg-black">
        {mode === 'live' ? <MsePlayer stream={liveStreamFor(cam, config)} /> : <StillImage cam={cam} />}
      </div>
      <p className="ink-faint mt-2 text-[11px]">
        Esc to close · PTZ controls activate automatically when a camera supports it.
      </p>
    </Modal>
  )
}
