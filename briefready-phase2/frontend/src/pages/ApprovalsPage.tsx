import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { CheckCircle2, ClipboardCheck, RotateCcw, XCircle } from 'lucide-react'
import { api, fmtDateTime } from '../api'
import { useToast } from '../components/Toast'
import type { ApprovalEntry } from '../types'
import { Alert, EmptyState, PageHeader, SkeletonRows, StatusBadge } from '../components/UI'

interface ApprovalProject {
  project_id: string
  numeric_id: number
  name: string
  owner_name: string
  pm_name: string
  status: string
  feedback: string
  submitted: string
  updated: string
  can_decide: boolean
}

export function ApprovalsPage() {
  const { push } = useToast()
  const [projects, setProjects] = useState<ApprovalProject[]>([])
  const [history, setHistory] = useState<ApprovalEntry[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    try {
      const res = await api<{ projects: ApprovalProject[]; history: ApprovalEntry[] }>('/approvals')
      setProjects(res.projects)
      setHistory(res.history)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load approvals')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const pending = projects.filter((p) => p.status === 'Under Project Manager Review' || p.status === 'Ready for Review')
  const decided = projects.filter((p) => ['Approved', 'Declined', 'Revision Requested'].includes(p.status))

  if (loading) return <SkeletonRows rows={5} />

  return (
    <div>
      <PageHeader
        title="Approval Dashboard"
        subtitle="Track pending review decisions, approved briefs, declined items, and full reviewer history."
        breadcrumbs={[{ label: 'Dashboard', to: '/dashboard' }, { label: 'Approvals' }]}
      />
      {error && <div className="mb-4"><Alert kind="error">{error}</Alert></div>}

      <div className="mb-6">
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-slate-500">
          Pending Approvals ({pending.length})
        </h2>
        {pending.length === 0 ? (
          <EmptyState
            icon={<ClipboardCheck className="h-6 w-6" />}
            title="No pending approvals"
            description="Submitted briefs waiting for assignment or Project Manager review will appear here."
          />
        ) : (
          <div className="space-y-3">
            {pending.map((p) => (
              <div key={p.project_id} className="card flex flex-wrap items-center justify-between gap-3 p-4">
                <div>
                  <Link to={`/projects/${p.numeric_id}`} className="font-semibold text-navy-900 hover:text-brand-600 dark:text-white">
                    {p.name}
                  </Link>
                  <p className="text-xs text-slate-500">
                    {p.project_id} · Owner: {p.owner_name} · Manager: {p.pm_name || 'Unassigned'}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge status={p.status} />
                  {p.can_decide ? (
                    <button
                      onClick={async () => {
                        try {
                          await api(`/projects/${p.numeric_id}/accept`, { body: {} })
                          push(`${p.name} approved.`, 'success')
                          load()
                        } catch (err) {
                          push(err instanceof Error ? err.message : 'Approval failed', 'error')
                        }
                      }}
                      className="btn-teal px-3 py-1 text-xs"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" /> Approve
                    </button>
                  ) : null}
                  <Link to={`/projects/${p.numeric_id}`} className="btn-secondary px-3 py-1 text-xs">
                    Review Brief
                  </Link>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="mb-6">
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-slate-500">
          Decided Briefs ({decided.length})
        </h2>
        <div className="grid gap-3 sm:grid-cols-2">
          {decided.map((p) => (
            <Link key={p.project_id} to={`/projects/${p.numeric_id}`} className="card p-4 transition hover:border-brand-500">
              <div className="flex items-start justify-between gap-2">
                <p className="font-semibold text-navy-900 dark:text-white">{p.name}</p>
                <StatusBadge status={p.status} />
              </div>
              {p.feedback && <p className="mt-2 text-xs text-slate-600 dark:text-slate-300">{p.feedback}</p>}
            </Link>
          ))}
        </div>
      </div>

      <div>
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-slate-500">
          Approval & Review Audit History ({history.length})
        </h2>
        <div className="card divide-y divide-slate-100 overflow-hidden dark:divide-slate-800">
          {history.length === 0 ? (
            <p className="p-6 text-center text-sm text-slate-500">No review decisions recorded yet.</p>
          ) : (
            history.map((h) => {
              const Icon = h.action === 'accept' ? CheckCircle2 : h.action === 'decline' ? XCircle : RotateCcw
              return (
                <div key={h.id} className="flex flex-wrap items-center justify-between gap-2 p-4 text-sm">
                  <div className="flex items-start gap-2.5">
                    <Icon className={`mt-0.5 h-4 w-4 ${h.action === 'accept' ? 'text-teal-600' : h.action === 'decline' ? 'text-rose-600' : 'text-amber-600'}`} />
                    <div>
                      <span className="font-semibold text-navy-900 dark:text-white">{h.project_name}</span>{' '}
                      <span className="text-slate-500">({h.action} by {h.reviewer})</span>
                      {h.reason && <p className="text-xs text-slate-500">{h.reason}</p>}
                    </div>
                  </div>
                  <span className="text-xs text-slate-400">{fmtDateTime(h.created)}</span>
                </div>
              )
            })
          )}
        </div>
      </div>
    </div>
  )
}
