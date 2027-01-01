import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Bell, CheckCheck, FileText, MessageSquareMore, Sparkles, UserCheck } from 'lucide-react'
import { api, fmtDate, fmtDateTime, numId } from '../api'
import { useAuth } from '../context/AuthContext'
import type { NotificationItem, Project, User } from '../types'
import { Alert, EmptyState, LoadingSpinner, PageHeader, StatusBadge } from '../components/UI'

export function NotificationsPage() {
  const [notes, setNotes] = useState<NotificationItem[]>([])
  const [loading, setLoading] = useState(true)

  const load = async () => {
    const res = await api<NotificationItem[]>('/notifications')
    setNotes(res)
    setLoading(false)
  }
  useEffect(() => {
    load()
  }, [])

  if (loading) return <LoadingSpinner />
  return (
    <div>
      <PageHeader
        title="Notifications"
        subtitle="Stay updated on submissions, clarifications, revisions, and approvals."
        breadcrumbs={[{ label: 'Dashboard', to: '/dashboard' }, { label: 'Notifications' }]}
        actions={
          notes.some((n) => !n.is_read) ? (
            <button
              onClick={async () => {
                await api('/notifications/read-all', { method: 'POST' })
                load()
              }}
              className="btn-secondary text-xs"
            >
              <CheckCheck className="h-4 w-4" /> Mark all read
            </button>
          ) : undefined
        }
      />
      {notes.length === 0 ? (
        <EmptyState icon={<Bell className="h-6 w-6" />} title="All caught up" description="You have no notifications right now." />
      ) : (
        <div className="space-y-2.5">
          {notes.map((n) => (
            <div
              key={n.id}
              className={`card flex flex-wrap items-center justify-between gap-3 p-4 ${
                !n.is_read ? 'border-l-4 border-l-brand-600' : ''
              }`}
            >
              <div>
                <p className="text-sm font-semibold text-navy-900 dark:text-white">{n.title}</p>
                <p className="text-sm text-slate-600 dark:text-slate-300">{n.text}</p>
                <p className="mt-1 text-xs text-slate-400">{fmtDateTime(n.t)}</p>
              </div>
              <div className="flex items-center gap-2">
                {n.project_id && (
                  <Link to={`/projects/${numId(n.project_id)}`} className="btn-secondary px-3 py-1 text-xs">
                    Open {n.project_id}
                  </Link>
                )}
                {!n.is_read && (
                  <button
                    onClick={async () => {
                      await api(`/notifications/${n.id}/read`, { method: 'PATCH' })
                      load()
                    }}
                    className="btn-secondary px-2.5 py-1 text-xs"
                  >
                    Mark read
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

export function SettingsPage() {
  const { user, refreshUser, dark, toggleDark } = useAuth()
  const [name, setName] = useState(user?.name || '')
  const [org, setOrg] = useState(user?.organization || '')
  const [expertise, setExpertise] = useState(user?.expertise || '')
  const [availability, setAvailability] = useState(user?.availability || 'Available')
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)

  if (!user) return null
  return (
    <div className="max-w-2xl">
      <PageHeader
        title="Profile & Settings"
        subtitle="Manage your profile details and display preferences."
        breadcrumbs={[{ label: 'Dashboard', to: '/dashboard' }, { label: 'Settings' }]}
      />
      {msg && <div className="mb-4"><Alert kind="success">{msg}</Alert></div>}
      <form
        className="card space-y-4 p-6"
        onSubmit={async (e) => {
          e.preventDefault()
          setBusy(true)
          try {
            await api('/auth/me', { method: 'PATCH', body: { name, organization: org, expertise, availability } })
            await refreshUser()
            setMsg('Profile updated.')
          } finally {
            setBusy(false)
          }
        }}
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="label">Full name</label>
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div>
            <label className="label">Email</label>
            <input className="input opacity-70" disabled value={user.email} />
          </div>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="label">Organisation</label>
            <input className="input" value={org} onChange={(e) => setOrg(e.target.value)} />
          </div>
          <div>
            <label className="label">Availability</label>
            <select className="input" value={availability} onChange={(e) => setAvailability(e.target.value)}>
              <option>Available</option>
              <option>Busy</option>
              <option>Away</option>
            </select>
          </div>
        </div>
        <div>
          <label className="label">Expertise / focus areas</label>
          <input className="input" value={expertise} onChange={(e) => setExpertise(e.target.value)} />
        </div>
        <div className="flex items-center justify-between border-t border-slate-100 pt-4 dark:border-slate-800">
          <button type="button" onClick={toggleDark} className="btn-secondary text-xs">
            Theme: {dark ? 'Dark' : 'Light'} (switch)
          </button>
          <button disabled={busy} className="btn-primary">Save Changes</button>
        </div>
      </form>
    </div>
  )
}

export function AnalysisHubPage() {
  const [projects, setProjects] = useState<Project[]>([])
  const [loading, setLoading] = useState(true)
  useEffect(() => {
    api<Project[]>('/projects')
      .then(setProjects)
      .finally(() => setLoading(false))
  }, [])
  if (loading) return <LoadingSpinner />
  return (
    <div>
      <PageHeader
        title="AI Requirement Analysis"
        subtitle="Open any project to inspect extracted requirements, ambiguities, missing fields, and conflicts."
        breadcrumbs={[{ label: 'Dashboard', to: '/dashboard' }, { label: 'AI Analysis' }]}
      />
      {projects.length === 0 ? (
        <EmptyState icon={<Sparkles className="h-6 w-6" />} title="No projects analysed yet" description="Create a project to run requirement analysis." />
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {projects.map((p) => (
            <Link key={p.id} to={`/projects/${numId(p.id)}`} className="card p-5 transition hover:border-brand-500">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="font-semibold text-navy-900 dark:text-white">{p.name}</p>
                  <p className="text-xs text-slate-500">{p.id}</p>
                </div>
                <StatusBadge status={p.status} />
              </div>
              <p className="mt-2 line-clamp-2 text-xs text-slate-600 dark:text-slate-300">{p.ai_summary || p.desc}</p>
              <div className="mt-3 flex flex-wrap gap-2 text-[11px] font-medium">
                <span className="rounded bg-teal-50 px-2 py-0.5 text-teal-700 dark:bg-teal-950/60 dark:text-teal-300">
                  {p.metrics.confirmed} confirmed
                </span>
                <span className="rounded bg-amber-50 px-2 py-0.5 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                  {p.metrics.missing} missing · {p.metrics.ambiguous} ambiguous
                </span>
                <span className="rounded bg-rose-50 px-2 py-0.5 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300">
                  {p.metrics.conflicts} conflicts
                </span>
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  )
}

export function DocumentsHubPage() {
  const [projects, setProjects] = useState<Project[]>([])
  const [loading, setLoading] = useState(true)
  useEffect(() => {
    api<Project[]>('/projects')
      .then(setProjects)
      .finally(() => setLoading(false))
  }, [])
  if (loading) return <LoadingSpinner />
  const docs = projects.flatMap((p) => p.docs.map((d) => ({ ...d, projectId: p.id, projectNumeric: p.numeric_id, projectName: p.name })))
  return (
    <div>
      <PageHeader
        title="Project Documents"
        subtitle="All supporting documents across your authorised projects."
        breadcrumbs={[{ label: 'Dashboard', to: '/dashboard' }, { label: 'Documents' }]}
      />
      {docs.length === 0 ? (
        <EmptyState icon={<FileText className="h-6 w-6" />} title="No documents uploaded" description="Upload PDF, DOCX, or reference files inside any project." />
      ) : (
        <div className="card overflow-hidden">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-100 bg-slate-50/70 text-xs font-semibold uppercase tracking-wide text-slate-500 dark:border-slate-800 dark:bg-slate-900/50">
              <tr>
                <th className="px-5 py-3">Document</th>
                <th className="px-5 py-3">Project</th>
                <th className="px-5 py-3">Purpose</th>
                <th className="px-5 py-3">Status</th>
                <th className="px-5 py-3">Date</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {docs.map((d) => (
                <tr key={`${d.projectId}-${d.id}`}>
                  <td className="px-5 py-3 font-medium text-navy-900 dark:text-white">{d.filename}</td>
                  <td className="px-5 py-3">
                    <Link to={`/projects/${d.projectNumeric}`} className="text-brand-600 hover:underline">
                      {d.projectName}
                    </Link>
                  </td>
                  <td className="px-5 py-3 text-xs text-slate-500">{d.purpose}</td>
                  <td className="px-5 py-3 text-xs">{d.review_status}</td>
                  <td className="px-5 py-3 text-xs text-slate-500">{fmtDate(d.date)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

export function ClarificationsHubPage() {
  const [projects, setProjects] = useState<Project[]>([])
  const [loading, setLoading] = useState(true)
  useEffect(() => {
    api<Project[]>('/projects')
      .then(setProjects)
      .finally(() => setLoading(false))
  }, [])
  if (loading) return <LoadingSpinner />
  const items = projects.flatMap((p) =>
    p.items
      .filter((i) => i.q && i.state !== 'rejected')
      .map((i) => ({ ...i, projectId: p.id, projectNumeric: p.numeric_id, projectName: p.name })),
  )
  return (
    <div>
      <PageHeader
        title="Clarifications"
        subtitle="Open follow-up questions generated across your project briefs."
        breadcrumbs={[{ label: 'Dashboard', to: '/dashboard' }, { label: 'Clarifications' }]}
      />
      {items.length === 0 ? (
        <EmptyState icon={<MessageSquareMore className="h-6 w-6" />} title="No open clarifications" description="All project questions are resolved." />
      ) : (
        <div className="space-y-3">
          {items.map((item) => (
            <Link
              key={`${item.projectId}-${item.id}`}
              to={`/projects/${item.projectNumeric}`}
              className="card block p-4 transition hover:border-brand-500"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-brand-600">{item.projectName} ({item.projectId})</span>
                <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                  {item.cat} · {item.ans ? 'Answered' : 'Needs answer'}
                </span>
              </div>
              <p className="mt-1 font-medium text-navy-900 dark:text-white">{item.q}</p>
              {item.ans && <p className="mt-1 text-xs text-teal-700 dark:text-teal-300">Answer: {item.ans}</p>}
            </Link>
          ))}
        </div>
      )}
    </div>
  )
}

export function ManagersDirectoryPage() {
  const [managers, setManagers] = useState<User[]>([])
  const [loading, setLoading] = useState(true)
  useEffect(() => {
    api<User[]>('/managers')
      .then(setManagers)
      .finally(() => setLoading(false))
  }, [])
  if (loading) return <LoadingSpinner />
  return (
    <div>
      <PageHeader
        title="Assigned Managers"
        subtitle="Project managers available across the platform."
        breadcrumbs={[{ label: 'Dashboard', to: '/dashboard' }, { label: 'Managers' }]}
      />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {managers.map((m) => (
          <div key={m.id} className="card p-5">
            <div className="flex items-center gap-2 font-semibold text-navy-900 dark:text-white">
              <UserCheck className="h-4 w-4 text-teal-600" /> {m.name}
            </div>
            <p className="mt-1 text-xs text-slate-500">{m.expertise || 'General delivery'}</p>
            <p className="mt-2 text-xs text-slate-600 dark:text-slate-300">
              {m.availability} · {m.active_projects || 0} / {m.max_workload} active projects
            </p>
          </div>
        ))}
      </div>
    </div>
  )
}
