/** Glass UI primitives (macOS-Sequoia design system). */
import { useEffect, useRef } from 'react'
import type { ReactNode, ButtonHTMLAttributes, InputHTMLAttributes } from 'react'

export function Panel({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`glass-panel rounded-[var(--r-sheet)] ${className}`}>{children}</div>
}

export function Chip({ children, active, onClick }: { children: ReactNode; active?: boolean; onClick?: () => void }) {
  return (
    <button onClick={onClick}
      className={`glass-chip px-2.5 py-1 text-[11px] font-medium ${active ? 'bg-[var(--active)] text-[var(--accent-ink)]' : ''}`}>
      {children}
    </button>
  )
}

export function Button({ children, className = '', ...rest }: ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button {...rest} className={`glass-btn px-3 py-1.5 text-[12px] font-medium ${className}`}>{children}</button>
}

export function SecondaryButton({ children, className = '', ...rest }: ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button {...rest} className={`glass-btn-secondary px-3 py-1.5 text-[12px] ${className}`}>{children}</button>
}

export function Field(props: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={`glass-field px-2.5 py-1.5 text-[13px] ${props.className ?? ''}`} />
}

export function Toggle({ label, on, set }: { label: string; on: boolean; set: (v: boolean) => void }) {
  return (
    <button onClick={() => set(!on)} className="flex w-full items-center justify-between gap-2">
      <span className="text-[12px] ink-muted">{label}</span>
      <span className={`relative h-5 w-9 rounded-full transition-colors ${on ? 'bg-[var(--accent)]' : 'bg-black/15'}`}>
        <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all ${on ? 'left-4.5' : 'left-0.5'}`} />
      </span>
    </button>
  )
}

export function Spinner() {
  return <div className="mx-auto h-5 w-5 animate-spin rounded-full border-2 border-black/10 border-t-[var(--accent)]" />
}

export function StatusBadge({ status }: { status: 'live' | 'loading' | 'error' }) {
  const map = {
    live: ['bg-[var(--success)]', 'LIVE'],
    loading: ['bg-white/40', '…'],
    error: ['bg-[var(--danger)]', 'no signal'],
  } as const
  const [dot, label] = map[status]
  return (
    <span className="absolute left-2 top-2 z-10 flex items-center gap-1 rounded-full bg-black/45 px-2 py-0.5 text-[10px] font-semibold text-white backdrop-blur">
      <span className={`h-1.5 w-1.5 rounded-full ${dot} ${status === 'live' ? 'animate-pulse' : ''}`} />
      {label}
    </span>
  )
}

export function Modal({ children, onClose }: { children: ReactNode; onClose: () => void }) {
  const panelRef = useRef<HTMLDivElement>(null)

  // focus trap: Tab cycles inside the dialog; Esc handled by caller
  useEffect(() => {
    const panel = panelRef.current
    if (!panel) return
    const focusables = (): HTMLElement[] =>
      Array.from(panel.querySelectorAll<HTMLElement>('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'))
        .filter((el) => !el.hasAttribute('disabled'))
    const first = focusables()[0]
    first?.focus()
    const h = (e: KeyboardEvent) => {
      if (e.key !== 'Tab') return
      const els = focusables()
      if (!els.length) return
      const firstEl = els[0]
      const lastEl = els[els.length - 1]
      if (e.shiftKey && document.activeElement === firstEl) { e.preventDefault(); lastEl.focus() }
      else if (!e.shiftKey && document.activeElement === lastEl) { e.preventDefault(); firstEl.focus() }
    }
    panel.addEventListener('keydown', h)
    return () => panel.removeEventListener('keydown', h)
  }, [])

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true">
      <div className="absolute inset-0 bg-black/35 backdrop-blur-sm" onClick={onClose} />
      <div ref={panelRef} className="glass-panel relative z-10 max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-[var(--r-sheet)] p-4">
        {children}
      </div>
    </div>
  )
}

export function EmptyState({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="py-12 text-center">
      <p className="ink-muted text-sm font-medium">{title}</p>
      {hint && <p className="ink-faint mt-1 text-[12px]">{hint}</p>}
    </div>
  )
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="py-10 text-center">
      <p className="text-[13px] text-[var(--danger)]">{message}</p>
      {onRetry && <SecondaryButton onClick={onRetry} className="mt-3">Retry</SecondaryButton>}
    </div>
  )
}
