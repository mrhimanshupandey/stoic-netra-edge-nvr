/** Archive — Exports manager (local) + Cloud E2EE vault (VPS index, decrypt in-browser). */
import { useCallback, useEffect, useRef, useState } from 'react'
import { frigate } from '../lib/frigate'
import { useConfig } from '../hooks/useConfig'
import { Chip, Spinner, EmptyState, SecondaryButton, Field, Button } from '../components/Glass'
import { CircleSpinner } from '../components/icons'
import { getVpsConfig, saveVpsConfig, fetchArchive, fetchEnc, type ArchiveItem } from '../lib/vpsIndex'
import { decryptBundleToClip, bytesToObjectUrl } from '../lib/crypto'

// ---------- Cloud vault section ----------

interface VaultCfg { base: string; email: string; password: string }

function CloudVault() {
  const [cfg, setCfg] = useState<VaultCfg | null>(() => getVpsConfig())
  const [form, setForm] = useState<VaultCfg>({ base: 'https://app.stoicdnc.in/index', email: '', password: '' })
  const [editing, setEditing] = useState(false)
  const [items, setItems] = useState<ArchiveItem[] | null>(null)
  const [err, setErr] = useState('')
  const [loading, setLoading] = useState(false)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [playUrl, setPlayUrl] = useState<{ url: string; name: string } | null>(null)
  const urlRef = useRef<string | null>(null)

  const refresh = useCallback(async () => {
    if (!getVpsConfig()) return
    setLoading(true); setErr('')
    try { setItems(await fetchArchive()) }
    catch (e) { setErr(e instanceof Error ? e.message : 'fetch failed') }
    finally { setLoading(false) }
  }, [])

  useEffect(() => { if (cfg && !editing) void refresh() }, [cfg, editing, refresh])

  async function open(item: ArchiveItem) {
    if (urlRef.current) URL.revokeObjectURL(urlRef.current)
    setBusyId(item.review_id); setErr('')
    try {
      const enc = await fetchEnc(item.s3_object)
      const pem = localStorage.getItem('netra.clientPrivateKey')
      if (!pem) throw new Error('No client private key saved — add it below.')
      const { bytes } = await decryptBundleToClip(enc, pem)
      const url = bytesToObjectUrl(bytes)
      urlRef.current = url
      setPlayUrl({ url, name: `${item.cam}-${item.review_id}.mp4` })
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'decrypt failed')
    } finally { setBusyId(null) }
  }

  if (!cfg || editing) {
    return (
      <div className="glass-panel rounded-[var(--r-sheet)] p-3">
        <p className="mb-2 text-[12px] font-semibold uppercase tracking-wide ink-muted">Cloud vault (E2EE)</p>
        <p className="ink-faint mb-2 text-[11px]">
          Connect to your VPS archive. Clips are end-to-end encrypted — decryption happens
          on this device only.
        </p>
        <div className="flex flex-wrap items-end gap-2">
          <label className="flex flex-col gap-0.5 flex-1 min-w-40">
            <span className="ink-faint text-[10px] uppercase">Index URL</span>
            <Field value={form.base} onChange={(e) => setForm({ ...form, base: e.target.value })}
              placeholder="https://45.79.122.235:8010" />
          </label>
          <label className="flex flex-col gap-0.5 flex-1 min-w-32">
            <span className="ink-faint text-[10px] uppercase">Email</span>
            <Field value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="ops@…" />
          </label>
          <label className="flex flex-col gap-0.5 flex-1 min-w-32">
            <span className="ink-faint text-[10px] uppercase">Password</span>
            <Field type="password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
          </label>
          <Button onClick={() => { saveVpsConfig(form); setCfg(form); setEditing(false) }}>Save</Button>
          {cfg && <SecondaryButton onClick={() => setEditing(false)}>Cancel</SecondaryButton>}
        </div>
      </div>
    )
  }

  return (
    <div className="glass-panel rounded-[var(--r-sheet)] p-3">
      <div className="mb-2 flex items-center gap-2">
        <p className="text-[12px] font-semibold uppercase tracking-wide ink-muted">Cloud vault (E2EE)</p>
        <div className="flex-1" />
        <Chip onClick={() => void refresh()}>{loading ? '…' : '↻'}</Chip>
        <Chip onClick={() => setEditing(true)}>settings</Chip>
      </div>

      {/* client private key */}
      {!localStorage.getItem('netra.clientPrivateKey') ? (
        <div className="mb-2 rounded-[var(--r-control)] bg-[var(--panel-tint)] p-2.5">
          <p className="text-[11px] font-medium">Client private key needed</p>
          <p className="ink-faint mt-0.5 text-[11px]">
            Paste your RSA private key (PEM) once — it stays on this device and is never uploaded.
          </p>
          <KeyInput onSave={(pem) => { localStorage.setItem('netra.clientPrivateKey', pem); setErr('') }} />
        </div>
      ) : null}

      {err && <p className="mb-2 text-[12px] text-[var(--danger)]">{err}</p>}
      {loading && !items && <Spinner />}

      {items && items.length === 0 && (
        <EmptyState title="Cloud vault empty" hint="Encrypted clips appear here after alerts fire." />
      )}

      {items && items.length > 0 && (
        <>
          {playUrl && (
            <video controls autoPlay src={playUrl.url}
              className="mb-2 aspect-video w-full rounded-[var(--r-control)] bg-black" />
          )}
          <ul className="divide-y divide-black/5 dark:divide-white/10">
            {items.map((it) => (
              <li key={it.review_id} className="flex items-center gap-3 py-2">
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[12.5px] font-medium capitalize">{it.cam.replace(/_/g, ' ')}</div>
                  <div className="ink-faint truncate text-[11px]">{it.start_ts.replace('T', ' ').slice(0, 16)} UTC</div>
                </div>
                <button onClick={() => void open(it)} disabled={busyId === it.review_id}
                  className="glass-btn-secondary flex items-center gap-1.5 px-2.5 py-1 text-xs">
                  {busyId === it.review_id ? <CircleSpinner size={13} /> : '▶'} decrypt & play
                </button>
                <a href={`/index/s3/${it.s3_object}`} download={`${it.cam}-${it.review_id}.enc`}
                  className="glass-btn-secondary px-2.5 py-1 text-xs" title="download encrypted (.enc)">.enc</a>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  )
}

function KeyInput({ onSave }: { onSave: (pem: string) => void }) {
  const [val, setVal] = useState('')
  const [open, setOpen] = useState(false)
  if (!open) return <button onClick={() => setOpen(true)} className="glass-btn mt-1.5 px-3 py-1 text-[12px]">Add key</button>
  return (
    <div className="mt-1.5 space-y-1.5">
      <textarea value={val} onChange={(e) => setVal(e.target.value)}
        placeholder={'-----BEGIN PRIVATE KEY-----'}
        rows={4}
        className="glass-field w-full font-mono text-[10px]" />
      <div className="flex gap-2">
        <Button onClick={() => val.includes('PRIVATE KEY') && onSave(val)} disabled={!val.includes('PRIVATE KEY')}>Save key</Button>
        <SecondaryButton onClick={() => setOpen(false)}>Cancel</SecondaryButton>
      </div>
    </div>
  )
}

// ---------- Local exports manager ----------

export default function Archive() {
  void frigate // keep import for local exports section
  const { config } = useConfig()
  const cams = Object.keys(config?.cameras ?? {})
  const [tab, setTab] = useState<'cloud' | 'local'>('cloud')

  return (
    <div className="flex h-full min-h-0 flex-col gap-2.5 overflow-y-auto pr-0.5">
      <LocalExports cams={cams} tab={tab} setTab={setTab} />
      <CloudVault />
    </div>
  )
}

function LocalExports({ cams, tab, setTab }: {
  cams: string[]
  tab: 'cloud' | 'local'
  setTab: (t: 'cloud' | 'local') => void
}) {
  const [cam, setCam] = useState(cams[0] ?? '')
  const [startStr, setStartStr] = useState('')
  const [endStr, setEndStr] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)

  useEffect(() => { if (!cam && cams.length) setCam(cams[0]) }, [cams, cam])

  const now = new Date()
  const maxLocal = new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 16)

  async function create() {
    setMsg(null)
    const start = startStr ? new Date(startStr).getTime() / 1000 : NaN
    const end = endStr ? new Date(endStr).getTime() / 1000 : NaN
    if (Number.isNaN(start) || Number.isNaN(end) || end <= start) {
      setMsg({ ok: false, text: 'Pick a valid start and end.' }); return
    }
    setBusy(true)
    try {
      await frigate.createExport(cam, Math.floor(start), Math.floor(end))
      setMsg({ ok: true, text: 'Export queued — check the Record tab or Frigate UI for progress.' })
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error && e.message.includes('401') ? 'Not authorized' : 'Export failed' })
    } finally { setBusy(false) }
  }

  return (
    <div className="glass-panel rounded-[var(--r-sheet)] p-3">
      <div className="mb-2 flex items-center gap-2">
        {(['cloud', 'local'] as const).map((t) => (
          <button key={t} onClick={() => setTab(t)}
            aria-pressed={tab === t}
            className={`rounded-[var(--r-pill)] px-3 py-1 text-[11px] font-medium transition-colors ${
              tab === t ? 'bg-[var(--active)] text-[var(--accent-ink)]' : 'ink-muted hover:bg-[var(--hover)]'
            }`}>
            {t === 'cloud' ? '☁ Cloud vault' : '⭳ Local exports'}
          </button>
        ))}
      </div>

      {tab === 'local' && (
        <>
          <p className="mb-2 text-[12px] font-semibold uppercase tracking-wide ink-muted">Create export clip</p>
          <div className="flex flex-wrap items-end gap-2">
            <label className="flex flex-col gap-0.5">
              <span className="ink-faint text-[10px] uppercase">Camera</span>
              <select value={cam} onChange={(e) => setCam(e.target.value)} className="glass-field px-2 py-1.5 text-[12px] capitalize">
                {cams.map((c) => <option key={c} value={c}>{c.replace(/_/g, ' ')}</option>)}
              </select>
            </label>
            <label className="flex flex-col gap-0.5">
              <span className="ink-faint text-[10px] uppercase">Start</span>
              <input type="datetime-local" value={startStr} max={maxLocal} onChange={(e) => setStartStr(e.target.value)} className="glass-field px-2 py-1.5 text-[12px]" />
            </label>
            <label className="flex flex-col gap-0.5">
              <span className="ink-faint text-[10px] uppercase">End</span>
              <input type="datetime-local" value={endStr} max={maxLocal} onChange={(e) => setEndStr(e.target.value)} className="glass-field px-2 py-1.5 text-[12px]" />
            </label>
            <button onClick={() => void create()} disabled={busy || !startStr || !endStr}
              className="glass-btn px-3.5 py-2 text-[12px] font-medium disabled:opacity-40">
              {busy ? '…' : 'Export'}
            </button>
          </div>
          {msg && <p className={`mt-2 text-[12px] ${msg.ok ? 'text-[var(--success)]' : 'text-[var(--danger)]'}`}>{msg.text}</p>}
          <p className="ink-faint mt-2 text-[11px]">
            Exports are listed and downloadable from the Record tab timeline or the Frigate API at /api/exports.
          </p>
        </>
      )}
    </div>
  )
}
