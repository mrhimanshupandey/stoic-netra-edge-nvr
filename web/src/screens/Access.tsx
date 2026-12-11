/** Access — user management (admin) + push notification status. */
import { Suspense, lazy, useEffect, useState } from 'react'
import { frigate } from '../lib/frigate'
import { TfaError, useFrigateAuth, useSession } from '../lib/session'
import { Spinner, EmptyState, Field, Button, SecondaryButton } from '../components/Glass'

// Lazy: react-qr-code (~40K package) code-splits into its own chunk and
// never touches the main bundle unless setup is actually started.
const QrCode = lazy(() => import('react-qr-code').then((m) => ({ default: m.default })))

function errText(e: unknown, fallback: string): string {
  if (e instanceof TfaError) {
    return e.attemptsLeft !== undefined ? `${e.message} — ${e.attemptsLeft} attempt${e.attemptsLeft === 1 ? '' : 's'} left` : e.message
  }
  return e instanceof Error ? e.message : fallback
}

/** S4: cloud-account TOTP management. Remote mode only; local mode shows a
 *  note. No status endpoint exists, so enrollment is last-known from the
 *  session (login/setup/enable/disable update it) — Setup doubles as the
 *  check (409 already_enabled => on). */
function TwoFactorCard() {
  const { mode, tfaEnabled, setupTfa, enableTfa, disableTfa } = useSession()
  const [setup, setSetup] = useState<{ secret: string; otpauth_url: string } | null>(null)
  const [confirmCode, setConfirmCode] = useState('')
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null)
  const [warning, setWarning] = useState('')
  const [disableCode, setDisableCode] = useState('')
  const [disableArmed, setDisableArmed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [copied, setCopied] = useState(false)

  if (mode !== 'remote') {
    return (
      <section className="glass-panel rounded-[var(--r-sheet)] p-3.5">
        <p className="mb-1 text-[13px] font-semibold">Two-factor authentication</p>
        <p className="ink-faint text-[11px]">Cloud accounts only — sign in to Stoic cloud to manage two-factor authentication.</p>
      </section>
    )
  }

  const status = tfaEnabled === true ? 'On' : tfaEnabled === false ? 'Off' : 'Unknown (start Setup to check)'

  async function startSetup() {
    setMsg(null); setBusy(true)
    try {
      const r = await setupTfa()
      setSetup(r); setConfirmCode('')
    } catch (e) {
      setMsg({ ok: false, text: errText(e, 'Setup failed') })
    } finally { setBusy(false) }
  }

  async function doEnable() {
    setMsg(null); setBusy(true)
    try {
      const r = await enableTfa(confirmCode)
      setRecoveryCodes(r.recovery_codes)
      setWarning(r.warning || 'Save these now — shown once')
      setSetup(null); setConfirmCode(''); setCopied(false)
    } catch (e) {
      setMsg({ ok: false, text: errText(e, 'Enable failed') })
    } finally { setBusy(false) }
  }

  async function doDisable() {
    setMsg(null); setBusy(true)
    try {
      await disableTfa(disableCode)
      setDisableCode(''); setDisableArmed(false)
      setMsg({ ok: true, text: 'Two-factor authentication turned off.' })
    } catch (e) {
      setMsg({ ok: false, text: errText(e, 'Disable failed') })
    } finally { setBusy(false) }
  }

  function downloadCodes() {
    if (!recoveryCodes) return
    const text = `Stoic Netra recovery codes\n${warning}\n\n${recoveryCodes.join('\n')}\n`
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain' }))
    const a = document.createElement('a')
    a.href = url; a.download = 'stoic-netra-recovery-codes.txt'; a.click()
    URL.revokeObjectURL(url)
  }

  async function copyCodes() {
    if (!recoveryCodes) return
    try {
      await navigator.clipboard.writeText(recoveryCodes.join('\n'))
      setCopied(true)
    } catch { setCopied(false) }
  }

  return (
    <section className="glass-panel rounded-[var(--r-sheet)] p-3.5">
      <p className="mb-1 text-[13px] font-semibold">Two-factor authentication</p>
      <p className="ink-faint mb-2 text-[11px]">
        Status: <b>{status}</b>. Once on, cloud sign-in asks for an authenticator-app code after your password.
      </p>
      {msg && <p className={`mb-2 text-[12px] ${msg.ok ? 'text-[var(--success)]' : 'text-[var(--danger)]'}`}>{msg.text}</p>}

      {recoveryCodes ? (
        <div className="space-y-2">
          <p className="rounded-[var(--r-sheet)] bg-[var(--danger)]/10 p-2 text-[12px] font-semibold text-[var(--danger)]">
            ⚠ {warning} — save these recovery codes somewhere safe. Each works once, and they will not be shown again.
          </p>
          <ul className="grid grid-cols-2 gap-1 font-mono text-[13px]">
            {recoveryCodes.map((c) => <li key={c} className="glass-chip px-2 py-1 text-center">{c}</li>)}
          </ul>
          <div className="flex flex-wrap gap-2">
            <Button onClick={downloadCodes}>Download .txt</Button>
            <SecondaryButton onClick={() => void copyCodes()}>{copied ? 'Copied ✓' : 'Copy'}</SecondaryButton>
            <SecondaryButton onClick={() => { setRecoveryCodes(null); setWarning('') }}>I saved these</SecondaryButton>
          </div>
        </div>
      ) : setup ? (
        <div className="space-y-2">
          <p className="ink-faint text-[11px]">Scan with your authenticator app, or enter this secret manually:</p>
          <div className="inline-block rounded bg-white p-2">
            <Suspense fallback={<p className="text-[11px] text-black">Loading QR…</p>}>
              <QrCode value={setup.otpauth_url} size={160} />
            </Suspense>
          </div>
          <p className="font-mono text-[12px] break-all">{setup.secret}</p>
          <div className="flex flex-wrap gap-2">
            <Field placeholder="6-digit code" value={confirmCode} inputMode="numeric" autoComplete="one-time-code"
              onChange={(e) => setConfirmCode(e.target.value.replace(/\D/g, '').slice(0, 6))} />
            <Button onClick={() => void doEnable()} disabled={busy || confirmCode.length !== 6}>Enable two-factor</Button>
            <SecondaryButton onClick={() => { setSetup(null); setConfirmCode('') }}>Cancel</SecondaryButton>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => void startSetup()} disabled={busy || tfaEnabled === true}>Set up</Button>
          </div>
          <div>
            <p className="mb-1 text-[12px] font-medium">Turn off two-factor</p>
            <div className="flex flex-wrap gap-2">
              <Field placeholder="current code or recovery code" value={disableCode}
                onChange={(e) => { setDisableCode(e.target.value); setDisableArmed(false) }} />
              {disableArmed ? (
                <Button onClick={() => void doDisable()} disabled={busy || !disableCode.trim()}
                  className="bg-[var(--danger)] text-white">Confirm turn off</Button>
              ) : (
                <SecondaryButton onClick={() => setDisableArmed(true)} disabled={!disableCode.trim()}>Disable…</SecondaryButton>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  )
}

export default function Access() {
  const { role, user: me, mode, modePreference, setModePreference } = useFrigateAuth()
  const [users, setUsers] = useState<{ username: string; role: string }[]>([])
  const [loading, setLoading] = useState(true)
  const [newUser, setNewUser] = useState('')
  const [newPass, setNewPass] = useState('')
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)

  const isAdmin = role === 'admin'

  async function reload() {
    setLoading(true)
    setUsers(await frigate.users())
    setLoading(false)
  }
  useEffect(() => { reload() }, [])

  async function addUser() {
    setMsg(null)
    try {
      await frigate.createUser(newUser, newPass, 'viewer')
      setMsg({ ok: true, text: `Created ${newUser}` })
      setNewUser(''); setNewPass('')
      reload()
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error && e.message.includes('401') ? 'Admin role required' : 'Create failed' })
    }
  }

  async function remove(username: string) {
    if (username === me) return
    try { await frigate.deleteUser(username); reload() } catch { /* surfaced by list refresh */ }
  }

  return (
    <div className="flex h-full min-h-0 flex-col gap-2.5 overflow-y-auto pr-0.5">
      <section className="glass-panel rounded-[var(--r-sheet)] p-3.5">
        <p className="mb-2 text-[13px] font-semibold">Users</p>
        {loading ? <Spinner /> : (
          <ul className="divide-y divide-black/5">
            {users.map((u) => (
              <li key={u.username} className="flex items-center gap-3 py-2">
                <span className="text-[13px]">{u.username}{u.username === me ? ' (you)' : ''}</span>
                <span className="glass-chip px-1.5 py-0.5 text-[10px]">{u.role}</span>
                <div className="flex-1" />
                {isAdmin && u.username !== me && u.username !== 'admin' && (
                  <SecondaryButton onClick={() => remove(u.username)}>Remove</SecondaryButton>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      {isAdmin && (
        <section className="glass-panel rounded-[var(--r-sheet)] p-3.5">
          <p className="mb-2 text-[13px] font-semibold">Add viewer</p>
          <div className="flex flex-wrap gap-2">
            <Field placeholder="username" value={newUser} onChange={(e) => setNewUser(e.target.value)} />
            <Field type="password" placeholder="password (min 12 chars)" value={newPass} onChange={(e) => setNewPass(e.target.value)} />
            <Button onClick={addUser} disabled={!newUser || !newPass}>Create</Button>
          </div>
          {msg && <p className={`mt-2 text-[12px] ${msg.ok ? 'text-[var(--success)]' : 'text-[var(--danger)]'}`}>{msg.text}</p>}
        </section>
      )}


      <section className="glass-panel rounded-[var(--r-sheet)] p-3.5">
        <p className="mb-1 text-[13px] font-semibold">Connection</p>
        <p className="ink-faint mb-2 text-[11px]">
          Currently: <b>{mode === 'remote' ? 'Stoic cloud' : 'This box'}</b>.
          Preference applies at sign-in — sign out to switch.
        </p>
        <div className="flex gap-2">
          {(['remote', 'local'] as const).map((m) => (
            <button key={m} onClick={() => setModePreference(m)}
              aria-pressed={modePreference === m}
              className={`rounded-[var(--r-pill)] px-3 py-1 text-[11px] font-medium ${modePreference === m ? 'bg-[var(--active)] text-[var(--accent-ink)]' : 'ink-muted hover:bg-[var(--hover)]'}`}>
              {m === 'remote' ? '☁ Sign in to Stoic cloud' : '◉ This box'}
            </button>
          ))}
        </div>
      </section>

      <TwoFactorCard />

      {!isAdmin && <EmptyState title="Viewer account" hint="Only admins can manage users." />}
    </div>
  )
}
