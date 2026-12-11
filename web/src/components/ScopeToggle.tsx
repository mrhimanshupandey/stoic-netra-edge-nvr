/** S5 scope toggle — "This site" (default) ⇄ "All my sites".
 *  Callers render it only in remote mode with >1 site. */
import { Chip } from './Glass'

export type EventScope = 'site' | 'all'

export function ScopeToggle({ scope, onChange }: { scope: EventScope; onChange: (s: EventScope) => void }) {
  return (
    <span className="flex items-center gap-1.5" role="group" aria-label="Event scope">
      <Chip active={scope === 'site'} onClick={() => onChange('site')}>This site</Chip>
      <Chip active={scope === 'all'} onClick={() => onChange('all')}>All my sites</Chip>
    </span>
  )
}
