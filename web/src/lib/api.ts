/** Fetch wrapper for the box API. Local: Frigate cookie + window.baseUrl prefix.
 *  Remote: gate path via transport (`/s/<site_id>/...`) + Bearer JWT injected
 *  here (the gate accepts Bearer first; <img>/WS fall back to the cookie). */

import { boxUrl, remoteToken } from './transport'

export class ApiError extends Error {
  status: number
  constructor(status: number, msg: string) {
    super(msg)
    this.status = status
  }
}

let on401: (() => void) | null = null
export function setUnauthorizedHandler(fn: () => void) { on401 = fn }

async function request<T>(path: string, opts: {
  method?: string
  body?: unknown
  form?: boolean
} = {}): Promise<T> {
  const headers: Record<string, string> = {}
  const method = opts.method ?? 'GET'
  if (method !== 'GET') {
    // Frigate's CSRF middleware requires this on any non-GET with an Origin
    // (kept in remote mode too — the box still sees the app Origin via gate).
    headers['X-CSRF-TOKEN'] = '1'
    if (!opts.form) headers['Content-Type'] = 'application/json'
  }
  const token = remoteToken()
  if (token) headers['Authorization'] = `Bearer ${token}` // remote mode only; none locally
  const res = await fetch(boxUrl(path), {
    method,
    headers,
    credentials: 'same-origin',
    body: opts.body == null ? undefined
      : opts.form ? new URLSearchParams(opts.body as Record<string, string>)
      : JSON.stringify(opts.body),
  })
  if (res.status === 401) {
    on401?.()
    throw new ApiError(401, 'unauthorized')
  }
  if (!res.ok) {
    // Gate 502s carry {"error":"box_offline"|"box_not_registered",...} — surface
    // it so screens can show "box offline" instead of crashing.
    let detail = ''
    try {
      const ct = res.headers.get('content-type') ?? ''
      if (ct.includes('json')) {
        const b = (await res.clone().json()) as { error?: string; detail?: string }
        detail = b.error || b.detail || ''
      }
    } catch { /* ignore */ }
    throw new ApiError(res.status, detail ? `HTTP ${res.status}: ${detail}` : `HTTP ${res.status}`)
  }
  const ct = res.headers.get('content-type') ?? ''
  if (!ct.includes('json')) return undefined as T
  return res.json() as Promise<T>
}

export const api = {
  get: <T,>(p: string) => request<T>(p),
  post: <T,>(p: string, body?: unknown, form?: boolean) => request<T>(p, { method: 'POST', body, form }),
  put: <T,>(p: string, body?: unknown) => request<T>(p, { method: 'PUT', body }),
  del: <T,>(p: string, body?: unknown) => request<T>(p, { method: 'DELETE', body }),
}
