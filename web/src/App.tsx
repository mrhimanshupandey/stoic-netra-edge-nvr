/** App entry: auth gate, hash-based tab routing, Phase 3 screens. */
import { lazy, useEffect, useMemo, useState } from 'react'
import { AuthProvider, useFrigateAuth } from './lib/auth'
import { wsStore } from './lib/ws'
import { AppShell, type Tab } from './components/shell/AppShell'
import { CommandPalette, usePaletteShortcut, type Command } from './components/CommandPalette'
import { useConfig } from './hooks/useConfig'
import { Spinner } from './components/Glass'
import LiveGrid from './screens/LiveGrid'
import CameraDetail from './screens/CameraDetail'
import Review from './screens/Review'
import EventsFeed from './screens/EventsFeed'
import EventDetail from './screens/EventDetail'
import Recordings from './screens/Recordings'
import Archive from './screens/Archive'
import Access from './screens/Access'
import Settings from './screens/Settings'

const TABS: Tab[] = ['live', 'review', 'events', 'record', 'archive', 'settings', 'access']

function tabFromHash(): Tab {
  const h = window.location.hash.replace('#', '') as Tab
  return TABS.includes(h) ? h : 'live'
}

const ForgotPassword = lazy(() => import('./screens/PasswordReset').then(m => ({ default: m.ForgotPassword })))
const ResetPassword = lazy(() => import('./screens/PasswordReset').then(m => ({ default: m.ResetPassword })))

function Login({ firstTime, onForgot }: { firstTime: boolean; onForgot?: () => void }) {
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
        const res = await fetch('/api/users', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-CSRF-TOKEN': '1' },
          body: JSON.stringify({ username: user, password, role: 'admin' }),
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
        <Field2 type="text" placeholder="username" value={user} onChange={(e) => setUser(e.target.value)}
          disabled={firstTime} autoComplete="username" required />
        <Field2 type="password" placeholder="password" value={password} onChange={(e) => setPassword(e.target.value)}
          autoComplete={firstTime ? 'new-password' : 'current-password'} required />
        {firstTime && (
          <Field2 type="password" placeholder="confirm password" value={confirm}
            onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" required />
        )}
        {error && <p className="text-center text-[12px] text-[var(--danger)]">{error}</p>}
        <button type="submit" disabled={busy}
          className="glass-btn w-full py-1.5 text-[12px] font-medium">
          {busy ? '…' : firstTime ? 'Create account & sign in' : 'Sign in'}
        </button>
      </form>
      {!firstTime && onForgot && (
        <button onClick={onForgot} className="ink-faint text-[11px] hover:underline">
          Forgot password?
        </button>
      )}
      <p className="ink-faint text-[11px]">E2E-ready NVR · runs entirely on your hardware</p>
    </div>
  )
}

function Field2(props: React.InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={`glass-field px-2.5 py-1.5 text-[13px] ${props.className ?? ''}`} />
}

function Shell() {
  const [tab, setTab] = useState<Tab>(tabFromHash)
  const [openCam, setOpenCam] = useState<string | null>(null)
  const [openEvent, setOpenEvent] = useState<string | null>(null)
  const [paletteOpen, setPaletteOpen] = useState(false)
  const { config } = useConfig()

  useEffect(() => {
    const h = () => setTab(tabFromHash())
    window.addEventListener('hashchange', h)
    return () => window.removeEventListener('hashchange', h)
  }, [])

  // lazy-connect WS once authed
  useEffect(() => { wsStore.connect() }, [])

  function go(t: Tab) { window.location.hash = `#${t}`; setTab(t) }

  // Awesome-bar commands: screens, cameras, actions
  const commands: Command[] = useMemo(() => {
    const cmds: Command[] = [
      ...TABS.map((t) => ({
        id: `tab:${t}`,
        label: t.charAt(0).toUpperCase() + t.slice(1),
        hint: 'screen',
        group: 'Screens',
        keywords: `${t} page view go to`,
        run: () => go(t),
      })),
      ...Object.keys(config?.cameras ?? {}).map((cam) => ({
        id: `cam:${cam}`,
        label: cam.replace(/_/g, ' '),
        hint: 'camera',
        group: 'Live cameras',
        keywords: `${cam} camera live view watch feed`,
        run: () => { go('live'); setOpenCam(cam) },
      })),
      {
        id: 'action:theme',
        label: 'Toggle dark / light theme',
        group: 'Actions',
        keywords: 'theme dark light mode appearance',
        run: () => document.documentElement.toggleAttribute('data-theme'),
      },
      {
        id: 'action:restart',
        label: 'Restart Frigate service',
        group: 'Actions',
        keywords: 'restart reboot service frigate system',
        run: () => { go('settings'); /* Settings screen owns the confirm modal */ },
      },
    ]
    return cmds
  }, [config])

  usePaletteShortcut(setPaletteOpen)

  return (
    <>
      <AppShell tab={tab} setTab={go} onSearch={() => setPaletteOpen(true)}>
        {tab === 'live' && (
          <>
            <LiveGrid onOpen={setOpenCam} />
            {openCam && <CameraDetail cam={openCam} onClose={() => setOpenCam(null)} />}
          </>
        )}
        {tab === 'review' && <Review />}
        {tab === 'events' && (
          <>
            <EventsFeed onOpen={setOpenEvent} />
            {openEvent && <EventDetail id={openEvent} onClose={() => setOpenEvent(null)} />}
          </>
        )}
        {tab === 'record' && <Recordings />}
        {tab === 'archive' && <Archive />}
        {tab === 'settings' && <Settings />}
        {tab === 'access' && <Access />}
      </AppShell>
      <CommandPalette commands={commands} open={paletteOpen} onOpenChange={setPaletteOpen} />
    </>
  )
}

function Gate() {
  const { authed, loading, firstTimeSetup } = useFrigateAuth()
  if (loading) return <div className="grid min-h-dvh place-items-center bg-[var(--bg)]"><Spinner /></div>
  const [authScreen, setAuthScreen] = useState<'login' | 'forgot' | 'reset'>(() =>
    window.location.hash.startsWith('#reset') ? 'reset' : window.location.hash === '#forgot' ? 'forgot' : 'login')
  if (!authed && authScreen === 'forgot') return <ForgotPassword onBack={() => { setAuthScreen('login'); window.location.hash = '#login' }} />
  if (!authed && authScreen === 'reset') {
    const tok = new URLSearchParams(window.location.hash.split('?')[1] ?? '').get('token') ?? ''
    return <ResetPassword token={tok} onDone={() => { setAuthScreen('login'); window.location.hash = '#login' }} />
  }
  if (!authed) return <Login firstTime={firstTimeSetup} onForgot={() => { setAuthScreen('forgot'); window.location.hash = '#forgot' }} />
  return <Shell />
}

export default function App() {
  return (
    <AuthProvider>
      <Gate />
    </AuthProvider>
  )
}
