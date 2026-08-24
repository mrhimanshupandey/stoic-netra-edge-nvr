/** Archive — export manager: create mp4 slices from recordings, download, delete. */
import { useEffect, useState } from 'react'
import { frigate } from '../lib/frigate'
import { useConfig } from '../hooks/useConfig'
import { Chip, Spinner, EmptyState, Field } from '../components/Glass'

interface ExportRow { id?: string; name?: string; camera?: string; start_time?: number; end_time?: number; size?: number }

function fmtSize(n?: number) {
  if (!n) return '—'
  if (n > 1e9) return `${(n / 1e9).toFixed(1)} GB`
  if (n > 1e6) return `${(n / 1e6).toFixed(0)} MB`
  return `${(n / 1e3).toFixed(0)} KB`
}

export default function Archive() {
  const { config } = useConfig()
  const cams = Object.keys(config?.cameras ?? {})
  const [rows, setRows] = useState<ExportRow[]>([])
  const [loading, setLoading] = useState(true)
  const [cam, setCam] = useState(cams[0] ?? '')
  const [mins, setMins] = useState(5)
  const [msg, setMsg] = useState('')

  async function reload() {
    setLoading(true)
    try { setRows((await frigate.exports()) as ExportRow[]) } catch { /* ignore */ }
    setLoading(false)
  }
  useEffect(() => { reload() }, [])

  async function create() {
    setMsg('')
    const end = Math.floor(Date.now() / 1000) - 10
    const start = end - mins * 60
    try {
      await frigate.createExport(cam, start, end)
      setMsg('Export queued — refresh in a few seconds.')
      setTimeout(reload, 4000)
    } catch {
      setMsg('Export failed — check engine connectivity.')
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-col gap-2.5 overflow-y-auto pr-0.5">
      <section className="glass-panel rounded-[var(--r-sheet)] p-3.5">
        <p className="mb-2 text-[13px] font-semibold">Create export</p>
        <p className="ink-faint mb-2.5 text-[11px]">Saves the last N minutes of a camera to a downloadable mp4.</p>
        <div className="flex flex-wrap items-center gap-2">
          {cams.map((c) => <Chip key={c} active={cam === c} onClick={() => setCam(c)}>{c.replace(/_/g, ' ')}</Chip>)}
          <Field type="number" min={1} max={60} value={mins} onChange={(e) => setMins(Number(e.target.value))} className="w-16" />
          <span className="ink-faint text-[11px]">min</span>
          <button onClick={create} className="glass-btn px-3 py-1.5 text-[12px] font-medium" disabled={!cam}>Export</button>
        </div>
        {msg && <p className="mt-2 text-[12px] text-[var(--accent-ink)]">{msg}</p>}
      </section>

      <section className="glass-panel rounded-[var(--r-sheet)] p-3.5">
        <div className="mb-2 flex items-center">
          <p className="text-[13px] font-semibold">Library</p>
          <div className="flex-1" />
          <button onClick={reload} className="glass-btn-secondary px-2 py-1 text-[11px]">Refresh</button>
        </div>
        {loading ? <Spinner /> : rows.length === 0
          ? <EmptyState title="No exports yet" hint="Create one above — it appears here when done." />
          : (
            <ul className="divide-y divide-black/5">
              {rows.map((r, i) => (
                <li key={i} className="flex items-center gap-3 py-2">
                  <span className="text-[12px] font-medium capitalize">{(r.camera ?? r.name ?? 'export').replace(/_/g, ' ')}</span>
                  <span className="ink-faint text-[11px]">{fmtSize(r.size)}</span>
                  <div className="flex-1" />
                  {r.id && <a href={`api/exports/${r.name ?? r.id}`} download className="glass-btn-secondary px-2 py-1 text-[11px]">Download</a>}
                </li>
              ))}
            </ul>
          )}
      </section>
    </div>
  )
}
