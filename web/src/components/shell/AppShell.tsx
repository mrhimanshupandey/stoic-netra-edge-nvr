/** App shell: glass sidebar (desktop), bottom tab bar (mobile), header. */
import { useEffect, type ReactNode } from 'react'
import { useFrigateAuth } from '../../lib/session'
import { useWsStatus } from '../../lib/ws'
import { ThemeToggle } from '../ThemeToggle'
import { SiteHealthStrip } from './SiteHealthStrip'

export type Tab = 'live' | 'review' | 'events' | 'record' | 'archive' | 'settings' | 'access'

const NAV: { group: string; items: { id: Tab; label: string; icon: string }[] }[] = [
  {
    group: 'Watch',
    items: [
      { id: 'live', label: 'Live', icon: '◉' },
      { id: 'review', label: 'Review', icon: '▤' },
      { id: 'events', label: 'Events', icon: '≡' },
      { id: 'record', label: 'Record', icon: '☷' },
    ],
  },
  {
    group: 'Data',
    items: [
      { id: 'archive', label: 'Archive', icon: '☁' },
      { id: 'settings', label: 'Settings', icon: '⚙' },
      { id: 'access', label: 'Access', icon: '🔑' },
    ],
  },
]

const ALL = NAV.flatMap((g) => g.items)

function NavItem({ t, active, onClick }: { t: { label: string; icon: string }; active: boolean; onClick: () => void }) {
  return (
    <button onClick={onClick}
      className={`flex w-full items-center gap-2 rounded-[var(--r-control)] px-3 py-1.5 text-left text-[13px] transition-colors ${active ? 'bg-[var(--active)] font-semibold text-[var(--ink)] shadow-sm' : 'ink-muted hover:bg-[var(--hover)]'}`}>
      <span className="w-4 text-center opacity-70">{t.icon}</span>
      {t.label}
    </button>
  )
}

export function AppShell({ tab, setTab, onSearch, children }: {
  tab: Tab
  setTab: (t: Tab) => void
  onSearch?: () => void
  children: ReactNode
}) {
  const { user, logout, mode, sites, siteId, setSite, currentSite } = useFrigateAuth()
  const wsStatus = useWsStatus()

  // keyboard shortcuts 1-7 for tabs
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const i = parseInt(e.key, 10)
      if (!Number.isNaN(i) && i >= 1 && i <= ALL.length && !e.metaKey && !e.ctrlKey) setTab(ALL[i - 1].id)
    }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [setTab])

  return (
    <div className="flex h-dvh flex-col bg-[var(--bg)]">
      <header className="glass sticky top-0 z-30 mx-2.5 mt-2.5 flex shrink-0 items-center gap-2 rounded-[var(--r-sheet)] px-3 py-2">
        <span className="text-base">◉</span>
        <h1 className="text-[15px] font-bold tracking-tight">Stoic Netra</h1>
        <div className="flex-1" />
        {/* Awesome-bar trigger (ERPNext-style global search) */}
        <button onClick={onSearch} title="Search (⌘K)"
          className="glass-btn-secondary hidden items-center gap-1.5 px-2.5 py-1 text-[11px] ink-muted sm:flex">
          <span>⌕</span>
          <span>Search…</span>
          <kbd className="rounded border border-black/10 px-1 text-[10px]">⌘K</kbd>
        </button>
        <span title={`websocket: ${wsStatus}`}
          className={`hidden h-2 w-2 rounded-full sm:block ${wsStatus === 'open' ? 'bg-[var(--success)]' : wsStatus === 'connecting' ? 'bg-amber-400 animate-pulse' : 'bg-[var(--danger)]'}`} />
        {/* Site switcher — remote mode only, and only with >1 site (S3 §4). */}
        {mode === 'remote' && sites.length > 1 && (
          <label className="flex items-center gap-1.5" title="Switch site">
            <span className="ink-faint hidden text-[10px] uppercase md:block">Site</span>
            <select value={siteId} onChange={(e) => setSite(e.target.value)} aria-label="Switch site"
              className="glass-field max-w-44 rounded-[var(--r-control)] px-2 py-1 text-[12px]">
              {sites.map((s) => (
                <option key={s.site_id} value={s.site_id}>{s.name} ({s.role})</option>
              ))}
            </select>
            {currentSite && (
              <span className={`glass-chip px-1.5 py-0.5 text-[10px] ${currentSite.role === 'viewer' ? 'opacity-70' : ''}`}>
                {currentSite.role}
              </span>
            )}
          </label>
        )}
        <ThemeToggle />
        <span className="text-xs ink-muted hidden sm:block">{user}</span>
        <button onClick={logout} className="glass-btn-secondary px-2.5 py-1 text-xs">Sign out</button>
      </header>

      {/* S5 per-site health strip — remote mode only (component guards). */}
      <SiteHealthStrip />

      <div className="flex min-h-0 flex-1">
        {/* desktop sidebar — hidden on mobile; bottom bar takes over */}
        <aside className="glass m-2.5 hidden w-48 shrink-0 flex-col overflow-y-auto rounded-[var(--r-sheet)] p-2 sm:flex">
          {NAV.map((g) => (
            <div key={g.group} className="mb-1.5">
              <p className="px-3 pb-1 pt-1.5 text-[10px] font-semibold uppercase tracking-widest text-[var(--ink-faint)]">{g.group}</p>
              {g.items.map((t) => (
                <NavItem key={t.id} t={t} active={tab === t.id} onClick={() => setTab(t.id)} />
              ))}
            </div>
          ))}
        </aside>

        <main className="min-h-0 min-w-0 flex-1 p-2.5 sm:pb-2.5 pb-16">{children}</main>
      </div>

      {/* mobile bottom tab bar */}
      <nav className="glass fixed inset-x-2 bottom-2 z-30 flex justify-around rounded-full px-1 py-1 sm:hidden">
        {ALL.slice(0, 5).map((t) => (
          <button key={t.id} onClick={() => setTab(t.id)}
            className={`rounded-full px-3 py-1.5 text-[11px] ${tab === t.id ? 'bg-[var(--active)] font-semibold' : 'ink-muted'}`}>
            <span className="mr-0.5">{t.icon}</span>{t.label}
          </button>
        ))}
      </nav>
    </div>
  )
}
