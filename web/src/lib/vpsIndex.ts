/** VPS netra-index API client: JWT auth, archive list, .enc fetch. */

const BASE_KEY = 'netra.vps'
export interface VpsConfig { base: string; email: string; password: string }
export interface ArchiveItem {
  review_id: string
  cam: string
  start_ts: string
  end_ts: string
  objects?: string
  s3_object: string
  size_bytes?: number
}

function load(): VpsConfig | null {
  try {
    const raw = localStorage.getItem(BASE_KEY)
    return raw ? (JSON.parse(raw) as VpsConfig) : null
  } catch { return null }
}
export function saveVpsConfig(cfg: VpsConfig) {
  localStorage.setItem(BASE_KEY, JSON.stringify(cfg))
}
export function getVpsConfig(): VpsConfig | null {
  const cfg = load()
  return cfg && cfg.base && cfg.email ? cfg : null
}

let token: string | null = null

async function login(cfg: VpsConfig): Promise<string> {
  const res = await fetch(`${cfg.base.replace(/\/$/, '')}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: cfg.email, password: cfg.password }),
  })
  if (!res.ok) throw new Error(`VPS login failed (${res.status})`)
  const d = (await res.json()) as { token: string }
  token = d.token
  return d.token
}

async function authedFetch(cfg: VpsConfig, path: string, init?: RequestInit): Promise<Response> {
  if (!token) token = await login(cfg)
  const headers = { ...(init?.headers ?? {}), Authorization: `Bearer ${token}` }
  let res = await fetch(`${cfg.base.replace(/\/$/, '')}${path}`, { ...init, headers })
  if (res.status === 401) {
    token = await login(cfg)
    res = await fetch(`${cfg.base.replace(/\/$/, '')}${path}`, { ...init, headers: { ...headers, Authorization: `Bearer ${token}` } })
  }
  return res
}

export async function fetchArchive(): Promise<ArchiveItem[]> {
  const cfg = getVpsConfig()
  if (!cfg) throw new Error('VPS not configured')
  const res = await authedFetch(cfg, '/archive')
  if (!res.ok) throw new Error(`archive fetch failed (${res.status})`)
  const d = (await res.json()) as { count: number; items: ArchiveItem[] }
  return d.items ?? []
}

/** Fetch the .enc bundle bytes for an archive item. */
export async function fetchEnc(s3Object: string): Promise<Uint8Array> {
  const cfg = getVpsConfig()
  if (!cfg) throw new Error('VPS not configured')
  const res = await authedFetch(cfg, `/index/s3/${s3Object}`)
  if (!res.ok) throw new Error(`fetch failed (${res.status})`)
  return new Uint8Array(await res.arrayBuffer())
}
