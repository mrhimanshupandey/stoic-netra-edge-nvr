/** Archive — Exports manager: create mp4 clips from recordings, download, delete. */
import { useCallback, useEffect, useState } from 'react'
import { frigate } from '../lib/frigate'
import { useConfig } from '../hooks/useConfig'
import { Chip, Spinner, EmptyState, SecondaryButton } from '../components/Glass'

interface ExportItem {
  id: string
  camera: string
  name: string
  date: number
  video_path?: string
  in_progress?: boolean
}

function fmt(ts: number) {
  return new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(ts * 1000))
}
function fmtBytes(n?: number | null) {
  if (!n) return ''
  if (n > 1e9) return `${(n / 1e9).toFixed(1)} GB`
  if (n > 1e6) return `${(n / 1e6).toFixed(0)} MB`
  return `${(n / 1e3).toFixed(0)} KB`
}

export default function Archive() {
  const { config } = useConfig()
  const cams = Object.keys(config?.cameras ?? {})
  const [items, setItems] = useState<ExportItem[]>([])
  const [status, setStatus] = useState<'loading' | 'idle' | 'error'>('loading')
  const [cam, setCam] = useState('')
  // config loads async — adopt first camera once known
  useEffect(() => { if (!cam && cams.length) setCam(cams[0]) }, [cams, cam])
  const [startStr, setStartStr] = useState('')
  const [endStr, setEndStr] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [selected, setSelected] = useState<Set<string>>(new Set())

  const load = useCallback(() => {
    frigate.exports()
      .then((r) => { setItems(r as ExportItem[]); setStatus('idle') })
      .catch(() => setStatus('error'))
  }, [])
  useEffect(() => { load() }, [load])
  // refresh while any export is in progress
  useEffect(() => {
    if (!items.some((i) => i.in_progress)) return
    const t = window.setInterval(load, 4000)
    return () => window.clearInterval(t)
  }, [items, load])

  async function create() {
    setMsg(null)
    const start = startStr ? new Date(startStr).getTime() / 1000 : NaN
    const end = endStr ? new Date(endStr).getTime() / 1000 : NaN
    if (Number.isNaN(start) || Number.isNaN(end) || end <= start) {
      setMsg({ ok: false, text: 'Pick a valid start and end (end after start).' }); return
    }
    setBusy(true)
    try {
      await frigate.createExport(cam, Math.floor(start), Math.floor(end))
      setMsg({ ok: true, text: 'Export queued — it will appear below when done.' })
      setStartStr(''); setEndStr('')
      window.setTimeout(load, 1500)
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error && e.message.includes('401') ? 'Not authorized' : 'Export failed — check the range has recordings.' })
    } finally { setBusy(false) }
  }

  async function delSelected() {
    const ids = [...selected]
    if (!ids.length) return
    try {
      await fetch('api/exports/delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-TOKEN': '1' },
        body: JSON.stringify({ ids }),
      })
      setSelected(new Set())
      load()
    } catch { setMsg({ ok: false, text: 'Delete failed' }) }
  }

  function toggleSel(id: string) {
    setSelected((s) => {
      const n = new Set(s)
      if (n.has(id)) n.delete(id); else n.add(id)
      return n
    })
  }

  // datetime-local min/max sensible bounds
  const now = new Date()
  const maxLocal = new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 16)

  return (
    <div className="flex h-full min-h-0 flex-col gap-3 overflow-y-auto pr-0.5">
      {/* create */}
      <div className="glass-panel rounded-[var(--r-sheet)] p-3">
        <p className="mb-2 text-[12px] font-semibold uppercase tracking-wide ink-muted">Create export clip</p>
        <div className="flex flex-wrap items-end gap-2">
          <label className="flex flex-col gap-0.5">
            <span className="ink-faint text-[10px] uppercase">Camera</span>
            <select value={cam} onChange={(e) => setCam(e.target.value)}
              className="glass-field px-2 py-1.5 text-[12px] capitalize">
              {cams.map((c) => <option key={c} value={c}>{c.replace(/_/g, ' ')}</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-0.5">
            <span className="ink-faint text-[10px] uppercase">Start</span>
            <input type="datetime-local" value={startStr} max={maxLocal} onChange={(e) => setStartStr(e.target.value)}
              className="glass-field px-2 py-1.5 text-[12px]" />
          </label>
          <label className="flex flex-col gap-0.5">
            <span className="ink-faint text-[10px] uppercase">End</span>
            <input type="datetime-local" value={endStr} max={maxLocal} onChange={(e) => setEndStr(e.target.value)}
              className="glass-field px-2 py-1.5 text-[12px]" />
          </label>
          <button onClick={() => void create()} disabled={busy || !startStr || !endStr}
            className="glass-btn px-3.5 py-2 text-[12px] font-medium disabled:opacity-40">
            {busy ? '…' : 'Export'}
          </button>
        </div>
        {msg && <p className={`mt-2 text-[12px] ${msg.ok ? 'text-[var(--success)]' : 'text-[var(--danger)]'}`}>{msg.text}</p>}
      </div>

      {/* library */}
      <div className="flex items-center gap-2">
        <p className="text-[12px] font-semibold uppercase tracking-wide ink-muted">Library</p>
        <span className="ink-faint text-[11px]">{items.length}</span>
        <div className="flex-1" />
        {selected.size > 0 && (
          <SecondaryButton onClick={() => void delSelected()} className="!text-[var(--danger)]">
            Delete ({selected.size})
          </SecondaryButton>
        )}
      </div>

      {status === 'loading' && <Spinner />}
      {status === 'error' && <p className="py-6 text-center text-[13px] text-[var(--danger)]">Couldn't load exports.</p>}
      {status === 'idle' && items.length === 0 && (
        <EmptyState title="No exports yet" hint="Create a clip above from any recorded time range." />
      )}

      {status === 'idle' && items.length > 0 && (
        <ul className="divide-y divide-black/5">
          {items.map((ex) => (
            <li key={ex.id} className="flex items-center gap-3 px-1 py-2">
              <input type="checkbox" checked={selected.has(ex.id)} onChange={() => toggleSel(ex.id)}
                aria-label={`select ${ex.name}`} className="h-3.5 w-3.5 accent-[var(--accent)]" />
              <div className="min-w-0 flex-1">
                <div className="truncate text-[12.5px] font-medium capitalize">{ex.camera.replace(/_/g, ' ')}</div>
                <div className="ink-faint truncate text-[11px]">{fmt(ex.date)}</div>
              </div>
              {ex.in_progress ? (
                <Chip>rendering…</Chip>
              ) : (
                <>
                  <span className="ink-faint hidden text-[11px] sm:block">{fmtBytes((ex as unknown as { size?: number }).size)}</span>
                  <a href={`exports/${ex.id}.mp4`} download className="glass-btn-secondary px-2.5 py-1 text-xs">⭳ download</a>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
