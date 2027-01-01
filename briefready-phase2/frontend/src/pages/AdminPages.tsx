import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { History, Plus, Search, Shield, UserCheck } from 'lucide-react'
import { api, fmtDateTime, numId } from '../api'
import type { ActivityLogItem, AnalyticsData, Project, Role, User, UserHistoryData } from '../types'
import { Alert, LoadingSpinner, Modal, PageHeader, StatCard, StatusBadge } from '../components/UI'

export function AdminUsersPage({ roleFilter }: { roleFilter?: Role }) {
  const [users, setUsers] = useState<User[]>([])
  const [loading, setLoading] = useState(true)
  const [query, setQuery] = useState('')
  const [error, setError] = useState('')
  const [openAdd, setOpenAdd] = useState(false)
  const [historyData, setHistoryData] = useState<UserHistoryData | null>(null)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [form, setForm] = useState({
    name: '',
    email: '',
    password: '',
    role: (roleFilter || 'Client') as Role,
    expertise: '',
    organization: '',
  })

  const load = useCallback(async () => {
    try {
      const data = await api<User[]>('/users')
      setUsers(data)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load users')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const filtered = users.filter((u) => {
    if (roleFilter && u.role !== roleFilter) return false
    if (query && !`${u.name} ${u.email} ${u.role} ${u.organization}`.toLowerCase().includes(query.toLowerCase())) return false
    return true
  })

  if (loading) return <LoadingSpinner />

  return (
    <div>
      <PageHeader
        title={roleFilter ? `${roleFilter}s` : 'User Management'}
        subtitle="Create accounts, update roles, and manage platform access."
        breadcrumbs={[{ label: 'Dashboard', to: '/dashboard' }, { label: roleFilter ? `${roleFilter}s` : 'Users' }]}
        actions={
          <button onClick={() => setOpenAdd(true)} className="btn-primary">
            <Plus className="h-4 w-4" /> Create user
          </button>
        }
      />
      {error && <div className="mb-4"><Alert kind="error">{error}</Alert></div>}

      <div className="card mb-4 p-4">
        <div className="relative">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input className="input pl-9" placeholder="Search users by name, email, or organisation..." value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
      </div>

      <div className="card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-100 bg-slate-50/70 text-xs font-semibold uppercase tracking-wide text-slate-500 dark:border-slate-800 dark:bg-slate-900/50">
              <tr>
                <th className="px-5 py-3">User</th>
                <th className="px-5 py-3">Role</th>
                <th className="px-5 py-3">Assigned Projects</th>
                <th className="px-5 py-3">Status</th>
                <th className="px-5 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filtered.map((u) => (
                <tr key={u.id}>
                  <td className="px-5 py-3.5">
                    <p className="font-semibold text-navy-900 dark:text-white">{u.name}</p>
                    <p className="text-xs text-slate-500">
                      {u.email}
                      {u.expertise ? ` · ${u.expertise}` : ''}
                      {u.organization ? ` · ${u.organization}` : ''}
                    </p>
                  </td>
                  <td className="px-5 py-3.5">
                    <select
                      className="input w-auto py-1 text-xs"
                      value={u.role}
                      onChange={async (e) => {
                        try {
                          await api(`/users/${u.numeric_id}`, { method: 'PATCH', body: { role: e.target.value } })
                          load()
                        } catch (err) {
                          setError(err instanceof Error ? err.message : 'Update failed')
                        }
                      }}
                    >
                      {['Client', 'Project Manager', 'Partner', 'Admin'].map((r) => (
                        <option key={r}>{r}</option>
                      ))}
                    </select>
                  </td>
                  <td className="px-5 py-3.5 text-xs text-slate-600 dark:text-slate-300">
                    {u.project_ids && u.project_ids.length > 0 ? u.project_ids.join(', ') : 'None'}
                    {u.role === 'Project Manager' && (
                      <div className="mt-0.5 text-[11px] text-slate-400">
                        Active workload: {u.active_projects || 0} / {u.max_workload}
                      </div>
                    )}
                  </td>
                  <td className="px-5 py-3.5">
                    <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${u.active ? 'bg-teal-50 text-teal-700 dark:bg-teal-950/60 dark:text-teal-300' : 'bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'}`}>
                      {u.active ? 'Active' : 'Inactive'}
                    </span>
                  </td>
                  <td className="px-5 py-3.5 text-right">
                    <div className="inline-flex gap-2">
                      <button
                        onClick={async () => {
                          setHistoryOpen(true)
                          setHistoryData(null)
                          try {
                            const h = await api<UserHistoryData>(`/users/${u.numeric_id}/history`)
                            setHistoryData(h)
                          } catch (err) {
                            setError(err instanceof Error ? err.message : 'Failed to load history')
                            setHistoryOpen(false)
                          }
                        }}
                        className="btn-secondary px-2.5 py-1 text-xs"
                      >
                        <History className="h-3.5 w-3.5" /> History
                      </button>
                      <button
                        onClick={async () => {
                          try {
                            await api(`/users/${u.numeric_id}`, { method: 'PATCH', body: { active: !u.active } })
                            load()
                          } catch (err) {
                            setError(err instanceof Error ? err.message : 'Toggle failed')
                          }
                        }}
                        className="btn-secondary px-3 py-1 text-xs"
                      >
                        {u.active ? 'Deactivate' : 'Activate'}
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <Modal open={historyOpen} title={`Activity History · ${historyData?.user.name || 'User'}`} onClose={() => setHistoryOpen(false)}>
        {!historyData ? (
          <LoadingSpinner label="Loading user project history..." />
        ) : historyData.projects.length === 0 ? (
          <p className="text-sm text-slate-500">No project associations recorded for this user.</p>
        ) : (
          <div className="max-h-80 space-y-2 overflow-y-auto">
            {historyData.projects.map((hp) => (
              <div key={hp.id} className="flex items-center justify-between gap-2 rounded-lg border border-slate-100 p-3 text-sm dark:border-slate-800">
                <div>
                  <Link to={`/projects/${numId(hp.id)}`} onClick={() => setHistoryOpen(false)} className="font-semibold text-brand-600 hover:underline">
                    {hp.name}
                  </Link>
                  <p className="text-xs text-slate-500">{hp.id} · {hp.relationship} · Updated {fmtDateTime(hp.updated)}</p>
                </div>
                <StatusBadge status={hp.status} />
              </div>
            ))}
          </div>
        )}
      </Modal>

      <Modal open={openAdd} title="Create User Account" onClose={() => setOpenAdd(false)}>
        <form
          className="space-y-3"
          onSubmit={async (e) => {
            e.preventDefault()
            setError('')
            try {
              await api('/users', { body: form })
              setOpenAdd(false)
              setForm({ name: '', email: '', password: '', role: roleFilter || 'Client', expertise: '', organization: '' })
              load()
            } catch (err) {
              setError(err instanceof Error ? err.message : 'Could not create user')
            }
          }}
        >
          <div>
            <label className="label">Full name *</label>
            <input className="input" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </div>
          <div>
            <label className="label">Email *</label>
            <input className="input" type="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
          </div>
          <div>
            <label className="label">Password (10+ characters) *</label>
            <input className="input" type="password" minLength={10} required value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
          </div>
          <div>
            <label className="label">Role</label>
            <select className="input" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as Role })}>
              {['Client', 'Project Manager', 'Partner', 'Admin'].map((r) => (
                <option key={r}>{r}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="label">Expertise (for PMs)</label>
            <input className="input" value={form.expertise} onChange={(e) => setForm({ ...form, expertise: e.target.value })} />
          </div>
          <div>
            <label className="label">Organisation</label>
            <input className="input" value={form.organization} onChange={(e) => setForm({ ...form, organization: e.target.value })} />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setOpenAdd(false)} className="btn-secondary">Cancel</button>
            <button className="btn-primary">Create Account</button>
          </div>
        </form>
      </Modal>
    </div>
  )
}

export function AdminAllocationPage() {
  const [projects, setProjects] = useState<Project[]>([])
  const [users, setUsers] = useState<User[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    try {
      const [ps, us] = await Promise.all([api<Project[]>('/projects'), api<User[]>('/users')])
      setProjects(ps)
      setUsers(us)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load allocation')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  if (loading) return <LoadingSpinner />
  const managers = users.filter((u) => u.role === 'Project Manager' && u.active)
  const partners = users.filter((u) => u.role === 'Partner' && u.active)

  return (
    <div>
      <PageHeader
        title="Project Allocation"
        subtitle="Check project manager capacity and assign managers or partners to submitted projects."
        breadcrumbs={[{ label: 'Dashboard', to: '/dashboard' }, { label: 'Allocation' }]}
      />
      {error && <div className="mb-4"><Alert kind="error">{error}</Alert></div>}

      <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {managers.map((m) => {
          const loadN = m.active_projects || 0
          const pct = Math.min(100, Math.round((loadN / (m.max_workload || 4)) * 100))
          return (
            <div key={m.id} className="card p-5">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-2 font-semibold text-navy-900 dark:text-white">
                  <UserCheck className="h-4 w-4 text-teal-600" /> {m.name}
                </span>
                <span className="rounded-full bg-teal-50 px-2 py-0.5 text-xs font-medium text-teal-700 dark:bg-teal-950/60 dark:text-teal-300">
                  {loadN < m.max_workload ? 'Available' : 'At Capacity'}
                </span>
              </div>
              <p className="mt-1 text-xs text-slate-500">{m.expertise || 'General delivery'}</p>
              <div className="mt-3">
                <div className="mb-1 flex justify-between text-xs text-slate-500">
                  <span>Workload</span>
                  <span>{loadN} / {m.max_workload} active</span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                  <div className="h-full rounded-full bg-brand-600" style={{ width: `${pct}%` }} />
                </div>
              </div>
            </div>
          )
        })}
      </div>

      <div className="card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-100 bg-slate-50/70 text-xs font-semibold uppercase tracking-wide text-slate-500 dark:border-slate-800 dark:bg-slate-900/50">
              <tr>
                <th className="px-5 py-3">Project</th>
                <th className="px-5 py-3">Status</th>
                <th className="px-5 py-3">Client Preference</th>
                <th className="px-5 py-3">Assign Manager</th>
                <th className="px-5 py-3">Link Partner</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {projects.map((p) => {
                const locked = ['Draft', 'Completed', 'Declined'].includes(p.status)
                return (
                  <tr key={p.id}>
                    <td className="px-5 py-3.5">
                      <Link to={`/projects/${numId(p.id)}`} className="font-semibold text-navy-900 hover:text-brand-600 dark:text-white">
                        {p.name}
                      </Link>
                      <p className="text-xs text-slate-500">{p.id} · {p.owner_name}</p>
                    </td>
                    <td className="px-5 py-3.5"><StatusBadge status={p.status} /></td>
                    <td className="px-5 py-3.5 text-xs text-slate-500">{p.pref_name || 'None'}</td>
                    <td className="px-5 py-3.5">
                      <select
                        className="input py-1.5 text-xs"
                        disabled={locked}
                        value={p.pm}
                        onChange={async (e) => {
                          setError('')
                          try {
                            await api(`/projects/${p.numeric_id}/assignment`, {
                              method: 'PUT',
                              body: { kind: 'pm', user_id: e.target.value ? Number(e.target.value) : null },
                            })
                            load()
                          } catch (err) {
                            setError(err instanceof Error ? err.message : 'Assignment failed')
                          }
                        }}
                      >
                        <option value="">Unassigned</option>
                        {managers.map((m) => (
                          <option key={m.id} value={m.id}>{m.name} ({m.active_projects || 0} active)</option>
                        ))}
                      </select>
                    </td>
                    <td className="px-5 py-3.5">
                      <select
                        className="input py-1.5 text-xs"
                        disabled={locked}
                        value={p.partner}
                        onChange={async (e) => {
                          setError('')
                          try {
                            await api(`/projects/${p.numeric_id}/assignment`, {
                              method: 'PUT',
                              body: { kind: 'partner', user_id: e.target.value ? Number(e.target.value) : null },
                            })
                            load()
                          } catch (err) {
                            setError(err instanceof Error ? err.message : 'Assignment failed')
                          }
                        }}
                      >
                        <option value="">None</option>
                        {partners.map((pt) => (
                          <option key={pt.id} value={pt.id}>{pt.name}</option>
                        ))}
                      </select>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}

export function AdminPermissionsPage() {
  const [data, setData] = useState<{
    roles: string[]
    permissions: { name: string; label: string; description: string }[]
    matrix: Record<string, string[]>
  } | null>(null)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    try {
      const res = await api<NonNullable<typeof data>>('/permissions')
      setData(res)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load permissions')
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  if (!data) return <LoadingSpinner />

  const toggle = async (role: string, perm: string) => {
    if (role === 'Admin') return
    const current = data.matrix[role] || []
    const next = current.includes(perm) ? current.filter((x) => x !== perm) : [...current, perm]
    try {
      await api(`/permissions/${encodeURIComponent(role)}`, { method: 'PUT', body: { permissions: next } })
      setData({ ...data, matrix: { ...data.matrix, [role]: next } })
      setNotice(`Updated permissions for ${role}.`)
      setTimeout(() => setNotice(''), 2500)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Update failed')
    }
  }

  return (
    <div>
      <PageHeader
        title="Role & Permissions"
        subtitle="Changes are persisted in PostgreSQL/SQLite and enforced on every backend API endpoint."
        breadcrumbs={[{ label: 'Dashboard', to: '/dashboard' }, { label: 'Permissions' }]}
      />
      {error && <div className="mb-4"><Alert kind="error">{error}</Alert></div>}
      {notice && <div className="mb-4"><Alert kind="success">{notice}</Alert></div>}

      <div className="card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-100 bg-slate-50/70 text-xs font-semibold uppercase tracking-wide text-slate-500 dark:border-slate-800 dark:bg-slate-900/50">
              <tr>
                <th className="px-5 py-3">Permission</th>
                {data.roles.map((r) => (
                  <th key={r} className="px-5 py-3 text-center">
                    <span className="inline-flex items-center gap-1">
                      {r === 'Admin' && <Shield className="h-3.5 w-3.5 text-brand-600" />}
                      {r}
                    </span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {data.permissions.map((perm) => (
                <tr key={perm.name}>
                  <td className="px-5 py-3.5">
                    <p className="font-medium text-navy-900 dark:text-white">{perm.label}</p>
                    <p className="text-xs text-slate-500">{perm.description}</p>
                  </td>
                  {data.roles.map((r) => {
                    const checked = (data.matrix[r] || []).includes(perm.name)
                    return (
                      <td key={r} className="px-5 py-3.5 text-center">
                        <input
                          type="checkbox"
                          className="h-4 w-4 accent-brand-600"
                          checked={checked}
                          disabled={r === 'Admin'}
                          onChange={() => toggle(r, perm.name)}
                        />
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}

export function AdminLogsPage() {
  const [logs, setLogs] = useState<ActivityLogItem[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    api<ActivityLogItem[]>('/logs')
      .then(setLogs)
      .finally(() => setLoading(false))
  }, [])

  if (loading) return <LoadingSpinner />
  return (
    <div>
      <PageHeader
        title="Activity Logs"
        subtitle="Audit trail of user changes, AI runs, document uploads, assignments, and workflow decisions."
        breadcrumbs={[{ label: 'Dashboard', to: '/dashboard' }, { label: 'Activity Logs' }]}
      />
      <div className="card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-100 bg-slate-50/70 text-xs font-semibold uppercase tracking-wide text-slate-500 dark:border-slate-800 dark:bg-slate-900/50">
              <tr>
                <th className="px-5 py-3">Timestamp</th>
                <th className="px-5 py-3">Actor</th>
                <th className="px-5 py-3">Action</th>
                <th className="px-5 py-3">Project</th>
                <th className="px-5 py-3">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {logs.map((l) => (
                <tr key={l.id}>
                  <td className="px-5 py-3 text-xs text-slate-500 whitespace-nowrap">{fmtDateTime(l.created)}</td>
                  <td className="px-5 py-3 font-medium text-navy-900 dark:text-white">{l.actor}</td>
                  <td className="px-5 py-3 text-slate-700 dark:text-slate-300">{l.action}</td>
                  <td className="px-5 py-3 text-xs">
                    {l.project_id ? (
                      <Link to={`/projects/${numId(l.project_id)}`} className="font-semibold text-brand-600 hover:underline">
                        {l.project_id}
                      </Link>
                    ) : (
                      '—'
                    )}
                  </td>
                  <td className="px-5 py-3 text-xs text-slate-500">{l.details}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}

export function AdminAnalyticsPage() {
  const [data, setData] = useState<AnalyticsData | null>(null)
  useEffect(() => {
    api<AnalyticsData>('/analytics').then(setData)
  }, [])
  if (!data) return <LoadingSpinner />
  return (
    <div>
      <PageHeader
        title="Reports & Analytics"
        subtitle="Real-time summary computed from your database records."
        breadcrumbs={[{ label: 'Dashboard', to: '/dashboard' }, { label: 'Analytics' }]}
      />
      <div className="mb-6 grid gap-4 sm:grid-cols-4">
        <StatCard label="Total Projects" value={data.total_projects} tone="blue" />
        <StatCard label="Total Users" value={data.total_users} hint={`${data.active_users} active`} tone="lavender" />
        <StatCard label="Approved" value={data.by_status.Approved || 0} tone="teal" />
        <StatCard label="Completed" value={data.by_status.Completed || 0} tone="teal" />
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="card p-5">
          <h2 className="mb-4 text-sm font-semibold text-navy-900 dark:text-white">Projects by Status</h2>
          <div className="space-y-2.5">
            {Object.entries(data.by_status).map(([st, n]) => {
              const pct = data.total_projects ? Math.round((n / data.total_projects) * 100) : 0
              return (
                <div key={st} className="grid grid-cols-12 items-center gap-2 text-xs">
                  <span className="col-span-5 truncate text-slate-600 dark:text-slate-300">{st}</span>
                  <div className="col-span-5 h-2 rounded-full bg-slate-100 dark:bg-slate-800">
                    <div className="h-full rounded-full bg-brand-600" style={{ width: `${pct}%` }} />
                  </div>
                  <span className="col-span-2 text-right font-semibold">{n}</span>
                </div>
              )
            })}
          </div>
        </div>
        <div className="card p-5">
          <h2 className="mb-4 text-sm font-semibold text-navy-900 dark:text-white">Projects by Category</h2>
          <div className="space-y-2.5">
            {Object.entries(data.by_category).map(([cat, n]) => {
              const pct = data.total_projects ? Math.round((n / data.total_projects) * 100) : 0
              return (
                <div key={cat} className="grid grid-cols-12 items-center gap-2 text-xs">
                  <span className="col-span-5 truncate text-slate-600 dark:text-slate-300">{cat}</span>
                  <div className="col-span-5 h-2 rounded-full bg-slate-100 dark:bg-slate-800">
                    <div className="h-full rounded-full bg-teal-500" style={{ width: `${pct}%` }} />
                  </div>
                  <span className="col-span-2 text-right font-semibold">{n}</span>
                </div>
              )
            })}
          </div>
        </div>
      </div>
    </div>
  )
}
