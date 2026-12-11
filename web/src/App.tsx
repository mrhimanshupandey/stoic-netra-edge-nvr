/** App entry: auth gate, hash-based tab routing, Phase 3 screens. */
import { lazy, useEffect, useMemo, useRef, useState } from 'react'
import { SessionProvider, TfaError, useSession } from './lib/session'
import { boxUrl } from './lib/transport'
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
  const { loginLocal, loginRemote, modePreference, expiredMsg, tfaRequired, tfaAttemptsLeft, verifyTfa, recoverWithCode, cancelTfa } = useSession()
  const [tab, setTab] = useState<'remote' | 'local'>(() =>
    firstTime ? 'local' : modePreference ?? (expiredMsg || window.location.hostname === 'app.stoicdnc.in' ? 'remote' : 'local'))
  const [user, setUser] = useState(firstTime ? 'admin' : '')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  // S4 step 2 (remote TFA): 6-digit TOTP (auto-submit at 6) or a recovery code.
  const [tfaCode, setTfaCode] = useState('')
  const [useRecovery, setUseRecovery] = useState(false)
  const [recoveryCode, setRecoveryCode] = useState('')
  const [tfaError, setTfaError] = useState('')
  const submittingRef = useRef(false)

  const step2 = tfaRequired && tab === 'remote' && !firstTime

  async function submitTfa(e?: React.FormEvent, codeOverride?: string) {
    e?.preventDefault()
    if (submittingRef.current) return
    const code = codeOverride !== undefined ? codeOverride : useRecovery ? recoveryCode.trim() : tfaCode.trim()
    if (!code) return
    submittingRef.current = true
    setTfaError('')
    setBusy(true)
    try {
      if (useRecovery) await recoverWithCode(email, code)
      else await verifyTfa(code)
      window.location.hash = '#live'
    } catch (err) {
      if (err instanceof TfaError && err.detail === 'invalid_code') {
        // Stay on step 2; session keeps the temp token for another try.
        setTfaError(err.attemptsLeft !== undefined ? `${err.message} — ${err.attemptsLeft} attempt${err.attemptsLeft === 1 ? '' : 's'} left` : err.message)
        if (!useRecovery) setTfaCode('')
      } else {
        // Expired/burned temp (session already cleared it + set expiredMsg):
        // step 2 unmounts and step 1 shows the Session-expired message.
        setTfaError('')
        setTfaCode(''); setRecoveryCode(''); setUseRecovery(false)
      }
    } finally {
      submittingRef.current = false
      setBusy(false)
    }
  }

  function onTfaCodeChange(v: string) {
    if (useRecovery) { setRecoveryCode(v); return }
    const digits = v.replace(/\D/g, '').slice(0, 6)
    setTfaCode(digits)
    if (digits.length === 6) void submitTfa(undefined, digits)
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    if (tab === 'local' && firstTime && password !== confirm) { setError('Passwords do not match'); return }
    setBusy(true)
    try {
      if (tab === 'remote') {
        const r = await loginRemote(email, password)
        setPassword('')
        if (r.tfaRequired) return // step-2 screen (session.tfaRequired) takes over
      } else {
        if (firstTime) {
          const res = await fetch(boxUrl('api/users'), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-CSRF-TOKEN': '1' },
            body: JSON.stringify({ username: user, password, role: 'admin' }),
          })
          if (!res.ok && res.status !== 409) throw new Error(`setup failed (${res.status})`)
        }
        await loginLocal(user, password)
      }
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
      {!firstTime && !step2 && (
        <div className="flex rounded-full bg-black/5 dark:bg-white/10 p-1" role="tablist" aria-label="Sign-in mode">
          {(['remote', 'local'] as const).map((m) => (
            <button key={m} type="button" role="tab" aria-selected={tab === m}
              onClick={() => { setTab(m); setError('') }}
              className={`rounded-full px-3 py-1 text-[11px] font-medium transition-colors ${tab === m ? 'bg-white dark:bg-white/20 shadow-sm' : 'ink-muted'}`}>
              {m === 'remote' ? 'Stoic cloud' : 'This box'}
            </button>
          ))}
        </div>
      )}
      {step2 ? (
        <form onSubmit={submitTfa} className="glass-panel w-full max-w-xs space-y-3 rounded-[var(--r-sheet)] p-4">
          <p className="text-center text-[13px] font-semibold">Two-factor check</p>
          <p className="ink-faint text-center text-[12px]">
            Enter the 6-digit code from your authenticator app for {email}.
            It expires in 5 minutes.
          </p>
          {useRecovery ? (
            <Field2 type="text" placeholder="recovery code" value={recoveryCode}
              onChange={(e) => setRecoveryCode(e.target.value)} autoComplete="off"
              autoFocus aria-label="Recovery code" required />
          ) : (
            <Field2 type="text" placeholder="123456" value={tfaCode}
              onChange={(e) => onTfaCodeChange(e.target.value)} autoComplete="one-time-code"
              inputMode="numeric" maxLength={6} autoFocus aria-label="6-digit code"
              className="text-center tracking-[0.3em]" required />
          )}
          {(tfaError || (tfaAttemptsLeft !== undefined && !tfaError)) && (
            <p className="text-center text-[12px] text-[var(--danger)]">
              {tfaError || `${tfaAttemptsLeft} attempt${tfaAttemptsLeft === 1 ? '' : 's'} left`}
            </p>
          )}
          <button type="submit" disabled={busy || (!useRecovery && tfaCode.length !== 6) || (useRecovery && !recoveryCode.trim())}
            className="glass-btn w-full py-1.5 text-[12px] font-medium">
            {busy ? '…' : 'Verify'}
          </button>
          <button type="button" className="ink-faint w-full text-center text-[11px] hover:underline"
            onClick={() => { setUseRecovery((v) => !v); setTfaError(''); setTfaCode('') }}>
            {useRecovery ? 'Use an authenticator code instead' : 'Use a recovery code instead'}
          </button>
          <button type="button" className="ink-faint w-full text-center text-[11px] hover:underline"
            onClick={() => { cancelTfa(); setTfaCode(''); setRecoveryCode(''); setTfaError('') }}>
            ← Back to sign-in
          </button>
        </form>
      ) : (
        <form onSubmit={submit} className="glass-panel w-full max-w-xs space-y-3 rounded-[var(--r-sheet)] p-4">
          {tab === 'local' ? (
            <Field2 type="text" placeholder="username" value={user} onChange={(e) => setUser(e.target.value)}
              disabled={firstTime} autoComplete="username" required />
          ) : (
            <Field2 type="email" placeholder="email" value={email} onChange={(e) => setEmail(e.target.value)}
              autoComplete="email" required />
          )}
          <Field2 type="password" placeholder="password" value={password} onChange={(e) => setPassword(e.target.value)}
            autoComplete={firstTime ? 'new-password' : 'current-password'} required />
          {firstTime && tab === 'local' && (
            <Field2 type="password" placeholder="confirm password" value={confirm}
              onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" required />
          )}
          {(error || expiredMsg) && <p className="text-center text-[12px] text-[var(--danger)]">{error || expiredMsg}</p>}
          <button type="submit" disabled={busy}
            className="glass-btn w-full py-1.5 text-[12px] font-medium">
            {busy ? '…' : firstTime ? 'Create account & sign in' : tab === 'remote' ? 'Sign in to Stoic cloud' : 'Sign in'}
          </button>
        </form>
      )}
      {!firstTime && !step2 && onForgot && (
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
  const { siteEpoch } = useSession()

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
        <div key={siteEpoch} className="h-full min-h-0">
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
        </div>
      </AppShell>
      <CommandPalette commands={commands} open={paletteOpen} onOpenChange={setPaletteOpen} />
    </>
  )
}

function Gate() {
  const { authed, loading, firstTimeSetup, mode, sites, logout, refreshSites } = useSession()
  if (loading) return <div className="grid min-h-dvh place-items-center bg-[var(--bg)]"><Spinner /></div>
  const [authScreen, setAuthScreen] = useState<'login' | 'forgot' | 'reset'>(() =>
    window.location.hash.startsWith('#reset') ? 'reset' : window.location.hash === '#forgot' ? 'forgot' : 'login')
  if (!authed && authScreen === 'forgot') return <ForgotPassword onBack={() => { setAuthScreen('login'); window.location.hash = '#login' }} />
  if (!authed && authScreen === 'reset') {
    const tok = new URLSearchParams(window.location.hash.split('?')[1] ?? '').get('token') ?? ''
    return <ResetPassword token={tok} onDone={() => { setAuthScreen('login'); window.location.hash = '#login' }} />
  }
  if (!authed) return <Login firstTime={firstTimeSetup} onForgot={() => { setAuthScreen('forgot'); window.location.hash = '#forgot' }} />
  if (mode === 'remote' && sites.length === 0) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-[var(--bg)] p-6 text-center">
        <p className="text-lg font-semibold">No sites for this account</p>
        <p className="ink-faint max-w-xs text-[12px]">Your account has no camera sites (or access was revoked). Ask the site owner to invite you, then refresh.</p>
        <div className="flex gap-2">
          <button onClick={() => void refreshSites()} className="glass-btn px-3.5 py-1.5 text-[12px] font-medium">Refresh</button>
          <button onClick={() => void logout()} className="glass-btn-secondary px-3.5 py-1.5 text-[12px]">Sign out</button>
        </div>
      </div>
    )
  }
  return <Shell />
}

export default function App() {
  return (
    <SessionProvider>
      <Gate />
    </SessionProvider>
  )
}
