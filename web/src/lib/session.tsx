/**
 * Session provider (S3) — replaces auth.tsx's role, wrapping both modes:
 *  - local:  Frigate cookie session (existing behavior, untouched).
 *  - remote: VPS index JWT. Password is NEVER stored — only
 *            {token,email,indexBase,sites,siteId} in localStorage
 *            `netra.session.v1`, plus the netra_token cookie for header-less
 *            traffic (img/WS). A 401 expires the session to the login screen;
 *            there is deliberately no silent re-login (no password kept).
 * Exposes the legacy useFrigateAuth() shape ({authed,loading,user,role,
 * firstTimeSetup,login,logout}) so existing screens keep compiling.
 * S4 (TFA): a password-correct login for a TOTP-enrolled cloud account
 * returns {tfaRequired:true} and holds the 5-min temp_token ONLY in a ref
 * (never localStorage/cookie); verifyTfa/recoverWithCode exchange it (or a
 * recovery code) for the full token. setup/enable/disable manage enrollment
 * while authed (full token required — a temp token is never used there).
 */
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { frigate } from './frigate'
import { setUnauthorizedHandler } from './api'
import { wsStore } from './ws'
import { invalidateConfig } from '../hooks/useConfig'
import { resetCamHealth } from '../hooks/useCamHealth'
import {
  clearPersistedSession, clearTokenCookie, defaultIndexBase, getModePreference,
  loadPersistedSession, persistSession, setMode, setModePreference, setTokenCookie,
  type ModePreference, type PersistedSession,
} from './transport'

export interface Site { site_id: string; name: string; role: string }

/** Structured TFA failure: machine `detail` from the index plus the
 *  server-reported attempts left (invalid_code path). */
export class TfaError extends Error {
  status: number
  detail: string
  attemptsLeft?: number
  constructor(status: number, detail: string, message: string, attemptsLeft?: number) {
    super(message)
    this.name = 'TfaError'
    this.status = status
    this.detail = detail
    this.attemptsLeft = attemptsLeft
  }
}

export interface LoginResult { tfaRequired: boolean }
export interface TfaSetupResult { secret: string; otpauth_url: string }
export interface TfaEnableResult { ok: boolean; recovery_codes: string[]; warning?: string }

interface SessionCtx {
  // legacy shape (auth.tsx)
  authed: boolean
  loading: boolean
  user?: string
  role?: string
  firstTimeSetup: boolean
  login: (user: string, password: string) => Promise<void>
  logout: () => Promise<void>
  // S3 additions
  mode: 'local' | 'remote'
  modePreference: ModePreference
  setModePreference: (p: ModePreference) => void
  loginLocal: (user: string, password: string) => Promise<void>
  loginRemote: (email: string, password: string, indexBase?: string) => Promise<LoginResult>
  /** S4: step-2 state. tfaRequired=true after a password-correct login for a
   *  TOTP-enrolled account; the temp token lives only in a ref (see below). */
  tfaRequired: boolean
  tfaAttemptsLeft?: number
  /** Last-known enrollment (undefined = unknown, e.g. pre-S4 persisted session). */
  tfaEnabled?: boolean
  verifyTfa: (code: string) => Promise<void>
  recoverWithCode: (email: string, code: string) => Promise<void>
  cancelTfa: () => void
  setupTfa: () => Promise<TfaSetupResult>
  enableTfa: (code: string) => Promise<TfaEnableResult>
  disableTfa: (code: string) => Promise<void>
  expiredMsg: string
  sites: Site[]
  siteId: string
  siteEpoch: number
  setSite: (id: string) => void
  refreshSites: () => Promise<void>
  canWrite: boolean
  currentSite?: Site
}

