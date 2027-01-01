import { useCallback, useEffect, useState } from 'react'
import {
  CheckCircle2,
  ExternalLink,
  GitBranch,
  GitCompare,
  History,
  Link2,
  Plus,
  RefreshCw,
  RotateCcw,
  Trash2,
  UserCheck,
} from 'lucide-react'
import { api, fmtDateTime } from '../api'
import { useAuth } from '../context/AuthContext'
import { useToast } from './Toast'
import type {
  AssignmentEntry,
  ExternalIssueLinkItem,
  IntegrationStatusData,
  Project,
  User,
  VersionCompare,
  VersionSummary,
} from '../types'
import { Alert, LoadingSpinner, Modal } from './UI'

export function EditProjectModal({
  open,
  project,
  onClose,
  onSaved,
}: {
  open: boolean
  project: Project
  onClose: () => void
  onSaved: () => Promise<void>
}) {
  const { push } = useToast()
  const [form, setForm] = useState({
    name: project.name,
    cat: project.cat,
    desc: project.desc,
    obj: project.obj,
    aud: project.aud,
    deliv: project.deliv,
    date: project.date,
    budget: project.budget,
    links: project.links,
    notes: project.notes,
  })
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (open) {
      setForm({
        name: project.name,
        cat: project.cat,
        desc: project.desc,
        obj: project.obj,
        aud: project.aud,
        deliv: project.deliv,
        date: project.date,
        budget: project.budget,
        links: project.links,
        notes: project.notes,
      })
      setError('')
    }
  }, [open, project])

  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!form.name.trim() || !form.desc.trim()) {
      setError('Project name and description are required.')
      return
    }
    setBusy(true)
    setError('')
    try {
      await api(`/projects/${project.numeric_id}`, { method: 'PATCH', body: form })
      push('Project details saved as a new brief version.', 'success')
      await onSaved()
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal open={open} title="Edit Project Details" onClose={onClose}>
      {error && <div className="mb-3"><Alert kind="error">{error}</Alert></div>}
      <form onSubmit={save} className="max-h-[70vh] space-y-3 overflow-y-auto pr-1">
        <div>
          <label className="label">Project name *</label>
          <input className="input" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="label">Category</label>
            <input className="input" value={form.cat} onChange={(e) => setForm({ ...form, cat: e.target.value })} />
          </div>
          <div>
            <label className="label">Target date</label>
            <input className="input" type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} />
          </div>
        </div>
        <div>
          <label className="label">Description *</label>
          <textarea className="input" rows={3} required value={form.desc} onChange={(e) => setForm({ ...form, desc: e.target.value })} />
        </div>
        <div>
          <label className="label">Business objective</label>
          <textarea className="input" rows={2} value={form.obj} onChange={(e) => setForm({ ...form, obj: e.target.value })} />
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="label">Audience</label>
            <input className="input" value={form.aud} onChange={(e) => setForm({ ...form, aud: e.target.value })} />
          </div>
          <div>
            <label className="label">Budget</label>
            <input className="input" value={form.budget} onChange={(e) => setForm({ ...form, budget: e.target.value })} />
          </div>
        </div>
        <div>
          <label className="label">Deliverables</label>
          <input className="input" value={form.deliv} onChange={(e) => setForm({ ...form, deliv: e.target.value })} />
        </div>
        <div>
          <label className="label">Reference links</label>
          <input className="input" value={form.links} onChange={(e) => setForm({ ...form, links: e.target.value })} />
        </div>
        <div className="flex justify-end gap-2 pt-3">
          <button type="button" onClick={onClose} className="btn-secondary">Cancel</button>
          <button disabled={busy} className="btn-primary">{busy ? 'Saving...' : 'Save Changes'}</button>
        </div>
      </form>
    </Modal>
  )
}

