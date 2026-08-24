/** Calendar popover: pick a day; days with recordings active, others dimmed, future disabled. */
import { useEffect, useMemo, useRef, useState } from 'react'

interface Props {
  /** currently selected offset from today (0 = today) */
  offset: number
  onSelect: (offset: number) => void
  /** fetch the set of ISO days (YYYY-MM-DD) that have recordings */
  daysWithRecordings: () => Promise<string[]>
  camKey: string
}

export function CalendarPopover({ offset, onSelect, daysWithRecordings, camKey }: Props) {
  const [open, setOpen] = useState(false)
  const [monthOffset, setMonthOffset] = useState(0) // 0 = this month
  const [days, setDays] = useState<Set<string>>(new Set())
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    let alive = true
    daysWithRecordings().then((d) => { if (alive) setDays(new Set(d)) }).catch(() => {})
    return () => { alive = false }
  }, [open, camKey, monthOffset])

  // close on outside click
  useEffect(() => {
    if (!open) return
    const h = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false)
    }
    window.addEventListener('mousedown', h)
    return () => window.removeEventListener('mousedown', h)
  }, [open])

  const base = useMemo(() => {
    const d = new Date()
    d.setDate(1); d.setMonth(d.getMonth() + monthOffset)
    return d
  }, [monthOffset])

  const year = base.getFullYear()
  const month = base.getMonth()
  const firstDow = new Date(year, month, 1).getDay() // 0=Sun
  const daysInMonth = new Date(year, month + 1, 0).getDate()

  const selectedDate = useMemo(() => {
    const d = new Date(); d.setDate(d.getDate() - offset)
    return d
  }, [offset])

  const cells: (number | null)[] = [
    ...Array(firstDow).fill(null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ]

  const isoOf = (day: number) => {
    const d = new Date(year, month, day)
    // local-date → correct ISO day regardless of TZ (use local components)
    const y = d.getFullYear(), m = String(d.getMonth() + 1).padStart(2, '0'), dd = String(day).padStart(2, '0')
    void y; void m
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${dd}`
  }

  const isFuture = (day: number) => new Date(year, month, day).getTime() > Date.now()
  const isSelected = (day: number) =>
    selectedDate.getFullYear() === year && selectedDate.getMonth() === month && selectedDate.getDate() === day

  const label = base.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })

  return (
    <div ref={ref} className="relative">
      <button onClick={() => setOpen(!open)} className="glass-chip flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium" aria-haspopup="dialog" aria-expanded={open}>
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
        {new Date(Date.now() - offset * 86400000).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}
        {offset === 0 ? ' · today' : ''}
      </button>

      {open && (
        <div role="dialog" aria-label="Pick date"
          className="glass-strong absolute left-0 top-full z-40 mt-1.5 w-64 rounded-[var(--r-sheet)] p-3 shadow-xl">
          <div className="mb-2 flex items-center">
            <button onClick={() => setMonthOffset(monthOffset - 1)} className="glass-btn-secondary px-2 py-0.5 text-xs" aria-label="previous month">‹</button>
            <span className="flex-1 text-center text-[12px] font-semibold">{label}</span>
            <button onClick={() => setMonthOffset(Math.min(0, monthOffset + 1))} disabled={monthOffset >= 0}
              className="glass-btn-secondary px-2 py-0.5 text-xs disabled:opacity-30" aria-label="next month">›</button>
          </div>
          <div className="grid grid-cols-7 gap-y-0.5 text-center">
            {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d, i) => (
              <span key={i} className="ink-faint py-0.5 text-[9px] font-semibold uppercase">{d}</span>
            ))}
            {cells.map((day, i) => {
              if (day == null) return <span key={`e${i}`} />
              const future = isFuture(day)
              const hasRec = days.has(isoOf(day))
              const selected = isSelected(day)
              return (
                <button key={day} disabled={future || !hasRec}
                  onClick={() => {
                    const now = new Date()
                    const target = new Date(year, month, day)
                    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
                    const diffMs = today.getTime() - target.getTime()
                    onSelect(Math.max(0, Math.round(diffMs / 86400000)))
                    setOpen(false)
                  }}
                  title={hasRec ? undefined : 'no recordings'}
                  className={`mx-auto h-7 w-7 rounded-full text-[11px] transition-colors ${
                    selected ? 'bg-[var(--accent)] font-bold text-white'
                    : future || !hasRec ? 'cursor-default opacity-25'
                    : 'font-medium hover:bg-[var(--active)]'
                  }`}
                >
                  {day}
                </button>
              )
            })}
          </div>
          <p className="ink-faint mt-2 text-center text-[10px]">Only days with recordings are selectable</p>
        </div>
      )}
    </div>
  )
}
