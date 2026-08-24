/** Access — user management (admin) + push notification status. */
import { useEffect, useState } from 'react'
import { frigate } from '../lib/frigate'
import { useFrigateAuth } from '../lib/auth'
import { Spinner, EmptyState, Field, Button, SecondaryButton } from '../components/Glass'

export default function Access() {
  const { role, user: me } = useFrigateAuth()
  const [users, setUsers] = useState<{ username: string; role: string }[]>([])
  const [loading, setLoading] = useState(true)
  const [newUser, setNewUser] = useState('')
  const [newPass, setNewPass] = useState('')
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)

  const isAdmin = role === 'admin'

  async function reload() {
    setLoading(true)
    setUsers(await frigate.users())
    setLoading(false)
  }
  useEffect(() => { reload() }, [])

  async function addUser() {
    setMsg(null)
    try {
      await frigate.createUser(newUser, newPass, 'viewer')
      setMsg({ ok: true, text: `Created ${newUser}` })
      setNewUser(''); setNewPass('')
      reload()
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error && e.message.includes('401') ? 'Admin role required' : 'Create failed' })
    }
  }

  async function remove(username: string) {
    if (username === me) return
    try { await frigate.deleteUser(username); reload() } catch { /* surfaced by list refresh */ }
  }

  return (
    <div className="flex h-full min-h-0 flex-col gap-2.5 overflow-y-auto pr-0.5">
      <section className="glass-panel rounded-[var(--r-sheet)] p-3.5">
        <p className="mb-2 text-[13px] font-semibold">Users</p>
        {loading ? <Spinner /> : (
          <ul className="divide-y divide-black/5">
            {users.map((u) => (
              <li key={u.username} className="flex items-center gap-3 py-2">
                <span className="text-[13px]">{u.username}{u.username === me ? ' (you)' : ''}</span>
                <span className="glass-chip px-1.5 py-0.5 text-[10px]">{u.role}</span>
                <div className="flex-1" />
                {isAdmin && u.username !== me && u.username !== 'admin' && (
                  <SecondaryButton onClick={() => remove(u.username)}>Remove</SecondaryButton>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      {isAdmin && (
        <section className="glass-panel rounded-[var(--r-sheet)] p-3.5">
          <p className="mb-2 text-[13px] font-semibold">Add viewer</p>
          <div className="flex flex-wrap gap-2">
            <Field placeholder="username" value={newUser} onChange={(e) => setNewUser(e.target.value)} />
            <Field type="password" placeholder="password (min 12 chars)" value={newPass} onChange={(e) => setNewPass(e.target.value)} />
            <Button onClick={addUser} disabled={!newUser || !newPass}>Create</Button>
          </div>
          {msg && <p className={`mt-2 text-[12px] ${msg.ok ? 'text-[var(--success)]' : 'text-[var(--danger)]'}`}>{msg.text}</p>}
        </section>
      )}

      {!isAdmin && <EmptyState title="Viewer account" hint="Only admins can manage users." />}
    </div>
  )
}
