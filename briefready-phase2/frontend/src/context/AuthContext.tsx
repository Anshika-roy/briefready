import { createContext, useCallback, useContext, useEffect, useState } from 'react'
import { api, getToken, setToken } from '../api'
import type { User } from '../types'

interface AuthContextValue {
  user: User | null
  permissions: string[]
  loading: boolean
  dark: boolean
  toggleDark: () => void
  can: (perm: string) => boolean
  login: (email: string, password: string) => Promise<void>
  register: (name: string, email: string, password: string, organization: string) => Promise<void>
  logout: () => void
  refreshUser: () => Promise<void>
}

const AuthContext = createContext<AuthContextValue | null>(null)

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [permissions, setPermissions] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [dark, setDark] = useState(() => localStorage.getItem('briefready_theme') === 'dark')

  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark)
    localStorage.setItem('briefready_theme', dark ? 'dark' : 'light')
  }, [dark])

  const refreshUser = useCallback(async () => {
    if (!getToken()) {
      setUser(null)
      setPermissions([])
      setLoading(false)
      return
    }
    try {
      const res = await api<{ user: User; permissions: string[] }>('/auth/me')
      setUser(res.user)
      setPermissions(res.permissions)
    } catch {
      setToken('')
      setUser(null)
      setPermissions([])
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    refreshUser()
  }, [refreshUser])

  const login = async (email: string, password: string) => {
    const res = await api<{ token: string; user: User; permissions: string[] }>('/auth/login', {
      body: { email, password },
    })
    setToken(res.token)
    setUser(res.user)
    setPermissions(res.permissions)
  }

  const register = async (name: string, email: string, password: string, organization: string) => {
    const res = await api<{ token: string; user: User; permissions: string[] }>('/auth/register', {
      body: { name, email, password, organization },
    })
    setToken(res.token)
    setUser(res.user)
    setPermissions(res.permissions)
  }

  const logout = () => {
    setToken('')
    setUser(null)
    setPermissions([])
  }

  const can = (perm: string) => !!user && (user.role === 'Admin' || permissions.includes(perm))

  return (
    <AuthContext.Provider
      value={{
        user,
        permissions,
        loading,
        dark,
        toggleDark: () => setDark((d) => !d),
        can,
        login,
        register,
        logout,
        refreshUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider')
  return ctx
}
