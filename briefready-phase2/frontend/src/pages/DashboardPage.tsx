import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  FilePlus2,
  FolderKanban,
  Handshake,
  Sparkles,
  UserCheck,
  Users,
} from 'lucide-react'
import { api, fmtDate, numId } from '../api'
import { useAuth } from '../context/AuthContext'
import type { AnalyticsData, Project } from '../types'
import { EmptyState, LoadingSpinner, PageHeader, StatCard, StatusBadge } from '../components/UI'

export function DashboardPage() {
  const { user, can } = useAuth()
  const [projects, setProjects] = useState<Project[]>([])
  const [analytics, setAnalytics] = useState<AnalyticsData | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let active = true
    const load = async () => {
      try {
        const [ps, an] = await Promise.all([
          api<Project[]>('/projects'),
          user?.role === 'Admin' ? api<AnalyticsData>('/analytics') : Promise.resolve(null),
        ])
        if (active) {
          setProjects(ps)
          setAnalytics(an)
        }
      } finally {
        if (active) setLoading(false)
      }
    }
    load()
    return () => {
      active = false
    }
  }, [user?.role])

  if (loading || !user) return <LoadingSpinner label="Loading workspace..." />

  const count = (status: string) => projects.filter((p) => p.status === status).length
  const totalOpenQuestions = projects.reduce((sum, p) => sum + p.metrics.missing + p.metrics.ambiguous + p.metrics.conflicts, 0)

  const subtitleMap = {
    Admin: 'Platform-wide governance, user accounts, allocations, and workflow telemetry.',
    Client: 'Create structured project briefs, resolve AI clarifications, and track manager reviews.',
    'Project Manager': 'Review incoming briefs, evaluate supporting documents, and guide execution.',
    Partner: 'Collaborate on linked projects, monitor briefs, and track deliverables.',
  }

  return (
    <div>
      <PageHeader
        title={`${user.role === 'Admin' ? 'Admin' : user.name} overview`}
        subtitle={subtitleMap[user.role]}
        actions={
          can('create') ? (
            <Link to="/projects/new" className="btn-primary">
              <FilePlus2 className="h-4 w-4" />
              {user.role === 'Partner' ? 'Submit project' : 'Create new project'}
            </Link>
          ) : user.role === 'Project Manager' ? (
            <Link to="/projects?status=Under+Project+Manager+Review" className="btn-primary">
              <ClipboardCheck className="h-4 w-4" />
              Review requests
            </Link>
          ) : undefined
        }
      />

      {/* Role-specific KPI grid */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Total Projects"
          value={analytics ? analytics.total_projects : projects.length}
          hint={user.role === 'Admin' ? `${count('Draft')} draft(s)` : 'Visible in your workspace'}
          icon={<FolderKanban className="h-4 w-4" />}
          tone="blue"
        />
        {user.role === 'Admin' && analytics ? (
          <>
            <StatCard
              label="Total Users"
              value={analytics.total_users}
              hint={`${analytics.by_role.Client || 0} clients · ${analytics.by_role.Partner || 0} partners`}
              icon={<Users className="h-4 w-4" />}
              tone="lavender"
            />
            <StatCard
              label="Under Review"
              value={(analytics.by_status['Under Project Manager Review'] || 0) + (analytics.by_status['Ready for Review'] || 0)}
              hint={`${analytics.by_status['Ready for Review'] || 0} awaiting assignment`}
              icon={<Clock className="h-4 w-4" />}
              tone="amber"
            />
            <StatCard
              label="Approved & Active"
              value={(analytics.by_status.Approved || 0) + (analytics.by_status['In Progress'] || 0) + (analytics.by_status.Completed || 0)}
              hint={`${analytics.by_status['Revision Requested'] || 0} revision request(s)`}
              icon={<CheckCircle2 className="h-4 w-4" />}
              tone="teal"
            />
          </>
        ) : user.role === 'Project Manager' ? (
          <>
            <StatCard
              label="Pending Review"
              value={count('Under Project Manager Review')}
              hint="Awaiting your decision"
              icon={<ClipboardCheck className="h-4 w-4" />}
              tone="amber"
            />
            <StatCard
              label="Revision Requested"
              value={count('Revision Requested')}
              hint="Waiting on client updates"
              icon={<AlertTriangle className="h-4 w-4" />}
              tone="rose"
            />
            <StatCard
              label="Approved / Active"
              value={count('Approved') + count('In Progress') + count('Completed')}
              hint={`${count('Completed')} completed`}
              icon={<CheckCircle2 className="h-4 w-4" />}
              tone="teal"
            />
          </>
        ) : (
          <>
            <StatCard
              label="Open Clarifications"
              value={totalOpenQuestions}
              hint="Missing, ambiguous, or conflicts"
              icon={<Sparkles className="h-4 w-4" />}
              tone="amber"
            />
            <StatCard
              label="In Review"
              value={count('Ready for Review') + count('Under Project Manager Review')}
              hint="With platform or PM"
              icon={<Clock className="h-4 w-4" />}
              tone="lavender"
            />
            <StatCard
              label="Approved / Active"
              value={count('Approved') + count('In Progress') + count('Completed')}
              hint={`${count('Revision Requested')} need revision`}
              icon={<CheckCircle2 className="h-4 w-4" />}
              tone="teal"
            />
          </>
        )}
      </div>

      {/* Admin breakdown chart & role quick panel */}
      {user.role === 'Admin' && analytics && (
        <div className="mt-6 grid gap-6 lg:grid-cols-3">
          <div className="card p-5 lg:col-span-2">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-navy-900 dark:text-white">Projects by Workflow Stage</h2>
              <Link to="/admin/analytics" className="text-xs font-medium text-brand-600 hover:underline dark:text-blue-400">
                View full report →
              </Link>
            </div>
            <div className="space-y-2.5">
              {Object.entries(analytics.by_status)
                .filter(([, n]) => n > 0)
                .concat(Object.values(analytics.by_status).every((n) => n === 0) ? [['Draft', 0]] : [])
                .map(([status, n]) => {
                  const pct = analytics.total_projects ? Math.round((n / analytics.total_projects) * 100) : 0
                  return (
                    <div key={status} className="grid grid-cols-12 items-center gap-3 text-xs">
                      <span className="col-span-5 truncate font-medium text-slate-600 dark:text-slate-300">
                        {status}
                      </span>
                      <div className="col-span-5 h-2.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-brand-500 to-teal-500 transition-all"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <span className="col-span-2 text-right font-semibold text-navy-900 dark:text-white">
                        {n} ({pct}%)
                      </span>
                    </div>
                  )
                })}
            </div>
          </div>

          <div className="card p-5">
            <h2 className="mb-4 text-sm font-semibold text-navy-900 dark:text-white">Accounts by Role</h2>
            <div className="space-y-3">
              {[
                { role: 'Client', icon: <Users className="h-4 w-4" /> },
                { role: 'Project Manager', icon: <UserCheck className="h-4 w-4" /> },
                { role: 'Partner', icon: <Handshake className="h-4 w-4" /> },
                { role: 'Admin', icon: <ShieldIcon /> },
              ].map(({ role, icon }) => (
                <div
                  key={role}
                  className="flex items-center justify-between rounded-lg border border-slate-100 px-3 py-2.5 dark:border-slate-800"
                >
                  <span className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-200">
                    <span className="text-brand-600 dark:text-blue-400">{icon}</span>
                    {role}
                  </span>
                  <span className="rounded-full bg-lavender-100 px-2.5 py-0.5 text-xs font-bold text-navy-900 dark:bg-navy-800 dark:text-white">
                    {analytics.by_role[role] || 0}
                  </span>
                </div>
              ))}
            </div>
            <div className="mt-4 flex flex-col gap-2">
              <Link to="/admin/allocation" className="btn-secondary w-full text-xs">
                Manage Project Allocation
              </Link>
              <Link to="/admin/users" className="btn-secondary w-full text-xs">
                Manage Users & Roles
              </Link>
            </div>
          </div>
        </div>
      )}

      {/* Recent projects table */}
      <div className="mt-6">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-base font-semibold text-navy-900 dark:text-white">Recent Projects</h2>
          <Link to="/projects" className="inline-flex items-center gap-1 text-xs font-medium text-brand-600 hover:underline dark:text-blue-400">
            View all <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
        {projects.length === 0 ? (
          <EmptyState
            icon={<FolderKanban className="h-6 w-6" />}
            title="No projects yet"
            description={
              can('create')
                ? 'Start by creating a project brief. BriefReady will extract requirements and flag missing details.'
                : 'Assigned projects will appear here once submitted and routed.'
            }
            action={
              can('create') ? (
                <Link to="/projects/new" className="btn-primary">
                  <FilePlus2 className="h-4 w-4" /> Create first project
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
                    <th className="px-5 py-3">Manager</th>
                    <th className="px-5 py-3">Requirements</th>
                    <th className="px-5 py-3">Updated</th>
                    <th className="px-5 py-3">Status</th>
                    <th className="px-5 py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {projects.slice(0, 6).map((p) => (
                    <tr key={p.id} className="transition hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="px-5 py-3.5">
                        <Link
                          to={`/projects/${numId(p.id)}`}
                          className="font-semibold text-navy-900 hover:text-brand-600 dark:text-white dark:hover:text-blue-400"
                        >
                          {p.name}
                        </Link>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          {p.id} · {p.cat || 'General'} · Owner: {p.owner_name}
                        </p>
                      </td>
                      <td className="px-5 py-3.5 text-slate-600 dark:text-slate-300">
                        {p.pm_name || <span className="text-xs italic text-slate-400">Unassigned</span>}
                      </td>
                      <td className="px-5 py-3.5">
                        <div className="flex items-center gap-2">
                          <div className="h-1.5 w-20 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                            <div
                              className="h-full rounded-full bg-teal-500"
                              style={{ width: `${p.metrics.completion_pct}%` }}
                            />
                          </div>
                          <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                            {p.metrics.confirmed}/{p.metrics.total_items}
                          </span>
                        </div>
                      </td>
                      <td className="px-5 py-3.5 text-xs text-slate-500 dark:text-slate-400">{fmtDate(p.updated)}</td>
                      <td className="px-5 py-3.5">
                        <StatusBadge status={p.status} />
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        <Link
                          to={`/projects/${numId(p.id)}`}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-brand-600 hover:underline dark:text-blue-400"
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
    </div>
  )
}

function ShieldIcon() {
  return (
    <svg className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" d="M12 3l8 4v5c0 5-3.5 9-8 10-4.5-1-8-5-8-10V7l8-4z" />
    </svg>
  )
}
