/**
 * Transport resolver — S3 single source of truth for "where is the box API".
 *
 * Modes:
 *  - local:  served by the box itself (window.baseUrl set by the box page, or
 *            a box IP / allowlisted dev host). Frigate cookie auth, unchanged.
 *  - remote: served from app.stoicdnc.in (or vite dev proxy). Box requests go
 *            same-origin via the gate: `/s/<site_id>/<path>`. Index requests
 *            go to indexBase (default `/index`, env `VITE_INDEX_BASE`).
 *
 * Token injection (remote): fetch wrappers add `Authorization: Bearer <jwt>`
 * (api.ts). <img>/<video>/download hrefs and browser WebSockets CANNOT set
 * headers, so those rely on the `netra_token` cookie, which the UI sets after
 * login (see setTokenCookie — deliberately NOT HttpOnly since the index is
 * API-only today; HttpOnly cookie set by the index is S3.1 follow-up).
 * The gate accepts Bearer first, cookie as fallback; WS without the cookie
 * gets close 4401 and the UI shows the offline state. Accepted + documented.
 */

export type Mode =
  | { kind: 'local'; base: string }
  | { kind: 'remote'; indexBase: string; siteId: string; token: string }

export const MODE_OVERRIDE_KEY = 'netra.mode'
export const SESSION_KEY = 'netra.session.v1'
const LEGACY_VPS_KEY = 'netra.vps'

const envIndexBase = (): string =>
  ((import.meta.env?.VITE_INDEX_BASE as string | undefined) || '/index').replace(/\/$/, '')
const envGateBase = (): string =>
  ((import.meta.env?.VITE_GATE_BASE as string | undefined) || '').replace(/\/$/, '')

/**
 * One-time migration of the legacy `netra.vps` config (which stored the VPS
 * PASSWORD in localStorage — the pattern S3 kills). Keeps only the base URL
 * as the default index base, then deletes the key so no password remains.
 */
let legacyIndexBase: string | null = null
export function migrateLegacyVpsConfig(): string | null {
  try {
    const raw = localStorage.getItem(LEGACY_VPS_KEY)
    if (!raw) return legacyIndexBase
    const cfg = JSON.parse(raw) as { base?: unknown }
    if (typeof cfg.base === 'string' && cfg.base) legacyIndexBase = cfg.base.replace(/\/$/, '')
    localStorage.removeItem(LEGACY_VPS_KEY) // password (if any) is discarded, never kept
  } catch { /* storage unavailable */ }
  return legacyIndexBase
}

export function defaultIndexBase(): string {
  return migrateLegacyVpsConfig() ?? envIndexBase()
}

export type ModePreference = 'local' | 'remote' | null
export function getModePreference(): ModePreference {
  try {
    const v = localStorage.getItem(MODE_OVERRIDE_KEY)
    return v === 'local' || v === 'remote' ? v : null
  } catch { return null }
}
export function setModePreference(p: ModePreference) {
  try {
    if (p) localStorage.setItem(MODE_OVERRIDE_KEY, p)
    else localStorage.removeItem(MODE_OVERRIDE_KEY)
  } catch { /* storage unavailable */ }
}

export interface PersistedSession {
  token: string
  email: string
  indexBase: string
  sites: { site_id: string; name: string; role: string }[]
  siteId: string
  /** S4: last-known TOTP enrollment for this account (non-sensitive flag
   *  only — never a secret/code). Undefined = unknown (pre-S4 session). */
  tfaEnabled?: boolean
}

export function loadPersistedSession(): PersistedSession | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY)
    if (!raw) return null
    const s = JSON.parse(raw) as PersistedSession
    return s && typeof s.token === 'string' && s.token ? s : null
  } catch { return null }
}
export function persistSession(s: PersistedSession) {
  try { localStorage.setItem(SESSION_KEY, JSON.stringify(s)) } catch { /* storage unavailable */ }
}
export function clearPersistedSession() {
  try { localStorage.removeItem(SESSION_KEY) } catch { /* storage unavailable */ }
}

/** Dev/box hosts that mean "this page was served by a box" → local mode. */
export function isLocalHost(hostname: string): boolean {
  if (!hostname) return true
  if (hostname === 'localhost' || hostname.endsWith('.local')) return true
  // Any bare IP (LAN box, Tailscale 100.x, loopback) is a box-served page.
  return /^\d{1,3}(\.\d{1,3}){3}$/.test(hostname) || hostname.includes(':')
}

/**
 * Mode detection, in order (spec §1):
 *  (a) explicit stored mode/preference or a stored remote session
 *  (b) URL signal: window.baseUrl set by the box page, or a box/dev hostname
 *  (c) default remote (app.stoicdnc.in and any other public hostname)
 * Pure-ish: inputs injectable for tests.
 */
