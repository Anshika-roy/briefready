import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowRight, FilePlus2, FolderKanban, Search } from 'lucide-react'
import { api, fmtDate, numId } from '../api'
import { useAuth } from '../context/AuthContext'
import { ALL_STATUSES, type Project } from '../types'
import { EmptyState, LoadingSpinner, PageHeader, StatusBadge } from '../components/UI'

export function ProjectsPage() {
  const { user, can } = useAuth()
  const [params, setParams] = useSearchParams()
  const [projects, setProjects] = useState<Project[]>([])
  const [loading, setLoading] = useState(true)
  const [query, setQuery] = useState('')
  const statusFilter = params.get('status') || ''

  useEffect(() => {
    let active = true
    setLoading(true)
    const qs = new URLSearchParams()
    if (statusFilter) qs.set('status', statusFilter)
    if (query.trim()) qs.set('q', query.trim())
    api<Project[]>(`/projects${qs.toString() ? `?${qs.toString()}` : ''}`)
      .then((res) => {
        if (active) setProjects(res)
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [statusFilter, query])

  const title =
    user?.role === 'Admin'
      ? 'Project Management'
      : user?.role === 'Project Manager'
        ? statusFilter || 'Assigned Projects'
        : 'My Projects'

  return (
    <div>
      <PageHeader
        title={title}
        subtitle="Track requirements progress, manager assignments, and review status."
        breadcrumbs={[{ label: 'Dashboard', to: '/dashboard' }, { label: 'Projects' }]}
        actions={
          can('create') ? (
            <Link to="/projects/new" className="btn-primary">
              <FilePlus2 className="h-4 w-4" /> Create project
            </Link>
          ) : undefined
        }
      />

      <div className="card mb-5 flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            className="input pl-9"
            placeholder="Search by project name, ID, category, or description..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <select
          className="input sm:w-64"
          value={statusFilter}
          onChange={(e) => {
            const val = e.target.value
            if (val) setParams({ status: val })
            else setParams({})
          }}
        >
          <option value="">All statuses</option>
          {ALL_STATUSES.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
      </div>

      {loading ? (
        <LoadingSpinner label="Loading projects..." />
      ) : projects.length === 0 ? (
        <EmptyState
          icon={<FolderKanban className="h-6 w-6" />}
          title="No matching projects"
          description={
            statusFilter || query
              ? 'Try clearing your search or status filter.'
              : 'Create your first project to start structured requirement analysis.'
          }
          action={
            statusFilter || query ? (
              <button
                onClick={() => {
                  setQuery('')
                  setParams({})
                }}
                className="btn-secondary"
              >
                Clear filters
              </button>
            ) : can('create') ? (
              <Link to="/projects/new" className="btn-primary">
                <FilePlus2 className="h-4 w-4" /> Create project
              </Link>
            ) : undefined
          }
        />
      ) : (
        <div className="card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-100 bg-slate-50/70 text-xs font-semibold uppercase tracking-wide text-slate-500 dark:border-slate-800 dark:bg-slate-900/50 dark:text-slate-400">
                <tr>
                  <th className="px-5 py-3">Project</th>
                  <th className="px-5 py-3">Client / Owner</th>
                  <th className="px-5 py-3">Assigned Manager</th>
                  <th className="px-5 py-3">Requirements</th>
                  <th className="px-5 py-3">Submitted / Due</th>
                  <th className="px-5 py-3">Status</th>
                  <th className="px-5 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {projects.map((p) => (
                  <tr key={p.id} className="transition hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="px-5 py-3.5">
                      <Link
                        to={`/projects/${numId(p.id)}`}
                        className="font-semibold text-navy-900 hover:text-brand-600 dark:text-white dark:hover:text-blue-400"
                      >
                        {p.name}
                      </Link>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {p.id} · {p.cat || 'General'} · Created {fmtDate(p.created)}
                      </p>
                    </td>
                    <td className="px-5 py-3.5 text-slate-700 dark:text-slate-300">{p.owner_name}</td>
                    <td className="px-5 py-3.5 text-slate-600 dark:text-slate-300">
                      {p.pm_name || <span className="text-xs italic text-slate-400">Unassigned</span>}
                    </td>
                    <td className="px-5 py-3.5">
                      <div className="flex items-center gap-2">
                        <div className="h-1.5 w-16 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                          <div className="h-full rounded-full bg-teal-500" style={{ width: `${p.metrics.completion_pct}%` }} />
                        </div>
                        <span className="text-xs text-slate-600 dark:text-slate-300">
                          {p.metrics.confirmed}/{p.metrics.total_items}
                        </span>
                      </div>
                      {p.metrics.missing + p.metrics.ambiguous + p.metrics.conflicts > 0 && (
                        <p className="mt-0.5 text-[11px] text-amber-700 dark:text-amber-300">
                          {p.metrics.missing} missing · {p.metrics.ambiguous} ambiguous · {p.metrics.conflicts} conflict
                        </p>
                      )}
                    </td>
                    <td className="px-5 py-3.5 text-xs text-slate-500 dark:text-slate-400">
                      <div>Sub: {p.submitted ? fmtDate(p.submitted) : 'Not yet'}</div>
                      <div>Due: {p.date || '—'}</div>
                    </td>
                    <td className="px-5 py-3.5">
                      <StatusBadge status={p.status} />
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      <Link
                        to={`/projects/${numId(p.id)}`}
                        className="btn-secondary px-3 py-1.5 text-xs"
                      >
                        Open <ArrowRight className="h-3.5 w-3.5" />
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  )
}
