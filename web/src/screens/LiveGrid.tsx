/** Live — glass grid of all cameras from config; click opens CameraDetail. */
import { useConfig } from '../hooks/useConfig'
import { LivePlayer, StillImage } from '../components/player/LivePlayer'
import { Spinner, EmptyState } from '../components/Glass'

export default function LiveGrid({ onOpen }: { onOpen: (cam: string) => void }) {
  const { config, loading } = useConfig()

  if (loading) return <div className="grid h-full place-items-center"><Spinner /></div>

  const cams = Object.keys(config?.cameras ?? {})
  if (!cams.length) {
    return <EmptyState title="No cameras configured" hint="Add cameras to your Frigate config and restart." />
  }

  const cols = cams.length <= 1 ? 'grid-cols-1' : cams.length <= 4 ? 'sm:grid-cols-2' : 'sm:grid-cols-2 xl:grid-cols-3'

  return (
    <div className={`grid h-full min-h-0 gap-2.5 overflow-y-auto pr-0.5 ${cols} auto-rows-min`}>
      {cams.map((cam) => (
        <button
          key={cam}
          onClick={() => onOpen(cam)}
          className="group relative aspect-video overflow-hidden rounded-[var(--r-sheet)] border border-black/10 bg-black text-left shadow-sm transition-transform active:scale-[0.99]"
        >
          <LivePlayer cameraName={cam} config={config} />
          <span className="absolute bottom-1.5 left-2 z-10 rounded-full bg-black/45 px-2 py-0.5 text-[11px] font-medium text-white backdrop-blur">
            {cam.replace(/_/g, ' ')}
          </span>
          <span className="absolute right-1.5 top-1.5 z-10 hidden rounded-full bg-black/45 px-2 py-0.5 text-[10px] text-white backdrop-blur group-hover:block">
            open ▦
          </span>
        </button>
      ))}
    </div>
  )
}

export { StillImage }
