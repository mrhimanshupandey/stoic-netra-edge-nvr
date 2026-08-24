/** Typed Frigate API client (0.18 endpoints). See docs/api-notes.md for shapes. */
import { api } from './api'

export interface FrigateEvent {
  id: string
  camera: string
  label: string
  sub_label?: string
  zones: string[]
  start_time: number
  end_time?: number
  score: number
  top_score: number
  false_positive: boolean
  has_clip: boolean
  has_snapshot: boolean
  retain_indefinitely?: boolean
}

export interface ReviewItem {
  id: string
  camera: string
  start_time: number
  end_time?: number
  severity: 'alert' | 'detection' | 'significant_motion'
  thumb_path?: string
  data?: { objects?: string[] }
  has_been_reviewed?: boolean
}

export interface RecordingSegment {
  id?: string
  start_time: number
  end_time: number
  motion: number
  objects: number
}

const q = (params: Record<string, unknown>) => {
  const sp = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) {
    if (v != null && v !== '') sp.set(k, String(v))
  }
  const s = sp.toString()
  return s ? `?${s}` : ''
}

export const frigate = {
  // ---- auth ----
  login: (user: string, password: string) =>
    api.post<{ token?: string }>('api/login', { user, password }),
  logout: () => api.get('api/logout'),
  profile: () => api.get<{ username?: string; user?: string; role?: string }>('api/profile'),
  firstTimeLogin: () => api.get<{ admin_first_time_login: boolean }>('api/auth/first_time_login'),

  // ---- system ----
  version: () => api.get<string>('api/version'),
  stats: <T = Record<string, unknown>,>() => api.get<T>('api/stats'),
  config: () => api.get<Record<string, unknown>>('api/config'),

  // ---- events ----
  events: (params: { cameras?: string; labels?: string; after?: number; before?: number; limit?: number } = {}) =>
    api.get<FrigateEvent[]>(`api/events${q({ ...params })}`),
  event: (id: string) => api.get<FrigateEvent>(`api/events/${id}`),
  eventRetain: (id: string, days = 30) => api.post(`api/events/${id}/retain`, { days }),
  eventUnretain: (id: string) => api.del(`api/events/${id}/retain`),
  // Stoic fork endpoint: local FP toggle (upstream /false_positive needs Frigate+ key)
  eventFalsePositive: (id: string) => api.put(`api/events/${id}/set_false_positive`),
  eventSubLabel: (id: string, subLabel: string | null) =>
    api.post(`api/events/${id}/sub_label`, { subLabel: subLabel ?? '' }),
  eventDelete: (id: string) => api.del(`api/events/${id}`),

  // ---- review ----
  review: (params: { after?: number; before?: number; severity?: string; cameras?: string; limit?: number } = {}) =>
    api.get<ReviewItem[]>(`api/review${q({ ...params })}`),
  reviewSummary: (params: { after?: number } = {}) =>
    api.get<unknown>(`api/review/summary${q(params)}`),
  reviewViewed: (ids: string[]) => api.post('api/reviews/viewed', { ids }),
  markReviewed: (ids: string[]) => api.post('api/reviews/viewed', { ids }),

  // ---- recordings ----
  recordings: (cam: string, params: { after?: number; before?: number } = {}) =>
    api.get<{ recordings: RecordingSegment[] }>(`api/${cam}/recordings${q(params)}`).catch(() => ({ recordings: [] })),
  recordingsSummary: (cam: string) =>
    api.get<unknown>(`api/${cam}/recordings/summary`).catch(() => null),

  // ---- exports ----
  exports: () => api.get<unknown[]>('api/exports').catch(() => []),
  createExport: (cam: string, start: number, end: number, name?: string) =>
    api.post(`api/export/${cam}/start/${start}/end/${end}`, { name: name ?? null }),
  deleteExport: (ids: string[]) => api.post('api/exports/delete', { ids }),

  // ---- users ----
  users: () => api.get<{ username: string; role: string }[]>('api/users').catch(() => []),
  createUser: (user_name: string, password: string, role: string) =>
    api.post('api/users', { user_name, password, role }),
  deleteUser: (username: string) => api.del(`api/users/${username}`),

  // ---- notifications ----
  notificationsPubkey: () => api.get<{ pubkey: string }>('api/notifications/pubkey').catch(() => null),
}
