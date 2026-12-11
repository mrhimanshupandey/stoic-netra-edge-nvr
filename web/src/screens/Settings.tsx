/** Settings — system health gauges (WS-fed) + per-camera toggles. */
import { useEffect, useState } from 'react'
import { frigate } from '../lib/frigate'
import { useConfig, invalidateConfig } from '../hooks/useConfig'
import { useFrigateStats } from '../lib/ws'
import { Toggle, Spinner } from '../components/Glass'
import { boxUrl } from '../lib/transport'
import { remoteToken } from '../lib/transport'

interface Stats {
  cameras?: Record<string, { camera_fps?: number; detection_fps?: number; detection_enabled?: boolean; process_fps?: number }>
  detectors?: Record<string, { inference_speed?: number; detection_start?: number }>
  service?: { uptime?: number; version?: string; storage?: Record<string, { used?: number; total?: number }> }
}

function fmtUptime(s?: number) {
  if (!s) return '—'
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60)
  return d ? `${d}d ${h}h` : h ? `${h}h ${m}m` : `${m}m`
}

function CamEditor({ name, cam }: { name: string; cam: Record<string, unknown> }) {
  const detectCfg = (cam.detect ?? {}) as { enabled?: boolean }
  const snapCfg = (cam.snapshots ?? {}) as { enabled?: boolean }
  const recCfg = (cam.record ?? {}) as { enabled?: boolean }
  const [detect, setDetect] = useState(!!detectCfg.enabled)
  const [snaps, setSnaps] = useState(!!snapCfg.enabled)
  const [record, setRecord] = useState(!!recCfg.enabled)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [saving, setSaving] = useState(false)

  async function apply() {
    setSaving(true); setMsg(null)
    try {
      const tok = remoteToken()
      const res = await fetch(boxUrl('api/config/set'), {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-TOKEN': '1', ...(tok ? { Authorization: `Bearer ${tok}` } : {}) },
        body: JSON.stringify({ config_data: { cameras: { [name]: { detect: { enabled: detect }, snapshots: { enabled: snaps }, record: { enabled: record } } } } }),
      })
      if (res.ok) {
        setMsg({ ok: true, text: 'Applied — engine restarts to apply' })
        invalidateConfig()
      } else if (res.status === 401) setMsg({ ok: false, text: 'Admin role required' })
      else if (res.status === 502) setMsg({ ok: false, text: 'Engine restarting — retry in ~20s' })
      else setMsg({ ok: false, text: `Failed (HTTP ${res.status})` })
    } finally { setSaving(false) }
  }

  return (
    <div className="glass rounded-[var(--r-control)] p-3">
      <div className="mb-2 text-[13px] font-semibold capitalize">{name.replace(/_/g, ' ')}</div>
      <div className="grid grid-cols-1 gap-x-4 gap-y-1.5 sm:grid-cols-2">
        <Toggle label="Detection" on={detect} set={setDetect} />
        <Toggle label="Snapshots" on={snaps} set={setSnaps} />
        <Toggle label="Recording" on={record} set={setRecord} />
      </div>
      <div className="mt-2 flex items-center gap-2">
        <button onClick={apply} disabled={saving} className="glass-btn px-3 py-1.5 text-[12px] font-medium">{saving ? '…' : 'Apply'}</button>
        {msg && <span className={`text-[12px] ${msg.ok ? 'text-[var(--success)]' : 'text-[var(--danger)]'}`}>{msg.text}</span>}
      </div>
    </div>
  )
}

export default function Settings() {
  const { config, loading } = useConfig()
  const stats = useFrigateStats<Stats | null>(null)
  const [poll, setPoll] = useState<Stats | null>(null)

  // WS stats topic + 10s poll fallback
  useEffect(() => {
    const id = setInterval(() => { frigate.stats<Stats>().then(setPoll).catch(() => {}) }, 10000)
    frigate.stats<Stats>().then(setPoll).catch(() => {})
    return () => clearInterval(id)
  }, [])

  const live = stats ?? poll
  const storage = live?.service?.storage?.['/media/frigate']
  const diskPct = storage?.total ? Math.round(((storage.used ?? 0) / storage.total) * 100) : null

  if (loading && !live) return <Spinner />

  return (
    <div className="flex h-full min-h-0 flex-col gap-2.5 overflow-y-auto pr-0.5">
      <section className="glass-panel rounded-[var(--r-sheet)] p-3.5">
        <div className="mb-2 flex items-center">
          <p className="text-[13px] font-semibold">System</p>
          <div className="flex-1" />
          <span className="glass-chip px-2 py-0.5 text-[10px]">{String(live?.service?.version ?? '')}</span>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Gauge k="Uptime" v={fmtUptime(live?.service?.uptime)} />
          <Gauge k="Detector" v={live?.detectors ? `${Object.values(live.detectors)[0]?.inference_speed ?? '—'} ms/inf` : '—'} />
          <Gauge k="Storage" v={diskPct != null ? `${diskPct}% used` : '—'} warn={diskPct != null && diskPct > 85} />
          <Gauge k="Cameras live" v={`${Object.values(live?.cameras ?? {}).filter((c) => (c.camera_fps ?? 0) > 0).length}/${Object.keys(live?.cameras ?? {}).length}`} />
        </div>
      </section>

      <section className="glass-panel rounded-[var(--r-sheet)] p-3.5">
        <p className="mb-2 text-[13px] font-semibold">Cameras</p>
        {Object.entries(config?.cameras ?? {}).map(([n, c]) => <CamEditor key={n} name={n} cam={c} />)}
      </section>

      <section className="glass-panel rounded-[var(--r-sheet)] p-3.5">
        <p className="text-[13px] font-semibold">Restart engine</p>
        <p className="ink-faint mb-2 text-[11px]">Applies pending config changes. Live feeds drop for ~30 seconds.</p>
        <RestartButton />
      </section>
    </div>
  )
}

function RestartButton() {
  const [confirming, setConfirming] = useState(false)
  const [msg, setMsg] = useState('')
  async function doRestart() {
    setMsg('Restarting…')
    try {
      const tok = remoteToken()
      await fetch(boxUrl('api/restart'), { method: 'POST', headers: { 'X-CSRF-TOKEN': '1', ...(tok ? { Authorization: `Bearer ${tok}` } : {}) } })
      setMsg('Restart signal sent.')
    } catch { setMsg('Restart failed.') }
  }
  return (
    <div className="flex items-center gap-2">
      {!confirming
        ? <button onClick={() => setConfirming(true)} className="glass-btn-secondary px-3 py-1.5 text-[12px]">Restart</button>
        : (<>
          <button onClick={doRestart} className="glass-btn px-3 py-1.5 text-[12px] font-medium" style={{ background: 'var(--danger)', color: '#fff' }}>Confirm restart</button>
          <button onClick={() => setConfirming(false)} className="glass-btn-secondary px-3 py-1.5 text-[12px]">Cancel</button>
        </>)}
      {msg && <span className="ink-faint text-[12px]">{msg}</span>}
    </div>
  )
}

function Gauge({ k, v, warn }: { k: string; v: string; warn?: boolean }) {
  return (
    <div className="rounded-[var(--r-control)] bg-black/[0.035] px-2.5 py-1.5">
      <div className="ink-faint text-[10px] uppercase tracking-wide">{k}</div>
      <div className={`text-[13px] font-semibold ${warn ? 'text-[var(--danger)]' : ''}`}>{v}</div>
    </div>
  )
}
