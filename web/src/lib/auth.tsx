/** Frigate auth provider — cookie session, profile probe, login/logout. */
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { frigate } from './frigate'
import { setUnauthorizedHandler } from './api'

interface AuthCtx {
  authed: boolean
  loading: boolean
  user?: string
  role?: string
  firstTimeSetup: boolean
  login: (user: string, password: string) => Promise<void>
  logout: () => Promise<void>
}

const Ctx = createContext<AuthCtx>({
  authed: false,
  loading: true,
  firstTimeSetup: false,
  login: async () => {},
  logout: async () => {},
})

export function AuthProvider({ children }: { children: ReactNode }) {
  const [authed, setAuthed] = useState(false)
  const [loading, setLoading] = useState(true)
  const [user, setUser] = useState<string | undefined>()
  const [role, setRole] = useState<string | undefined>()
  const [firstTimeSetup, setFirstTimeSetup] = useState(false)

  useEffect(() => {
    setUnauthorizedHandler(() => { setAuthed(false) })
    ;(async () => {
      try {
        const ftl = await frigate.firstTimeLogin()
        if (ftl.admin_first_time_login) {
          setFirstTimeSetup(true)
          setLoading(false)
          return
        }
        const p = await frigate.profile()
        // Internal listener (port 5000/15000) reports username "anonymous" with
        // admin role by design — nginx trusts the LAN there. External :8971
        // returns the real JWT identity. Either way a 200 means "can see the
        // system", which is what our auth gate cares about.
        setUser(p.username ?? p.user)
        setRole(p.role)
        setAuthed(true)
      } catch {
        setAuthed(false)
      } finally {
        setLoading(false)
      }
    })()
  }, [])

  async function login(u: string, password: string) {
    await frigate.login(u, password)
    const p = await frigate.profile()
    setUser(p.user)
    setRole(p.role)
    setAuthed(Boolean(p.user))
  }

  async function logout() {
    try { await frigate.logout() } catch { /* best-effort */ }
    setAuthed(false)
    setUser(undefined)
  }

  return (
    <Ctx.Provider value={{ authed, loading, user, role, firstTimeSetup, login, logout }}>
      {children}
    </Ctx.Provider>
  )
}

// eslint-disable-next-line react-refresh/only-export-components
export function useFrigateAuth() { return useContext(Ctx) }
