import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Briefcase, Search } from 'lucide-react'
import { api, fmtDate } from '../api'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../components/Toast'
import type { CrossProjectDeliverable } from '../types'
import { Alert, EmptyState, PageHeader, SkeletonRows, StatusBadge } from '../components/UI'

export function DeliverablesPage() {
  const { user } = useAuth()
  const { push } = useToast()
  const [items, setItems] = useState<CrossProjectDeliverable[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [query, setQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [page, setPage] = useState(0)
  const PAGE_SIZE = 20

  const load = async () => {
    setLoading(true)
    setError('')
    try {
      const qs = new URLSearchParams()
      if (statusFilter) qs.set('status', statusFilter)
      if (query.trim()) qs.set('q', query.trim())
      qs.set('limit', String(PAGE_SIZE))
      qs.set('offset', String(page * PAGE_SIZE))
      const res = await api<CrossProjectDeliverable[]>(`/deliverables?${qs.toString()}`)
      setItems(res)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load deliverables')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statusFilter, query, page])

  const canUpdate = user?.role === 'Admin' || user?.role === 'Project Manager' || user?.role === 'Partner'

  return (
    <div>
      <PageHeader
        title="Deliverables Dashboard"
        subtitle="Track milestones and deliverable status across all your authorised projects."
        breadcrumbs={[{ label: 'Dashboard', to: '/dashboard' }, { label: 'Deliverables' }]}
      />
      {error && <div className="mb-4"><Alert kind="error">{error}</Alert></div>}

      <div className="card mb-5 flex flex-col gap-3 p-4 sm:flex-row">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            className="input pl-9"
            placeholder="Search deliverable title or project..."
            value={query}
            onChange={(e) => {
              setPage(0)
              setQuery(e.target.value)
            }}
          />
        </div>
        <select
          className="input sm:w-52"
          value={statusFilter}
          onChange={(e) => {
            setPage(0)
            setStatusFilter(e.target.value)
          }}
        >
          <option value="">All statuses</option>
          <option>Pending</option>
          <option>In Progress</option>
          <option>In Review</option>
          <option>Completed</option>
        </select>
      </div>

      {loading ? (
        <SkeletonRows rows={5} />
      ) : items.length === 0 ? (
        <EmptyState
          icon={<Briefcase className="h-6 w-6" />}
          title="No deliverables found"
          description="Deliverables created inside your projects will appear here for cross-project tracking."
        />
      ) : (
        <div className="card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-100 bg-slate-50/70 text-xs font-semibold uppercase tracking-wide text-slate-500 dark:border-slate-800 dark:bg-slate-900/50">
                <tr>
                  <th className="px-5 py-3">Deliverable</th>
                  <th className="px-5 py-3">Project</th>
                  <th className="px-5 py-3">Partner</th>
                  <th className="px-5 py-3">Due Date</th>
                  <th className="px-5 py-3">Project Status</th>
                  <th className="px-5 py-3">Deliverable Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {items.map((dl) => (
                  <tr key={`${dl.project_id}-${dl.id}`}>
                    <td className="px-5 py-3.5">
                      <p className="font-semibold text-navy-900 dark:text-white">{dl.title}</p>
                      <p className="text-xs text-slate-500">{dl.description || '—'}</p>
                    </td>
                    <td className="px-5 py-3.5">
                      <Link to={`/projects/${dl.project_numeric_id}`} className="font-medium text-brand-600 hover:underline">
                        {dl.project_name}
                      </Link>
                      <p className="text-xs text-slate-400">{dl.project_id}</p>
                    </td>
                    <td className="px-5 py-3.5 text-xs text-slate-600 dark:text-slate-300">{dl.partner_name || '—'}</td>
                    <td className="px-5 py-3.5 text-xs text-slate-500">{dl.due_date || fmtDate(dl.updated)}</td>
                    <td className="px-5 py-3.5"><StatusBadge status={dl.project_status} /></td>
                    <td className="px-5 py-3.5">
                      <select
                        className="input w-auto py-1 text-xs"
                        disabled={!canUpdate || ['Completed', 'Declined'].includes(dl.project_status)}
                        value={dl.status}
                        onChange={async (e) => {
                          try {
                            await api(`/projects/${dl.project_numeric_id}/deliverables/${dl.id}`, {
                              method: 'PATCH',
                              body: { status: e.target.value },
                            })
                            push('Deliverable status updated.', 'success')
                            load()
                          } catch (err) {
                            push(err instanceof Error ? err.message : 'Update failed', 'error')
                          }
                        }}
                      >
                        <option>Pending</option>
                        <option>In Progress</option>
                        <option>In Review</option>
                        <option>Completed</option>
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex items-center justify-between border-t border-slate-100 px-5 py-3 text-xs text-slate-500 dark:border-slate-800">
            <span>Page {page + 1}</span>
            <div className="flex gap-2">
              <button className="btn-secondary px-3 py-1 text-xs" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>Previous</button>
              <button className="btn-secondary px-3 py-1 text-xs" disabled={items.length < PAGE_SIZE} onClick={() => setPage((p) => p + 1)}>Next</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
