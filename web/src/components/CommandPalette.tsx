/** Awesome-bar: global command palette (ERPNext-style). Cmd/Ctrl+K or /. */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'

export interface Command {
  id: string
  label: string
  hint?: string
  group: string
  keywords?: string
  /** run the action; return true if palette should close */
  run: () => void
}

interface Props {
  commands: Command[]
  /** render nothing until opened via keyboard shortcut / prop */
  open: boolean
  onOpenChange: (open: boolean) => void
}

function score(query: string, cmd: Command): number {
  const q = query.toLowerCase()
  if (!q) return 1
  const label = cmd.label.toLowerCase()
  const hay = `${label} ${(cmd.keywords ?? '')} ${cmd.group.toLowerCase()}`
  if (label.startsWith(q)) return 100
  if (label.includes(q)) return 60
  if (hay.includes(q)) return 30
  // fuzzy subsequence match
  let i = 0
  for (const ch of hay) {
    if (ch === q[i]) i++
    if (i === q.length) return 10
  }
  return 0
}

export function CommandPalette({ commands, open, onOpenChange }: Props) {
  const [query, setQuery] = useState('')
  const [sel, setSel] = useState(0)
  const listRef = useRef<HTMLDivElement>(null)

  const results = useMemo(() => {
    const scored = commands
      .map((c) => ({ c, s: score(query, c) }))
      .filter((x) => x.s > 0)
      .sort((a, b) => b.s - a.s)
    return scored.slice(0, 12).map((x) => x.c)
  }, [commands, query])

  useEffect(() => { setSel(0) }, [query])

  useEffect(() => {
    if (!open) setQuery('')
  }, [open])

  useEffect(() => {
    if (!open) return
    const h = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); onOpenChange(false) }
      else if (e.key === 'ArrowDown') { e.preventDefault(); setSel((s) => Math.min(s + 1, results.length - 1)) }
      else if (e.key === 'ArrowUp') { e.preventDefault(); setSel((s) => Math.max(s - 1, 0)) }
      else if (e.key === 'Enter') {
        e.preventDefault()
        const c = results[sel]
        if (c) { onOpenChange(false); c.run() }
      }
    }
    window.addEventListener('keydown', h, true)
    return () => window.removeEventListener('keydown', h, true)
  }, [open, results, sel, onOpenChange])

  // scroll selection into view
  useEffect(() => {
    const el = listRef.current?.children[sel] as HTMLElement | undefined
    el?.scrollIntoView({ block: 'nearest' })
  }, [sel])

  if (!open) return null

  let lastGroup = ''

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/25 px-4 pt-[12vh] backdrop-blur-[2px]"
      onMouseDown={() => onOpenChange(false)}>
      <div className="glass-strong w-full max-w-md overflow-hidden rounded-[var(--r-sheet)] shadow-2xl"
        onMouseDown={(e) => e.stopPropagation()}>
        <input
          autoFocus
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search screens, cameras, settings…"
          className="w-full border-b border-black/5 bg-transparent px-4 py-3 text-[14px] outline-none placeholder:text-[var(--ink-faint)]"
          role="combobox" aria-expanded="true" aria-controls="palette-list"
        />
        <div ref={listRef} id="palette-list" role="listbox" className="max-h-72 overflow-y-auto p-1.5">
          {results.length === 0 && (
            <p className="px-3 py-6 text-center text-[12px] ink-faint">No matches</p>
          )}
          {results.map((c, i) => {
            const header = c.group !== lastGroup ? c.group : null
            lastGroup = c.group
            return (
              <div key={c.id}>
                {header && (
                  <p className="px-3 pb-0.5 pt-2 text-[10px] font-semibold uppercase tracking-widest text-[var(--ink-faint)]">{header}</p>
                )}
                <button
                  role="option" aria-selected={i === sel}
                  onMouseEnter={() => setSel(i)}
                  onClick={() => { onOpenChange(false); c.run() }}
                  className={`flex w-full items-center gap-2 rounded-[var(--r-control)] px-3 py-1.5 text-left text-[13px] ${i === sel ? 'bg-[var(--active)] font-medium' : ''}`}
                >
                  <span className="flex-1 truncate">{c.label}</span>
                  {c.hint && <span className="text-[11px] ink-faint">{c.hint}</span>}
                  {i === sel && <kbd className="rounded border border-black/10 px-1 text-[10px] ink-muted">↵</kbd>}
                </button>
              </div>
            )
          })}
        </div>
        <div className="flex items-center justify-end gap-2 border-t border-black/5 px-3 py-1.5">
          <kbd className="rounded border border-black/10 px-1 text-[10px] ink-muted">↑↓</kbd>
          <span className="text-[10px] ink-faint">navigate</span>
          <kbd className="rounded border border-black/10 px-1 text-[10px] ink-muted">esc</kbd>
          <span className="text-[10px] ink-faint">close</span>
        </div>
      </div>
    </div>
  )
}

/** Hook: global shortcut to toggle the palette (Cmd/Ctrl+K, or "/" when not typing). */
export function usePaletteShortcut(setOpen: (v: boolean | ((o: boolean) => boolean)) => void): ReactNode {
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const typing = ['INPUT', 'TEXTAREA', 'SELECT'].includes((e.target as HTMLElement)?.tagName ?? '')
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setOpen((o) => !o)
      } else if (e.key === '/' && !typing) {
        e.preventDefault()
        setOpen((o) => !o)
      }
    }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [setOpen])
  return null
}
