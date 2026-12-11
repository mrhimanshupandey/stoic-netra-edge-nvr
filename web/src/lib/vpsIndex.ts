/**
 * VPS netra-index archive client (S3): uses the SHARED session token
 * (lib/session.tsx / transport) — the old {base,email,password} localStorage
 * config is gone; no password is stored or replayed anywhere. On 401 the
 * session expires to the login screen (handled by session provider).
 */
import { getMode, indexUrlFor, loadPersistedSession } from './transport'

export interface ArchiveItem {
  review_id: string
  cam: string
  start_ts: string
  end_ts: string
  objects?: string
  s3_object: string
  site_id?: string
  size_bytes?: number
}

function sessionToken(): string {
  const m = getMode()
  if (m.kind === 'remote' && m.token) return m.token
  return loadPersistedSession()?.token ?? ''
}

async function authedFetch(path: string, siteId?: string): Promise<Response> {
  const m = getMode()
  const url = indexUrlFor(m, path)
  const sep = url.includes('?') ? '&' : '?'
  const scoped = siteId ? `${url}${sep}site_id=${encodeURIComponent(siteId)}` : url
  return fetch(scoped, { headers: { Authorization: `Bearer ${sessionToken()}` } })
}

/** Archive scoped to one site (index /archive honors ?site_id=). */
export async function fetchArchive(siteId?: string): Promise<ArchiveItem[]> {
  const res = await authedFetch('/archive', siteId)
  if (!res.ok) throw new Error(`archive fetch failed (${res.status})`)
  const d = (await res.json()) as { count: number; items: ArchiveItem[] }
  return d.items ?? []
}

/** "All my sites": index without site_id scopes to the JWT's first site only,
 *  so fan out per site and merge (each item carries its site_id for badging). */
export async function fetchArchiveAll(siteIds: string[]): Promise<ArchiveItem[]> {
  const per = await Promise.all(siteIds.map((id) => fetchArchive(id).catch(() => [] as ArchiveItem[])))
  return per.flat()
}

/** Fetch the .enc bundle bytes for an archive item, scoped to its site. */
export async function fetchEnc(s3Object: string, siteId?: string): Promise<Uint8Array> {
  const res = await authedFetch(`/s3/${s3Object}`, siteId)
  if (!res.ok) throw new Error(`fetch failed (${res.status})`)
  return new Uint8Array(await res.arrayBuffer())
}