export function detectMode(opts: {
  hostname?: string
  baseUrl?: string
  preference?: ModePreference
  stored?: PersistedSession | null
} = {}): Mode {
  const hostname = opts.hostname ?? (typeof window !== 'undefined' ? window.location.hostname : '')
  const baseUrl = opts.baseUrl
    ?? (typeof window !== 'undefined' ? (window as unknown as { baseUrl?: string }).baseUrl : undefined)
  const preference = opts.preference !== undefined ? opts.preference : getModePreference()
  const stored = opts.stored !== undefined ? opts.stored : loadPersistedSession()

  if (preference === 'local') return { kind: 'local', base: baseUrl ?? '/' }
  if (stored) {
    return { kind: 'remote', indexBase: stored.indexBase || defaultIndexBase(), siteId: stored.siteId, token: stored.token }
  }
  if (preference === 'remote') { // no stored session yet — remote, token on login
    return { kind: 'remote', indexBase: defaultIndexBase(), siteId: '', token: '' }
  }
  if (baseUrl || isLocalHost(hostname)) return { kind: 'local', base: baseUrl ?? '/' }
  // Public hostname (app.stoicdnc.in): remote, token filled in on login.
  return { kind: 'remote', indexBase: defaultIndexBase(), siteId: '', token: '' }
}

// ---- current mode (mutable singleton; session provider owns transitions) ----
let current: Mode = detectMode()
const listeners = new Set<() => void>()

export function getMode(): Mode { return current }
export function setMode(m: Mode) {
  current = m
  listeners.forEach((fn) => fn())
}
export function subscribeMode(fn: () => void): () => void {
  listeners.add(fn)
  return () => { listeners.delete(fn) }
}
export function remoteToken(): string {
  return current.kind === 'remote' ? current.token : ''
}
export function currentSiteId(): string {
  return current.kind === 'remote' ? current.siteId : ''
}

const strip = (p: string) => p.replace(/^\//, '')

/** Pure URL builders (mode injectable for tests). */
export function boxUrlFor(mode: Mode, path: string): string {
  const p = strip(path)
  if (mode.kind === 'local') {
    const base = mode.base.endsWith('/') ? mode.base : `${mode.base}/`
    return `${base}${p}`
  }
  return `${envGateBase()}/s/${encodeURIComponent(mode.siteId)}/${p}`
}

/**
 * Box URL pinned to an explicit site (S5) — for cross-site item
 * thumbnails/media, where the ITEM's site may differ from the current
 * site context. Remote: gate prefix for `siteId`. Local: same box URL
 * (single box; siteId ignored).
 */
export function boxUrlForSite(mode: Mode, siteId: string, path: string): string {
  if (mode.kind === 'remote' && siteId) return boxUrlFor({ ...mode, siteId }, path)
  return boxUrlFor(mode, path)
}

export function wsUrlFor(mode: Mode, path: string, loc?: { protocol: string; host: string }): string {
  const proto = (loc?.protocol ?? (typeof window !== 'undefined' ? window.location.protocol : 'http:')) === 'https:' ? 'wss' : 'ws'
  const host = loc?.host ?? (typeof window !== 'undefined' ? window.location.host : '')
  const p = path.startsWith('/') ? path : `/${path}`
  if (mode.kind === 'local') {
    const base = mode.base === '/' ? '' : mode.base.replace(/\/$/, '')
    return `${proto}://${host}${base}${p}`
  }
  const gate = envGateBase()
  if (/^https?:\/\//.test(gate)) {
    const u = new URL(gate)
    const wproto = u.protocol === 'https:' ? 'wss' : 'ws'
    return `${wproto}://${u.host}${u.pathname.replace(/\/$/, '')}/s/${encodeURIComponent(mode.siteId)}${p}`
  }
  return `${proto}://${host}${gate}/s/${encodeURIComponent(mode.siteId)}${p}`
}

export function indexUrlFor(mode: Mode, path: string): string {
  const base = mode.kind === 'remote' ? mode.indexBase.replace(/\/$/, '') : defaultIndexBase()
  return `${base}/${strip(path)}`
}

/** Current-mode URL builders used by screens/api/ws. */
export const boxUrl = (path: string): string => boxUrlFor(current, path)
/** Current-mode box URL for an explicit (item) site — S5 cross-site media. */
export const siteBoxUrl = (siteId: string, path: string): string => boxUrlForSite(current, siteId, path)
export const wsUrl = (path: string): string => wsUrlFor(current, path)
export const indexUrl = (path: string): string => indexUrlFor(current, path)

/**
 * netra_token cookie for <img>/<video>/WS traffic that cannot set headers.
 * NOT HttpOnly: the index login endpoint sets no cookie (API-only), so the
 * UI sets it from JS. Tradeoff documented in the module header; S3.1 = index
 * sets an HttpOnly cookie. Secure flag on https only (dev http would drop it).
 */
export function setTokenCookie(token: string) {
  try {
    const secure = typeof window !== 'undefined' && window.location.protocol === 'https:' ? '; Secure' : ''
    document.cookie = `netra_token=${encodeURIComponent(token)}; Path=/; SameSite=Lax${secure}`
  } catch { /* ignore */ }
}
export function clearTokenCookie() {
  try {
    document.cookie = 'netra_token=; Path=/; SameSite=Lax; Max-Age=0'
  } catch { /* ignore */ }
}
