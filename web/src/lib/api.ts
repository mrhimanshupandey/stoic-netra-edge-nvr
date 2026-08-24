/** Fetch wrapper for the Frigate API. Cookie-based auth; CSRF header on writes. */

export class ApiError extends Error {
  status: number
  constructor(status: number, msg: string) {
    super(msg)
    this.status = status
  }
}

const base = (): string => (window as unknown as { baseUrl?: string }).baseUrl ?? '/'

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
    // Frigate's CSRF middleware requires this on any non-GET with an Origin.
    headers['X-CSRF-TOKEN'] = '1'
    if (!opts.form) headers['Content-Type'] = 'application/json'
  }
  const res = await fetch(`${base()}${path.replace(/^\//, '')}`, {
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
  if (!res.ok) throw new ApiError(res.status, `HTTP ${res.status}`)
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
