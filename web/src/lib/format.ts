/**
 * Shared date/time formatting for Stoic Netra.
 * Product format: DD-MM-YYYY HH:MM:SS AM/PM (12-hour) in the viewer's local timezone.
 */

const p = (n: number) => String(n).padStart(2, '0')

/** Format an ISO timestamp as DD-MM-YYYY HH:MM:SS AM/PM (local time). */
export function formatFull(iso?: string | null): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (isNaN(d.getTime())) return iso
  let h = d.getHours()
  const ampm = h >= 12 ? 'PM' : 'AM'
  h = h % 12
  if (h === 0) h = 12
  return `${p(d.getDate())}-${p(d.getMonth() + 1)}-${d.getFullYear()} ${p(h)}:${p(d.getMinutes())}:${p(d.getSeconds())} ${ampm}`
}

/** Short time-of-day HH:MM:SS AM/PM (for timeline ticks / inline positions). */
export function formatHM(iso?: string | null): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (isNaN(d.getTime())) return ''
  let h = d.getHours()
  const ampm = h >= 12 ? 'PM' : 'AM'
  h = h % 12
  if (h === 0) h = 12
  return `${p(h)}:${p(d.getMinutes())}:${p(d.getSeconds())} ${ampm}`
}