export function VersionsPanel({
  project,
  canRollback,
  onChanged,
}: {
  project: Project
  canRollback: boolean
  onChanged: () => Promise<void>
}) {
  const { push } = useToast()
  const [versions, setVersions] = useState<VersionSummary[]>([])
  const [loading, setLoading] = useState(true)
  const [fromV, setFromV] = useState<number>(1)
  const [toV, setToV] = useState<number>(1)
  const [diff, setDiff] = useState<VersionCompare | null>(null)
  const [rollbackTarget, setRollbackTarget] = useState<VersionSummary | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    try {
      const res = await api<VersionSummary[]>(`/projects/${project.numeric_id}/versions`)
      setVersions(res)
      if (res.length >= 2) {
        setFromV(res[0].version_num)
        setToV(res[res.length - 1].version_num)
      } else if (res.length === 1) {
        setFromV(res[0].version_num)
        setToV(res[0].version_num)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load versions')
    } finally {
      setLoading(false)
    }
  }, [project.numeric_id])

  useEffect(() => {
    load()
  }, [load, project.updated])

  const compare = async () => {
    setError('')
    try {
      const res = await api<VersionCompare>(
        `/projects/${project.numeric_id}/versions/compare?from_v=${fromV}&to_v=${toV}`,
      )
      setDiff(res)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Comparison failed')
    }
  }

  const doRollback = async () => {
    if (!rollbackTarget) return
    setBusy(true)
    try {
      await api(`/projects/${project.numeric_id}/versions/${rollbackTarget.id}/rollback`, { method: 'POST' })
      push(`Created a new version from v${rollbackTarget.version_num}.`, 'success')
      setRollbackTarget(null)
      await onChanged()
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Rollback failed')
    } finally {
      setBusy(false)
    }
  }

  if (loading) return <LoadingSpinner label="Loading version history..." />

  return (
    <div className="space-y-5">
      {error && <Alert kind="error">{error}</Alert>}

      {versions.length >= 2 && (
        <div className="card p-5">
          <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-navy-900 dark:text-white">
            <GitCompare className="h-4 w-4 text-brand-600" /> Compare Versions
          </h3>
          <div className="flex flex-wrap items-center gap-3">
            <select className="input w-auto text-xs" value={fromV} onChange={(e) => setFromV(Number(e.target.value))}>
              {versions.map((v) => <option key={v.id} value={v.version_num}>v{v.version_num} — {v.note || 'Snapshot'}</option>)}
            </select>
            <span className="text-xs text-slate-400">vs</span>
            <select className="input w-auto text-xs" value={toV} onChange={(e) => setToV(Number(e.target.value))}>
              {versions.map((v) => <option key={v.id} value={v.version_num}>v{v.version_num} — {v.note || 'Snapshot'}</option>)}
            </select>
            <button onClick={compare} className="btn-secondary text-xs">Compare</button>
          </div>
          {diff && (
            <div className="mt-4 space-y-2 border-t border-slate-100 pt-3 dark:border-slate-800">
              <p className="text-xs text-slate-500">
                Requirements count: v{diff.from_version} ({diff.from_items_count}) → v{diff.to_version} ({diff.to_items_count})
              </p>
              {Object.keys(diff.changed_fields).length === 0 ? (
                <p className="text-xs text-slate-500">No text field changes between these versions.</p>
              ) : (
                Object.entries(diff.changed_fields).map(([field, pair]) => (
                  <div key={field} className="rounded-lg border border-slate-200 p-3 text-xs dark:border-slate-700">
                    <p className="mb-1 font-semibold uppercase text-slate-500">{field}</p>
                    <p className="rounded bg-rose-50 px-2 py-1 text-rose-800 dark:bg-rose-950/40 dark:text-rose-200">- {pair.from || '(empty)'}</p>
                    <p className="mt-1 rounded bg-teal-50 px-2 py-1 text-teal-800 dark:bg-teal-950/40 dark:text-teal-200">+ {pair.to || '(empty)'}</p>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      )}

      <div className="card divide-y divide-slate-100 overflow-hidden dark:divide-slate-800">
        {versions.length === 0 ? (
          <p className="p-6 text-center text-sm text-slate-500">No saved versions yet.</p>
        ) : (
          versions.slice().reverse().map((v) => (
            <div key={v.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-navy-900 dark:text-white">Version {v.version_num}</span>
                  {v.is_approved && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-teal-50 px-2 py-0.5 text-[11px] font-medium text-teal-700 dark:bg-teal-950/60 dark:text-teal-300">
                      <CheckCircle2 className="h-3 w-3" /> Approved
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-500">{v.note || 'Snapshot'} · by {v.actor} · {fmtDateTime(v.created)}</p>
              </div>
              {canRollback && (
                <button onClick={() => setRollbackTarget(v)} className="btn-secondary px-3 py-1 text-xs">
                  <RotateCcw className="h-3.5 w-3.5" /> Restore as new version
                </button>
              )}
            </div>
          ))
        )}
      </div>

      <Modal open={!!rollbackTarget} title="Confirm Rollback" onClose={() => setRollbackTarget(null)}>
        <p className="text-sm text-slate-600 dark:text-slate-300">
          Restore content from <strong>Version {rollbackTarget?.version_num}</strong>? History is never overwritten — this creates a <strong>new version</strong> with the restored values.
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <button onClick={() => setRollbackTarget(null)} className="btn-secondary">Cancel</button>
          <button disabled={busy} onClick={doRollback} className="btn-primary">Confirm Rollback</button>
        </div>
      </Modal>
    </div>
  )
}

export function AssignmentsAndPartnersPanel({
  project,
  onChanged,
}: {
  project: Project
  onChanged: () => Promise<void>
}) {
  const { user } = useAuth()
  const { push } = useToast()
  const isAdmin = user?.role === 'Admin'
  const [history, setHistory] = useState<AssignmentEntry[]>([])
  const [partners, setPartners] = useState<User[]>([])
  const [pickPartner, setPickPartner] = useState('')
  const [loading, setLoading] = useState(isAdmin)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    if (!isAdmin) return
    try {
      const [h, us] = await Promise.all([
        api<AssignmentEntry[]>(`/projects/${project.numeric_id}/assignments`),
        api<User[]>('/users'),
      ])
      setHistory(h)
      setPartners(us.filter((u) => u.role === 'Partner' && u.active))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load assignments')
    } finally {
      setLoading(false)
    }
  }, [isAdmin, project.numeric_id])

  useEffect(() => {
    load()
  }, [load, project.updated])

  const linked = project.linked_partners || []

  return (
    <div className="space-y-5">
      {error && <Alert kind="error">{error}</Alert>}
      <div className="card p-5">
        <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-navy-900 dark:text-white">
          <UserCheck className="h-4 w-4 text-teal-600" /> Ownership & Linked Partners
        </h3>
        <div className="mb-4 grid gap-3 text-sm sm:grid-cols-2">
          <div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-900/50">
            <span className="label">Owner</span>
            <span className="font-semibold text-navy-900 dark:text-white">{project.owner_name}</span>
          </div>
          <div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-900/50">
            <span className="label">Assigned Project Manager</span>
            <span className="font-semibold text-navy-900 dark:text-white">{project.pm_name || 'Unassigned'}</span>
          </div>
        </div>

        <p className="label">Linked Partners ({linked.length})</p>
        {linked.length === 0 ? (
          <p className="text-xs text-slate-500">No partners linked to this project.</p>
        ) : (
          <div className="mb-4 flex flex-wrap gap-2">
            {linked.map((lp) => (
              <span key={lp.id} className="inline-flex items-center gap-2 rounded-full border border-lavender-200 bg-lavender-50 px-3 py-1 text-xs font-medium text-indigo-800 dark:border-indigo-900 dark:bg-indigo-950/60 dark:text-indigo-200">
                {lp.name}
                {isAdmin && (
                  <button
                    onClick={async () => {
                      await api(`/projects/${project.numeric_id}/partners/${lp.numeric_id}`, { method: 'DELETE' })
                      push(`Removed ${lp.name}.`, 'info')
                      await onChanged()
                      await load()
                    }}
                    className="text-rose-500 hover:text-rose-700"
                    title="Remove partner"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                )}
              </span>
            ))}
          </div>
        )}

        {isAdmin && (
          <div className="mt-3 flex flex-wrap gap-2">
            <select className="input w-auto text-xs" value={pickPartner} onChange={(e) => setPickPartner(e.target.value)}>
              <option value="">Select partner to link...</option>
              {partners.map((pt) => <option key={pt.id} value={pt.numeric_id}>{pt.name} ({pt.email})</option>)}
            </select>
            <button
              disabled={!pickPartner}
              onClick={async () => {
                try {
                  await api(`/projects/${project.numeric_id}/partners`, { body: { partner_id: Number(pickPartner) } })
                  setPickPartner('')
                  push('Partner linked.', 'success')
                  await onChanged()
                  await load()
                } catch (err) {
                  setError(err instanceof Error ? err.message : 'Failed to link partner')
                }
              }}
              className="btn-primary text-xs"
            >
              <Plus className="h-3.5 w-3.5" /> Add Partner
            </button>
          </div>
        )}
      </div>

      {isAdmin && (
        <div className="card p-5">
          <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-navy-900 dark:text-white">
            <History className="h-4 w-4 text-brand-600" /> Assignment History
          </h3>
          {loading ? (
            <LoadingSpinner />
          ) : history.length === 0 ? (
            <p className="text-xs text-slate-500">No assignment changes recorded yet.</p>
          ) : (
            <div className="divide-y divide-slate-100 text-xs dark:divide-slate-800">
              {history.map((h) => (
                <div key={h.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                  <div>
                    <span className="font-semibold text-navy-900 dark:text-white">{h.user_name}</span>{' '}
                    <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] uppercase text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                      {h.kind}
                    </span>{' '}
                    <span className="text-slate-500">by {h.by}</span>
                  </div>
                  <div className="text-slate-500">
                    {fmtDateTime(h.started)} → {h.ended ? fmtDateTime(h.ended) : <span className="font-semibold text-teal-600">Current</span>}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

export function IntegrationsPanel({ project, onChanged }: { project: Project; onChanged: () => Promise<void> }) {
  const { user } = useAuth()
  const { push } = useToast()
  const canConfig = user?.role === 'Admin' || (user?.role === 'Project Manager' && project.pm === user.id)
  const [status, setStatus] = useState<IntegrationStatusData | null>(null)
  const [links, setLinks] = useState<ExternalIssueLinkItem[]>([])
  const [repo, setRepo] = useState(project.github_repo || '')
  const [jiraKey, setJiraKey] = useState(project.jira_project_key || '')
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    try {
      const [st, ls] = await Promise.all([
        api<IntegrationStatusData>('/integrations/status'),
        api<ExternalIssueLinkItem[]>(`/projects/${project.numeric_id}/integrations/links`),
      ])
      setStatus(st)
      setLinks(ls)
      setRepo(project.github_repo || '')
      setJiraKey(project.jira_project_key || '')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load integrations')
    } finally {
      setLoading(false)
    }
  }, [project.numeric_id, project.github_repo, project.jira_project_key])

  useEffect(() => {
    load()
  }, [load])

  const saveConfig = async () => {
    setBusy(true)
    setError('')
    try {
      await api(`/projects/${project.numeric_id}/integrations/config`, {
        method: 'PATCH',
        body: { github_repo: repo, jira_project_key: jiraKey },
      })
      push('Integration associations saved.', 'success')
      await onChanged()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save config')
    } finally {
      setBusy(false)
    }
  }

  const syncProvider = async (provider: 'jira' | 'github') => {
    setBusy(true)
    setError('')
    try {
      const res = await api<{ count: number; skipped: number }>(`/projects/${project.numeric_id}/integrations/${provider}/sync`, { method: 'POST' })
      push(`${provider.toUpperCase()} sync: ${res.count} created, ${res.skipped} skipped.`, 'success')
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : `${provider} sync failed`)
    } finally {
      setBusy(false)
    }
  }

  if (loading) return <LoadingSpinner label="Loading integrations..." />

  return (
    <div className="space-y-5">
      {error && <Alert kind="error">{error}</Alert>}
      <Alert kind="info">
        Only <strong>human-confirmed</strong> requirements on <strong>Approved / In Progress / Completed</strong> projects can sync externally. API tokens and webhook secrets are never exposed in the UI.
      </Alert>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="card p-5">
          <div className="flex items-center justify-between">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-navy-900 dark:text-white">
              <GitBranch className="h-4 w-4 text-navy-800 dark:text-slate-200" /> GitHub Issues
            </h3>
            <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${status?.github.configured ? 'bg-teal-50 text-teal-700' : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'}`}>
              {status?.github.configured ? 'Configured' : 'Not configured'}
            </span>
          </div>
          <p className="mt-1 text-xs text-slate-500">
            Webhook HMAC-SHA256: {status?.github.webhook_configured ? 'Enabled' : 'Not configured'}
          </p>
          {canConfig && (
            <div className="mt-3 flex gap-2">
              <input className="input text-xs" placeholder="owner/repo" value={repo} onChange={(e) => setRepo(e.target.value)} />
              <button disabled={busy} onClick={saveConfig} className="btn-secondary text-xs">Save</button>
            </div>
          )}
          <div className="mt-3">
            <button disabled={busy || !canConfig} onClick={() => syncProvider('github')} className="btn-primary text-xs">
              <RefreshCw className="h-3.5 w-3.5" /> Sync Approved to GitHub
            </button>
          </div>
        </div>

        <div className="card p-5">
          <div className="flex items-center justify-between">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-navy-900 dark:text-white">
              <Link2 className="h-4 w-4 text-brand-600" /> Jira Tasks
            </h3>
            <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${status?.jira.configured ? 'bg-teal-50 text-teal-700' : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'}`}>
              {status?.jira.configured ? 'Configured' : 'Not configured'}
            </span>
          </div>
          <p className="mt-1 text-xs text-slate-500">
            Webhook auth ({status?.jira.webhook_auth_mode}): {status?.jira.webhook_configured ? 'Enabled' : 'Not configured'}
          </p>
          {canConfig && (
            <div className="mt-3 flex gap-2">
              <input className="input text-xs" placeholder="Project key (e.g. BR)" value={jiraKey} onChange={(e) => setJiraKey(e.target.value.toUpperCase())} />
              <button disabled={busy} onClick={saveConfig} className="btn-secondary text-xs">Save</button>
            </div>
          )}
          <div className="mt-3">
            <button disabled={busy || !canConfig} onClick={() => syncProvider('jira')} className="btn-primary text-xs">
              <RefreshCw className="h-3.5 w-3.5" /> Sync Approved to Jira
            </button>
          </div>
        </div>
      </div>

      <div className="card overflow-hidden">
        <div className="border-b border-slate-100 px-5 py-3 text-sm font-semibold text-navy-900 dark:border-slate-800 dark:text-white">
          Synced External Issues ({links.length})
        </div>
        {links.length === 0 ? (
          <p className="p-6 text-center text-xs text-slate-500">No external issues linked yet.</p>
        ) : (
          <div className="divide-y divide-slate-100 text-sm dark:divide-slate-800">
            {links.map((l) => (
              <div key={l.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3">
                <div>
                  <span className="mr-2 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                    {l.provider}
                  </span>
                  <span className="font-medium text-navy-900 dark:text-white">{l.external_key}</span>
                  <span className="ml-2 text-xs text-slate-400">Updated {fmtDateTime(l.updated)}</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="rounded-full bg-brand-50 px-2 py-0.5 text-xs text-brand-700 dark:bg-blue-950/60 dark:text-blue-300">
                    {l.external_status}
                  </span>
                  {l.external_url && (
                    <a href={l.external_url} target="_blank" rel="noreferrer" className="text-brand-600 hover:underline">
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
