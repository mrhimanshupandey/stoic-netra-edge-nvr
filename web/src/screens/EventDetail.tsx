/** EventDetail — clip/snapshot, facts, retain / false-positive / sub-label actions. */
import { useEffect, useState } from 'react'
import { frigate, type FrigateEvent } from '../lib/frigate'
import { Modal } from '../components/Glass'

export default function EventDetail({ id, onClose }: { id: string; onClose: () => void }) {
  const [ev, setEv] = useState<FrigateEvent | null>(null)
  const [status, setStatus] = useState<'loading' | 'idle' | 'error'>('loading')
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)

  useEffect(() => {
    frigate.event(id).then((e) => { setEv(e); setStatus('idle') }).catch(() => setStatus('error'))
  }, [id])

  async function action(label: string, fn: () => Promise<unknown>) {
    try { await fn(); setMsg({ ok: true, text: `${label} ✓` }) }
    catch (e) { setMsg({ ok: false, text: e instanceof Error && e.message.includes('401') ? 'Not authorized' : `${label} failed` }) }
  }

  const pct = (n?: number) => (n == null ? '—' : `${Math.round(n * 100)}%`)
  const fmtDate = (ts: number) => new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit' }).format(new Date(ts * 1000))

  return (
    <Modal onClose={onClose}>
      <div className="mb-2 flex items-center gap-2">
        <h3 className="text-[14px] font-semibold capitalize">
          {ev ? `${ev.camera.replace(/_/g, ' ')} · ${ev.label}` : 'Event'}
        </h3>
        <div className="flex-1" />
        <button onClick={onClose} className="glass-btn-secondary px-2.5 py-1 text-xs">✕</button>
      </div>

      {status === 'loading' && <p className="ink-muted py-8 text-center">Loading…</p>}
      {status === 'error' && <p className="py-6 text-center text-[var(--danger)]">Could not load this event.</p>}

      {ev && (
        <>
          {ev.has_clip
            ? <video controls autoPlay src={`api/events/${ev.id}/clip.mp4`} className="aspect-video w-full rounded-[var(--r-control)] bg-black" />
            : <img src={`api/events/${ev.id}/snapshot.jpg`} alt="snapshot" className="aspect-video w-full object-cover" />}

          <div className="mt-3 grid grid-cols-2 gap-2.5">
            <Fact k="Label" v={`${ev.label} · ${pct(ev.top_score)}`} />
            <Fact k="Camera" v={ev.camera.replace(/_/g, ' ')} />
            <Fact k="Start" v={fmtDate(ev.start_time)} />
            <Fact k="End" v={ev.end_time ? fmtDate(ev.end_time) : 'ongoing'} />
            <Fact k="Score" v={pct(ev.score)} />
            <Fact k="False positive" v={ev.false_positive ? 'yes — marked' : 'no'} />
          </div>

          {ev.zones?.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {ev.zones.map((z) => <span key={z} className="glass-chip px-2 py-0.5 text-[11px]">zone · {z}</span>)}
              {ev.sub_label && <span className="glass-chip px-2 py-0.5 text-[11px]">sub · {ev.sub_label}</span>}
            </div>
          )}

          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button onClick={() => action('Retained 30 days', () => frigate.eventRetain(ev.id))} className="glass-btn px-3 py-1.5 text-[12px] font-medium">Keep 30d</button>
            {!ev.false_positive && (
              <button onClick={() => action('Marked false positive', () => frigate.eventFalsePositive(ev.id))} className="glass-btn-secondary px-3 py-1.5 text-[12px]">Mark false positive</button>
            )}
            {msg && <span className={`text-[12px] ${msg.ok ? 'text-[var(--success)]' : 'text-[var(--danger)]'}`}>{msg.text}</span>}
          </div>
        </>
      )}
    </Modal>
  )
}

function Fact({ k, v }: { k: string; v: string }) {
  return (
    <div className="rounded-[var(--r-control)] bg-black/[0.035] px-2.5 py-1.5">
      <div className="ink-faint text-[10px] uppercase tracking-wide">{k}</div>
      <div className="text-[12.5px] font-medium">{v}</div>
    </div>
  )
}
