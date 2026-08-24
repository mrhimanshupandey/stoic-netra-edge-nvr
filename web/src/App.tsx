/** App entry: auth gate, hash-based tab routing, screen placeholders (Phase 2). */
import { useEffect, useState } from 'react'
import { AuthProvider, useFrigateAuth } from './lib/auth'
import { AppShell, type Tab } from './components/shell/AppShell'
import { Spinner, EmptyState, Field, Button } from './components/Glass'

const TABS: Tab[] = ['live', 'review', 'events', 'record', 'archive', 'settings', 'access']

function tabFromHash(): Tab {
  const h = window.location.hash.replace('#', '') as Tab
  return TABS.includes(h) ? h : 'live'
}

function Login({ firstTime }: { firstTime: boolean }) {
  const { login } = useFrigateAuth()
  const [user, setUser] = useState(firstTime ? 'admin' : '')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    if (firstTime && password !== confirm) { setError('Passwords do not match'); return }
    setBusy(true)
    try {
      if (firstTime) {
        // bootstrap admin via /api/users (no auth required on first run)
        const res = await fetch('/api/users', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-CSRF-TOKEN': '1' },
          body: JSON.stringify({ user_name: user, password, role: 'admin' }),
        })
        if (!res.ok && res.status !== 409) throw new Error(`setup failed (${res.status})`)
      }
      await login(user, password)
      window.location.hash = '#live'
    } catch (err) {
      setError(err instanceof Error ? err.message : 'login failed')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-5 bg-[var(--bg)] p-6">
      <div className="text-center">
        <span className="text-3xl">◉</span>
        <h1 className="mt-1 text-xl font-bold tracking-tight">Stoic Netra</h1>
        <p className="ink-faint text-[12px]">{firstTime ? 'Create the admin account to begin' : 'Private camera access'}</p>
      </div>
      <form onSubmit={submit} className="glass-panel w-full max-w-xs space-y-3 rounded-[var(--r-sheet)] p-4">
        <Field type="text" placeholder="username" value={user} onChange={(e) => setUser(e.target.value)}
          disabled={firstTime} autoComplete="username" required />
        <Field type="password" placeholder="password" value={password} onChange={(e) => setPassword(e.target.value)}
          autoComplete={firstTime ? 'new-password' : 'current-password'} required />
        {firstTime && (
          <Field type="password" placeholder="confirm password" value={confirm}
            onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" required />
        )}
        {error && <p className="text-center text-[12px] text-[var(--danger)]">{error}</p>}
        <Button type="submit" disabled={busy} className="w-full">
          {busy ? '…' : firstTime ? 'Create account & sign in' : 'Sign in'}
        </Button>
      </form>
      <p className="ink-faint text-[11px]">E2E-ready NVR · runs entirely on your hardware</p>
    </div>
  )
}

function Shell() {
  const [tab, setTab] = useState<Tab>(tabFromHash)
  useEffect(() => {
    const h = () => setTab(tabFromHash())
    window.addEventListener('hashchange', h)
    return () => window.removeEventListener('hashchange', h)
  }, [])
  function go(t: Tab) { window.location.hash = `#${t}`; setTab(t) }

  return (
    <AppShell tab={tab} setTab={go}>
      {tab === 'live' ? (
        <Phase2Placeholder />
      ) : (
        <EmptyState title={`${tab[0].toUpperCase()}${tab.slice(1)} screen`} hint="Coming in Phase 3 — scaffold only." />
      )}
    </AppShell>
  )
}

/** Minimal live grid so Phase 2 proves players + config + WS end-to-end. */
function Phase2Placeholder() {
  return (
    <div className="grid h-full place-items-center">
      <EmptyState title="Live grid arrives in Phase 3" hint="Auth, WS and player plumbing verified in this phase." />
    </div>
  )
}

function Gate() {
  const { authed, loading, firstTimeSetup } = useFrigateAuth()
  if (loading) return <div className="grid min-h-dvh place-items-center bg-[var(--bg)]"><Spinner /></div>
  if (!authed) return <Login firstTime={firstTimeSetup} />
  return <Shell />
}

export default function App() {
  return (
    <AuthProvider>
      <Gate />
    </AuthProvider>
  )
}