const Ctx = createContext<SessionCtx>({
  authed: false, loading: true, firstTimeSetup: false,
  login: async () => {}, logout: async () => {},
  mode: 'local', modePreference: null, setModePreference: () => {},
  loginLocal: async () => {}, loginRemote: async () => ({ tfaRequired: false }),
  tfaRequired: false, tfaAttemptsLeft: undefined, tfaEnabled: undefined,
  verifyTfa: async () => {}, recoverWithCode: async () => {}, cancelTfa: () => {},
  setupTfa: async () => ({ secret: '', otpauth_url: '' }),
  enableTfa: async () => ({ ok: true, recovery_codes: [] }), disableTfa: async () => {}, expiredMsg: '',
  sites: [], siteId: '', siteEpoch: 0, setSite: () => {}, refreshSites: async () => {},
  canWrite: true,
})

function normalizeSites(raw: unknown): Site[] {
  if (!Array.isArray(raw)) return []
  return raw
    .filter((s): s is Site => !!s && typeof (s as Site).site_id === 'string')
    .map((s) => ({ site_id: s.site_id, name: s.name || s.site_id, role: s.role || 'viewer' }))
}

interface FullLoginBody { token: string; email?: string; site?: string; sites?: unknown }

export function SessionProvider({ children }: { children: ReactNode }) {
  const [mode, setModeState] = useState<'local' | 'remote'>('local')
  const [authed, setAuthed] = useState(false)
  const [loading, setLoading] = useState(true)
  const [user, setUser] = useState<string | undefined>()
  const [role, setRole] = useState<string | undefined>()
  const [firstTimeSetup, setFirstTimeSetup] = useState(false)
  const [expiredMsg, setExpiredMsg] = useState('')
  const [sites, setSites] = useState<Site[]>([])
  const [siteId, setSiteId] = useState('')
  const [siteEpoch, setSiteEpoch] = useState(0)
  const [preference, setPreference] = useState<ModePreference>(() => getModePreference())
  const [tfaRequired, setTfaRequired] = useState(false)
  const [tfaAttemptsLeft, setTfaAttemptsLeft] = useState<number | undefined>(undefined)
  const [tfaEnabled, setTfaEnabled] = useState<boolean | undefined>(undefined)
  // S4: the 5-min temp token + pending-login context live ONLY in refs —
  // never localStorage, never a cookie (asserted in session.test.tsx).
  const tempTokenRef = useRef<string | null>(null)
  const pendingBaseRef = useRef('')
  const pendingEmailRef = useRef('')
  const modeRef = useRef(mode)
  modeRef.current = mode
  const bootstrapped = useRef(false)

  const applyRemote = useCallback((s: PersistedSession) => {
    setMode({ kind: 'remote', indexBase: s.indexBase, siteId: s.siteId, token: s.token })
    setModeState('remote')
    setSites(s.sites)
    setSiteId(s.siteId)
    setUser(s.email)
    setTfaEnabled(s.tfaEnabled)
    const cur = s.sites.find((x) => x.site_id === s.siteId)
    setRole(cur?.role)
    setAuthed(true)
    setExpiredMsg('')
  }, [])

  const clearPendingTfa = useCallback(() => {
    tempTokenRef.current = null
    pendingBaseRef.current = ''
    pendingEmailRef.current = ''
    setTfaRequired(false)
    setTfaAttemptsLeft(undefined)
  }, [])

  const markTfaEnabled = useCallback((enabled: boolean | undefined) => {
    setTfaEnabled(enabled)
    const stored = loadPersistedSession()
    if (!stored) return
    const next: PersistedSession = { ...stored }
    if (enabled === undefined) delete next.tfaEnabled
    else next.tfaEnabled = enabled
    persistSession(next)
  }, [])

  const expireSession = useCallback(() => {
    // No silent re-login: we never stored the password (by design).
    clearPendingTfa()
    clearPersistedSession()
    clearTokenCookie()
    wsStore.disconnect()
    setSites([]); setSiteId(''); setUser(undefined); setRole(undefined); setTfaEnabled(undefined)
    setAuthed(false)
    if (modeRef.current === 'remote') setExpiredMsg('Session expired, sign in again')
  }, [clearPendingTfa])

  const refreshSites = useCallback(async () => {
    const stored = loadPersistedSession()
    if (!stored) return
    const base = stored.indexBase.replace(/\/$/, '')
    let res: Response
    try {
      res = await fetch(`${base}/auth/verify`, { headers: { Authorization: `Bearer ${stored.token}` } })
    } catch { return } // offline: keep last-known sites
    if (res.status === 401) { expireSession(); return }
    if (!res.ok) return
    const d = (await res.json().catch(() => ({}))) as { sites?: unknown; sub?: string }
    const fresh = normalizeSites(d.sites)
    // Revoked user: verify still 200s with sites=[] → "no sites" state, not logout.
    const keep = fresh.some((s) => s.site_id === stored.siteId) ? stored.siteId : (fresh[0]?.site_id ?? '')
    const next: PersistedSession = { ...stored, sites: fresh, siteId: keep, email: d.sub || stored.email }
    persistSession(next)
    applyRemote(next)
  }, [applyRemote, expireSession])

  useEffect(() => {
    setUnauthorizedHandler(() => {
      if (modeRef.current === 'remote') expireSession()
      else setAuthed(false)
    })
    if (bootstrapped.current) return
    bootstrapped.current = true
    ;(async () => {
      const stored = loadPersistedSession()
      const pref = getModePreference()
      try {
        if (stored && pref !== 'local') {
          applyRemote(stored)
          setLoading(false)
          void refreshSites() // validate; 401 → expireSession, revoked → sites=[]
          return
        }
        // Local mode: existing Frigate probe, unchanged.
        setMode({ kind: 'local', base: (window as unknown as { baseUrl?: string }).baseUrl ?? '/' })
        setModeState('local')
        const ftl = await frigate.firstTimeLogin()
        if (ftl.admin_first_time_login) {
          setFirstTimeSetup(true)
          setLoading(false)
          return
        }
        const p = await frigate.profile()
        setUser(p.username ?? p.user)
        setRole(p.role)
        setAuthed(true)
      } catch {
        setAuthed(false)
      } finally {
        setLoading(false)
      }
    })()
  }, [applyRemote, expireSession, refreshSites])

  // Persist + apply a full-token response (login, tfa/verify, tfa/recover).
  const applyFullLogin = useCallback((d: FullLoginBody, base: string, emailFallback: string, tfa: boolean | undefined) => {
    const fresh = normalizeSites(d.sites)
    const first = d.site && fresh.some((s) => s.site_id === d.site) ? d.site : (fresh[0]?.site_id ?? d.site ?? '')
    const session: PersistedSession = {
      token: d.token,
      email: d.email || emailFallback,
      indexBase: base,
      sites: fresh,
      siteId: first,
      ...(tfa === undefined ? {} : { tfaEnabled: tfa }),
    }
    persistSession(session) // token only — NEVER the password or temp token
    setTokenCookie(d.token)
    setModePreference('remote'); setPreference('remote')
    clearPendingTfa()
    applyRemote(session)
    wsStore.reconnect()
  }, [applyRemote, clearPendingTfa])

  async function errorDetail(res: Response): Promise<{ detail: string; attemptsLeft?: number }> {
    try {
      const d = (await res.json()) as { detail?: unknown; attempts_left?: unknown }
      return {
        detail: typeof d.detail === 'string' ? d.detail : '',
        attemptsLeft: typeof d.attempts_left === 'number' ? d.attempts_left : undefined,
      }
    } catch { return { detail: '' } }
  }

  const loginRemote = useCallback(async (email: string, password: string, indexBase?: string): Promise<LoginResult> => {
    const base = (indexBase || loadPersistedSession()?.indexBase || defaultIndexBase()).replace(/\/$/, '')
    const normEmail = email.trim().toLowerCase()
    const res = await fetch(`${base}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: normEmail, password }),
    })
    if (!res.ok) throw new Error(res.status === 401 ? 'Invalid email or password' : `Sign-in failed (${res.status})`)
    const d = (await res.json()) as FullLoginBody & { tfa_required?: boolean; temp_token?: string }
    if (d.tfa_required && d.temp_token) {
      // S4 step 1 done, NOT authed: temp token in memory/ref ONLY.
      tempTokenRef.current = d.temp_token
      pendingBaseRef.current = base
      pendingEmailRef.current = normEmail
      setTfaAttemptsLeft(undefined)
      setTfaRequired(true)
      setExpiredMsg('')
      return { tfaRequired: true }
    }
    // No TFA enrolled (or disabled): known enrollment state = false.
    applyFullLogin(d, base, normEmail, false)
    return { tfaRequired: false }
  }, [applyFullLogin])

  const cancelTfa = useCallback(() => { clearPendingTfa() }, [clearPendingTfa])

  const verifyTfa = useCallback(async (code: string) => {
    const temp = tempTokenRef.current
    const base = pendingBaseRef.current
    if (!temp || !base) {
      throw new TfaError(401, 'invalid_token', 'Session expired — sign in again')
    }
    const res = await fetch(`${base}/auth/tfa/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ temp_token: temp, code: code.trim() }),
    })
    if (!res.ok) {
      const { detail, attemptsLeft } = await errorDetail(res)
      if (detail === 'invalid_token') {
        clearPendingTfa()
        setExpiredMsg('Session expired — sign in again')
        throw new TfaError(res.status, detail, 'Session expired — sign in again')
      }
      if (res.status === 429 || detail === 'too_many_attempts') {
        clearPendingTfa()
        setExpiredMsg('Too many attempts — sign in again later')
        throw new TfaError(res.status, detail || 'too_many_attempts', 'Too many attempts — sign in again later')
      }
      setTfaAttemptsLeft(attemptsLeft)
      throw new TfaError(res.status, detail || 'invalid_code', 'Invalid code', attemptsLeft)
    }
    const d = (await res.json()) as FullLoginBody
    applyFullLogin(d, base, pendingEmailRef.current, true)
  }, [applyFullLogin, clearPendingTfa])

  const recoverWithCode = useCallback(async (email: string, code: string) => {
    const normEmail = email.trim().toLowerCase()
    const base = (pendingBaseRef.current || loadPersistedSession()?.indexBase || defaultIndexBase()).replace(/\/$/, '')
    const res = await fetch(`${base}/auth/tfa/recover`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: normEmail, recovery_code: code.trim() }),
    })
    if (!res.ok) {
      const { detail } = await errorDetail(res)
      if (res.status === 429) throw new TfaError(429, detail || 'too_many_attempts', 'Too many attempts — try again later')
      throw new TfaError(res.status, detail || 'invalid_code', 'Invalid recovery code')
    }
    const d = (await res.json()) as FullLoginBody
    applyFullLogin(d, base, normEmail, true) // a working recovery code implies enrolled
  }, [applyFullLogin])

  // Authed enrollment management (full access JWT only — never a temp token).
  async function authedIndexFetch(path: string, body?: unknown): Promise<Response> {
    const stored = loadPersistedSession()
    if (!stored) throw new TfaError(401, 'invalid_token', 'Session expired — sign in again')
    return fetch(`${stored.indexBase.replace(/\/$/, '')}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${stored.token}` },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  }

  const setupTfa = useCallback(async (): Promise<TfaSetupResult> => {
    const res = await authedIndexFetch('/auth/tfa/setup')
    if (!res.ok) {
      const { detail } = await errorDetail(res)
      if (res.status === 409) markTfaEnabled(true) // already_enabled_use_rotate
      throw new TfaError(res.status, detail || 'setup_failed', res.status === 409 ? 'Two-factor is already on' : `Setup failed (${res.status})`)
    }
    return (await res.json()) as TfaSetupResult
  }, [markTfaEnabled])

  const enableTfa = useCallback(async (code: string): Promise<TfaEnableResult> => {
    const res = await authedIndexFetch('/auth/tfa/enable', { code: code.trim() })
    if (!res.ok) {
      const { detail, attemptsLeft } = await errorDetail(res)
      throw new TfaError(res.status, detail || 'invalid_code', res.status === 429 ? 'Too many attempts — try again later' : 'Invalid code', attemptsLeft)
    }
    markTfaEnabled(true)
    return (await res.json()) as TfaEnableResult
  }, [markTfaEnabled])

  const disableTfa = useCallback(async (code: string) => {
    const res = await authedIndexFetch('/auth/tfa/disable', { code: code.trim() })
    if (!res.ok) {
      const { detail, attemptsLeft } = await errorDetail(res)
      throw new TfaError(res.status, detail || 'invalid_code', res.status === 429 ? 'Too many attempts — try again later' : 'Invalid code', attemptsLeft)
    }
    markTfaEnabled(false)
  }, [markTfaEnabled])

  const loginLocal = useCallback(async (u: string, password: string) => {
    clearPendingTfa()
    setTfaEnabled(undefined)
    setMode({ kind: 'local', base: (window as unknown as { baseUrl?: string }).baseUrl ?? '/' })
    setModeState('local')
    await frigate.login(u, password)
    const p = await frigate.profile()
    setUser(p.user ?? p.username)
    setRole(p.role)
    setAuthed(Boolean(p.user ?? p.username))
    setFirstTimeSetup(false)
    setExpiredMsg('')
  }, [clearPendingTfa])

  const logout = useCallback(async () => {
    clearPendingTfa()
    setTfaEnabled(undefined)
    if (modeRef.current === 'remote') {
      clearPersistedSession()
      clearTokenCookie()
      wsStore.disconnect()
      setSites([]); setSiteId('')
    } else {
      try { await frigate.logout() } catch { /* best-effort */ }
    }
    setAuthed(false)
    setUser(undefined)
    setRole(undefined)
  }, [clearPendingTfa])

  const setSite = useCallback((id: string) => {
    const stored = loadPersistedSession()
    if (!stored || !sites.some((s) => s.site_id === id) || id === siteId) return
    const next = { ...stored, siteId: id }
    persistSession(next)
    setTokenCookie(stored.token)
    setMode({ kind: 'remote', indexBase: stored.indexBase, siteId: id, token: stored.token })
    setSiteId(id)
    setRole(sites.find((s) => s.site_id === id)?.role)
    setSiteEpoch((n) => n + 1) // AppShell remounts shell content keyed by epoch
    wsStore.reconnect()
    invalidateConfig()
    resetCamHealth()
  }, [siteId, sites])

  const applyPreference = useCallback((p: ModePreference) => {
    setModePreference(p)
    setPreference(p)
  }, [])

  const currentSite = sites.find((s) => s.site_id === siteId)
  const canWrite = mode === 'remote'
    ? (currentSite?.role ?? 'viewer') !== 'viewer'
    : role !== 'viewer'

  return (
    <Ctx.Provider value={{
      authed, loading, user, role, firstTimeSetup,
      login: loginLocal, logout,
      mode, modePreference: preference, setModePreference: applyPreference,
      loginLocal, loginRemote, expiredMsg, tfaRequired, tfaAttemptsLeft, tfaEnabled,
      verifyTfa, recoverWithCode, cancelTfa, setupTfa, enableTfa, disableTfa,
      sites, siteId, siteEpoch, setSite, refreshSites,
      canWrite, currentSite,
    }}>
      {children}
    </Ctx.Provider>
  )
}

// eslint-disable-next-line react-refresh/only-export-components
export function useSession() { return useContext(Ctx) }

// Legacy name/shape kept for existing screens (Access, AppShell).
// eslint-disable-next-line react-refresh/only-export-components
export function useFrigateAuth() { return useContext(Ctx) }
