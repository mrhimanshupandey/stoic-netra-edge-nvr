/** Theme toggle: cycles system -> light -> dark; persists choice. */
import { useEffect, useState } from 'react'

type Pref = 'system' | 'light' | 'dark'
const KEY = 'netra.theme'

function apply(pref: Pref) {
  const root = document.documentElement
  if (pref === 'system') {
    root.removeAttribute('data-theme')
  } else {
    root.setAttribute('data-theme', pref)
  }
}

export function initTheme() {
  const saved = (localStorage.getItem(KEY) as Pref | null) ?? 'system'
  apply(saved)
}

export function ThemeToggle() {
  const [pref, setPref] = useState<Pref>(() => (localStorage.getItem(KEY) as Pref | null) ?? 'system')

  useEffect(() => { apply(pref); localStorage.setItem(KEY, pref) }, [pref])

  const next: Record<Pref, Pref> = { system: 'light', light: 'dark', dark: 'system' }
  const icon = pref === 'system' ? '◐' : pref === 'light' ? '☀' : '☾'

  return (
    <button
      onClick={() => setPref(next[pref])}
      title={`Theme: ${pref} (click to change)`}
      aria-label={`Theme: ${pref}`}
      className="glass-btn-secondary px-2 py-1 text-xs leading-none"
    >
      {icon}
    </button>
  )
}
