/** Password reset screens — Forgot (request link) + Reset (set new password).
 *  Talks to the VPS index API (/auth/reset-request, /auth/reset-confirm).
 *  VPS base URL resolved from the cloud-vault config if present, else same-origin
 *  /index path (caddy) so it works both local and remote. */
import { useState } from 'react'
import { Field } from '../components/Glass'

function vpsBase(): string {
  try {
    const raw = localStorage.getItem('netra.vps')
    if (raw) {
      const cfg = JSON.parse(raw) as { base?: string }
      if (cfg.base) return cfg.base.replace(/\/$/, '')
    }
  } catch { /* ignore */ }
  return '/index'
}

export function ForgotPassword({ onBack }: { onBack: () => void }) {
  const [email, setEmail] = useState('')
  const [sent, setSent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setError(''); setBusy(true)
    try {
      // generic response either way — show success state regardless
      await fetch(`${vpsBase()}/auth/reset-request`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim().toLowerCase() }),
      })
      setSent(true)
    } catch {
      setError('Network error — try again')
    } finally { setBusy(false) }
  }

  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-5 bg-[var(--bg)] p-6">
      <div className="text-center">
        <span className="text-3xl">◉</span>
        <h1 className="mt-1 text-xl font-bold tracking-tight">Reset password</h1>
        <p className="ink-faint text-[12px]">We'll email you a reset link</p>
      </div>

      {sent ? (
        <div className="glass-panel w-full max-w-xs space-y-2 rounded-[var(--r-sheet)] p-4 text-center">
          <p className="text-[13px] font-medium">Check your inbox</p>
          <p className="ink-faint text-[12px]">
            If an account exists for <b>{email}</b>, a reset link is on its way.
            It expires in 30 minutes.
          </p>
          <button onClick={onBack} className="glass-btn-secondary w-full py-1.5 text-[12px]">
            Back to sign in
          </button>
        </div>
      ) : (
        <form onSubmit={submit} className="glass-panel w-full max-w-xs space-y-3 rounded-[var(--r-sheet)] p-4">
          <Field type="email" placeholder="email" value={email}
            onChange={(e) => setEmail(e.target.value)} autoComplete="email" required />
          {error && <p className="text-center text-[12px] text-[var(--danger)]">{error}</p>}
          <button type="submit" disabled={busy || !email}
            className="glass-btn w-full py-1.5 text-[12px] font-medium disabled:opacity-40">
            {busy ? '…' : 'Send reset link'}
          </button>
          <button type="button" onClick={onBack}
            className="ink-faint w-full text-center text-[11px] hover:underline">
            Back to sign in
          </button>
        </form>
      )}
      <p className="ink-faint text-[11px]">E2E-ready NVR · runs entirely on your hardware</p>
    </div>
  )
}

export function ResetPassword({ token, onDone }: { token: string; onDone: () => void }) {
  const [pw, setPw] = useState('')
  const [confirm, setConfirm] = useState('')
  const [show, setShow] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)

  const strength = (() => {
    let s = 0
    if (pw.length >= 12) s++
    if (/[A-Z]/.test(pw)) s++
    if (/[0-9]/.test(pw)) s++
    if (/[^A-Za-z0-9]/.test(pw)) s++
    return s // 0..4
  })()

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    if (pw !== confirm) { setError('Passwords do not match'); return }
    if (strength < 2) { setError('Password too weak — mix cases, numbers, symbols'); return }
    setBusy(true)
    try {
      const res = await fetch(`${vpsBase()}/auth/reset-confirm`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, new_password: pw }),
      })
      const d = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(d.detail === 'invalid or expired token'
        ? 'Link expired or already used — request a new one' : `Failed (${res.status})`)
      setDone(true)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Reset failed')
    } finally { setBusy(false) }
  }

  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-5 bg-[var(--bg)] p-6">
      <div className="text-center">
        <span className="text-3xl">◉</span>
        <h1 className="mt-1 text-xl font-bold tracking-tight">Choose a new password</h1>
      </div>

      {done ? (
        <div className="glass-panel w-full max-w-xs space-y-2 rounded-[var(--r-sheet)] p-4 text-center">
          <p className="text-[13px] font-medium text-[var(--success)]">Password updated</p>
          <p className="ink-faint text-[12px]">Sign in with your new password.</p>
          <button onClick={onDone} className="glass-btn w-full py-1.5 text-[12px] font-medium">
            Go to sign in
          </button>
        </div>
      ) : !token ? (
        <div className="glass-panel w-full max-w-xs space-y-3 rounded-[var(--r-sheet)] p-4 text-center">
          <p className="text-[13px]">Missing reset token.</p>
          <p className="ink-faint text-[12px]">Open the link from your email, or request a new one.</p>
          <button onClick={onDone} className="glass-btn-secondary w-full py-1.5 text-[12px]">Back</button>
        </div>
      ) : (
        <form onSubmit={submit} className="glass-panel w-full max-w-xs space-y-3 rounded-[var(--r-sheet)] p-4">
          <div className="relative">
            <Field type={show ? 'text' : 'password'} placeholder="new password" value={pw}
              onChange={(e) => setPw(e.target.value)} autoComplete="new-password" minLength={12} required />
            <button type="button" onClick={() => setShow(!show)}
              className="ink-faint absolute right-2 top-1/2 -translate-y-1/2 text-[10px] uppercase">
              {show ? 'hide' : 'show'}
            </button>
          </div>
          {/* strength meter */}
          <div className="flex gap-1" aria-hidden>
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className={`h-1 flex-1 rounded-full transition-colors ${
                i < strength ? ['bg-red-400', 'bg-orange-400', 'bg-yellow-400', 'bg-emerald-500'][strength - 1] : 'bg-black/10 dark:bg-white/15'
              }`} />
            ))}
          </div>
          <Field type={show ? 'text' : 'password'} placeholder="confirm new password" value={confirm}
            onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" required />
          {error && <p className="text-center text-[12px] text-[var(--danger)]">{error}</p>}
          <button type="submit" disabled={busy || !pw}
            className="glass-btn w-full py-1.5 text-[12px] font-medium disabled:opacity-40">
            {busy ? '…' : 'Set new password'}
          </button>
        </form>
      )}
      <p className="ink-faint text-[11px]">E2E-ready NVR · runs entirely on your hardware</p>
    </div>
  )
}
