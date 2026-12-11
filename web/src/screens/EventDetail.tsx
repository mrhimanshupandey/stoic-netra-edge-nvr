/** EventDetail — clip/snapshot, facts, retain / false-positive / sub-label / delete actions. */
import { useEffect, useState } from 'react'
import { frigate, type FrigateEvent } from '../lib/frigate'
import { Modal } from '../components/Glass'
import { DownloadIcon } from '../components/icons'
import { boxUrl, siteBoxUrl } from '../lib/transport'
import { useFrigateAuth } from '../lib/session'

export default function EventDetail({ id, siteId, onClose }: { id: string; siteId?: string; onClose: () => void }) {
  const { canWrite } = useFrigateAuth() // cosmetic: server enforces perms
  const [ev, setEv] = useState<FrigateEvent | null>(null)
  const [status, setStatus] = useState<'loading' | 'idle' | 'error'>('loading')
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [confirmDel, setConfirmDel] = useState(false)
  const [subEditing, setSubEditing] = useState(false)
  const [subDraft, setSubDraft] = useState('')

  const load = () => frigate.event(id).then((e) => { setEv(e); setStatus('idle') }).catch(() => setStatus('error'))
  useEffect(() => { void load() }, [id])

  async function action(label: string, fn: () => Promise<unknown>, reloadAfter = true) {
    try { await fn(); if (reloadAfter) await load(); setMsg({ ok: true, text: `${label} ✓` }) }
    catch (e) { setMsg({ ok: false, text: e instanceof Error && e.message.includes('401') ? 'Not authorized (admin only)' : `${label} failed` }) }
  }

  async function toggleFp() {
    await action(ev?.false_positive ? 'Unmarked false positive' : 'Marked false positive', () => frigate.eventFalsePositive(id))
  }
  async function toggleRetain() {
    if (ev?.retain_indefinitely) await action('Retention removed', () => frigate.eventUnretain(id))
    else await action('Kept 30 days', () => frigate.eventRetain(id))
  }
  async function saveSubLabel() {
    setSubEditing(false)
    await action(subDraft ? `Sub-label "${subDraft}"` : 'Sub-label cleared', () => frigate.eventSubLabel(id, subDraft || null))
  }
  async function del() {
    try { await frigate.eventDelete(id); onClose() } catch { setMsg({ ok: false, text: 'Delete failed' }) }
  }

  const pct = (n?: number) => (n == null ? '—' : `${Math.round(n * 100)}%`)
  // S5: media pinned to the ITEM's site when given (cross-site open);
  // defaults to the current site context (callers setSite before opening).
  const mediaUrl = (p: string) => (siteId ? siteBoxUrl(siteId, p) : boxUrl(p))
  const fmtDate = (ts: number) => new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit' }).format(new Date(ts * 1000))

  return (
    <Modal onClose={onClose}>
      <div className="mb-2 flex items-center gap-2">
        <h3 className="text-[14px] font-semibold capitalize">
          {ev ? `${ev.camera.replace(/_/g, ' ')} · ${ev.label}` : 'Event'}
        </h3>
        <div className="flex-1" />
        <a href={mediaUrl(`api/events/${id}/clip.mp4`)} download={`${ev?.camera}-${id}.mp4`}
          className="glass-btn-secondary flex items-center px-2.5 py-1 text-xs" title="download clip"><DownloadIcon /></a>
        {canWrite && <button onClick={() => { if (!confirmDel) { setConfirmDel(true); window.setTimeout(() => setConfirmDel(false), 3000) } else void del() }}
          className={`px-2.5 py-1 text-xs ${confirmDel ? 'bg-[var(--danger)] text-white' : 'glass-btn-secondary'}`}>
          {confirmDel ? 'sure?' : 'delete'}
        </button>}
        <button onClick={onClose} className="glass-btn-secondary px-2.5 py-1 text-xs">✕</button>
      </div>

      {status === 'loading' && <p className="ink-muted py-8 text-center">Loading…</p>}
      {status === 'error' && <p className="py-6 text-center text-[var(--danger)]">Could not load this event.</p>}

      {ev && (
        <>
          {ev.has_clip
            ? <video controls autoPlay src={mediaUrl(`api/events/${id}/clip.mp4`)} className="aspect-video w-full rounded-[var(--r-control)] bg-black" />
            : <img src={mediaUrl(`api/events/${id}/snapshot.jpg`)} alt="snapshot" className="aspect-video w-full object-cover" />}

          <div className="mt-3 grid grid-cols-2 gap-2.5">
            <Fact k="Label" v={`${ev.label} · ${pct(ev.top_score)}`} />
            <Fact k="Camera" v={ev.camera.replace(/_/g, ' ')} />
            <Fact k="Start" v={fmtDate(ev.start_time)} />
            <Fact k="End" v={ev.end_time ? fmtDate(ev.end_time) : 'ongoing'} />
            <Fact k="Score" v={pct(ev.score)} />
            <Fact k="False positive" v={ev.false_positive ? 'yes — marked' : 'no'} />
          </div>

          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            {ev.zones?.map((z) => <span key={z} className="glass-chip px-2 py-0.5 text-[11px]">zone · {z}</span>)}
            {!subEditing && (
              <button onClick={() => { setSubDraft(ev.sub_label ?? ''); setSubEditing(true) }}
                className="glass-chip px-2 py-0.5 text-[11px] hover:bg-[var(--active)]">
                {ev.sub_label ? `sub · ${ev.sub_label} ✎` : '+ sub-label'}
              </button>
            )}
            {subEditing && (
              <span className="flex items-center gap-1.5">
                <input autoFocus value={subDraft} onChange={(e) => setSubDraft(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') void saveSubLabel(); if (e.key === 'Escape') setSubEditing(false) }}
                  placeholder="name…" className="glass-field px-2 py-0.5 text-[11px] w-32" />
                <button onClick={() => void saveSubLabel()} className="text-[11px] text-[var(--accent-ink)] font-medium">save</button>
                <button onClick={() => setSubEditing(false)} className="ink-faint text-[11px]">esc</button>
              </span>
            )}
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button onClick={() => void toggleRetain()} className="glass-btn px-3 py-1.5 text-[12px] font-medium">
              {ev.retain_indefinitely ? 'Stop keeping' : 'Keep 30d'}
            </button>
            <button onClick={() => void toggleFp()} className={`px-3 py-1.5 text-[12px] ${ev.false_positive ? 'glass-btn' : 'glass-btn-secondary'}`}>
              {ev.false_positive ? 'Unmark FP' : 'Mark false positive'}
            </button>
            {msg && <span className={`text-[12px] ${msg.ok ? 'text-[var(--success)]' : 'text-[var(--danger)]'}`}>{msg.text}</span>}
          </div>
        </>
      )}
    </Modal>
  )
}

function Fact({ k, v }: { k: string; v: string }) {
  return (
    <div className="rounded-[var(--r-control)] bg-[var(--panel-tint)] px-2.5 py-1.5">
      <div className="ink-faint text-[10px] uppercase tracking-wide">{k}</div>
      <div className="text-[12.5px] font-medium">{v}</div>
    </div>
  )
}
