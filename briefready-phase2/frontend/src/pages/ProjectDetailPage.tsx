import { useCallback, useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import {
  Check,
  CheckCircle2,
  Clock,
  Download,
  Edit3,
  FilePlus,
  FileText,
  FileUp,
  History,
  Link2,
  MessageSquare,
  Play,
  Plus,
  RotateCcw,
  Send,
  Sparkles,
  Trash2,
  Users,
  X,
  XCircle,
} from 'lucide-react'
import { api, downloadDocument, fmtDate, fmtDateTime } from '../api'
import { useAuth } from '../context/AuthContext'
import { EDITABLE_STATUSES, type Project, type RequirementItem } from '../types'
import {
  AssignmentsAndPartnersPanel,
  EditProjectModal,
  IntegrationsPanel,
  VersionsPanel,
} from '../components/ProjectPanels'
import {
  Alert,
  HighlightedText,
  LoadingSpinner,
  Modal,
  PageHeader,
  StatusBadge,
} from '../components/UI'

type Tab = 'brief' | 'docs' | 'clarifications' | 'deliverables' | 'versions' | 'assignments' | 'integrations' | 'activity'

const CATEGORIES = [
  'Confirmed',
  'Objective',
  'Functional',
  'Non-functional',
  'Constraint',
  'Deliverable',
  'Missing',
  'Ambiguous',
  'Conflict',
]

export function ProjectDetailPage() {
  const { id } = useParams()
  const pid = Number(id)
  const { user, can } = useAuth()
  const [p, setP] = useState<Project | null>(null)
  const [tab, setTab] = useState<Tab>('brief')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)

  // Modals
  const [modal, setModal] = useState<
    null | 'submit' | 'accept' | 'decline' | 'revise' | 'start' | 'done' | 'editReq' | 'answerReq' | 'addReq' | 'reqDoc' | 'editProject'
  >(null)
  const [activeReq, setActiveReq] = useState<RequirementItem | null>(null)
  const [mText, setMText] = useState('')
  const [mExtra, setMExtra] = useState('')
  const [mDate, setMDate] = useState('')
  const [mCat, setMCat] = useState('Functional')

  // Upload & comment & deliverable inputs
  const [upFile, setUpFile] = useState<File | null>(null)
  const [upPurpose, setUpPurpose] = useState('')
  const [commentBody, setCommentBody] = useState('')
  const [dlTitle, setDlTitle] = useState('')
  const [dlDesc, setDlDesc] = useState('')
  const [dlDue, setDlDue] = useState('')

  const load = useCallback(async () => {
    try {
      const data = await api<Project>(`/projects/${pid}`)
      setP(data)
      setError('')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to load project')
    } finally {
      setLoading(false)
    }
  }, [pid])

  useEffect(() => {
    load()
  }, [load])

  const flash = (msg: string) => {
    setNotice(msg)
    setTimeout(() => setNotice(''), 3500)
  }

  if (loading) return <LoadingSpinner label="Loading project brief..." />
  if (!p || !user) return <Alert kind="error">{error || 'Project not found or access denied.'}</Alert>

  const isOwner = p.owner === user.id
  const isPM = p.pm === user.id
  const isAdmin = user.role === 'Admin'
  const canEditBrief = (isOwner || isAdmin) && can('edit') && (EDITABLE_STATUSES.has(p.status) || isAdmin)
  const canReviewDecision = isPM && can('decide') && p.status === 'Under Project Manager Review'
  const canExecute = isPM && can('review') && (p.status === 'Approved' || p.status === 'In Progress')
  const canUploadDoc = (isOwner || isAdmin || isPM || p.partner === user.id) && can('upload')
  const canReviewDocs = (isPM || isAdmin) && can('review')

  const runAction = async (fn: () => Promise<void>, successMsg?: string) => {
    setBusy(true)
    setError('')
    try {
      await fn()
      await load()
      if (successMsg) flash(successMsg)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Action failed')
    } finally {
      setBusy(false)
    }
  }

  const patchReq = (req: RequirementItem, body: Record<string, unknown>, msg: string) =>
    runAction(
      () => api(`/projects/${p.numeric_id}/requirements/${req.id}`, { method: 'PATCH', body }).then(() => undefined),
      msg,
    )

  const submitWorkflow = async (action: string, body: Record<string, unknown> = {}) => {
    await runAction(
      async () => {
        await api(`/projects/${p.numeric_id}/${action}`, { body })
        setModal(null)
        setMText('')
        setMExtra('')
        setMDate('')
      },
      `Project updated (${action}).`,
    )
  }

  return (
    <div>
      <PageHeader
        title={p.name}
        subtitle={`${p.id} · ${p.cat || 'General'} · Owner: ${p.owner_name} · Manager: ${p.pm_name || 'Unassigned'}`}
        breadcrumbs={[
          { label: 'Dashboard', to: '/dashboard' },
          { label: 'Projects', to: '/projects' },
          { label: p.id },
        ]}
        actions={
          <>
            <StatusBadge status={p.status} />
            {canEditBrief && (
              <button onClick={() => setModal('editProject')} className="btn-secondary">
                <Edit3 className="h-4 w-4" /> Edit Project
              </button>
            )}
            {canEditBrief && EDITABLE_STATUSES.has(p.status) && isOwner && (
              <button onClick={() => setModal('submit')} className="btn-primary">
                <Send className="h-4 w-4" /> Submit for Review
              </button>
            )}
            {canReviewDecision && (
              <>
                <button onClick={() => setModal('accept')} className="btn-teal">
                  <CheckCircle2 className="h-4 w-4" /> Accept
                </button>
                <button
                  onClick={() => {
                    setMText('')
                    setMExtra('')
                    setMDate('')
                    setModal('revise')
                  }}
                  className="btn-secondary"
                >
                  <RotateCcw className="h-4 w-4" /> Request Revision
                </button>
                <button
                  onClick={() => {
                    setMText('')
                    setModal('decline')
                  }}
                  className="btn-danger"
                >
                  <XCircle className="h-4 w-4" /> Decline
                </button>
              </>
            )}
            {canExecute && p.status === 'Approved' && (
              <button onClick={() => setModal('start')} className="btn-primary">
                <Play className="h-4 w-4" /> Start Execution
              </button>
            )}
            {canExecute && p.status === 'In Progress' && (
              <button onClick={() => setModal('done')} className="btn-teal">
                <CheckCircle2 className="h-4 w-4" /> Mark Completed
              </button>
            )}
          </>
        }
      />

      {error && (
        <div className="mb-4">
          <Alert kind="error">{error}</Alert>
        </div>
      )}
      {notice && (
        <div className="mb-4">
          <Alert kind="success">{notice}</Alert>
        </div>
      )}

      {p.feedback && (
        <div className="mb-5">
          <Alert kind="warn">
            <strong>Reviewer feedback:</strong> {p.feedback}
          </Alert>
        </div>
      )}

      {/* Brief header metrics */}
      <div className="mb-6 grid gap-3 sm:grid-cols-4">
        <div className="card p-4">
          <p className="label">Requirements Verified</p>
          <p className="text-xl font-bold text-navy-900 dark:text-white">
            {p.metrics.confirmed} / {p.metrics.total_items}
          </p>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
            <div className="h-full rounded-full bg-teal-500" style={{ width: `${p.metrics.completion_pct}%` }} />
          </div>
        </div>
        <div className="card p-4">
          <p className="label">Flagged Items</p>
          <p className="text-xl font-bold text-amber-600 dark:text-amber-300">
            {p.metrics.missing + p.metrics.ambiguous + p.metrics.conflicts}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {p.metrics.missing} missing · {p.metrics.ambiguous} ambiguous · {p.metrics.conflicts} conflict
          </p>
        </div>
        <div className="card p-4">
          <p className="label">Target Date & Budget</p>
          <p className="text-sm font-semibold text-navy-900 dark:text-white">{p.date || 'Not specified'}</p>
          <p className="mt-1 text-xs text-slate-500">{p.budget || 'Budget not specified'}</p>
        </div>
        <div className="card p-4">
          <p className="label">Documents & Versions</p>
          <p className="text-sm font-semibold text-navy-900 dark:text-white">{p.docs.length} document(s)</p>
          <p className="mt-1 text-xs text-slate-500">{p.versions?.length || 1} saved version(s)</p>
        </div>
      </div>

      {/* Tabs */}
      <div className="mb-5 flex gap-1 overflow-x-auto border-b border-slate-200 dark:border-slate-800">
        {(
          [
            ['brief', 'Brief & AI Analysis', <Sparkles className="h-4 w-4" key="b" />],
            ['docs', `Documents (${p.docs.length})`, <FileText className="h-4 w-4" key="d" />],
            ['clarifications', `Clarifications (${p.questions?.length || 0})`, <MessageSquare className="h-4 w-4" key="c" />],
            ['deliverables', `Deliverables (${p.deliverables?.length || 0})`, <CheckCircle2 className="h-4 w-4" key="dl" />],
            ['versions', `Versions (${p.versions?.length || 0})`, <History className="h-4 w-4" key="v" />],
            ['assignments', 'Team & Partners', <Users className="h-4 w-4" key="tm" />],
            ['integrations', 'Integrations', <Link2 className="h-4 w-4" key="in" />],
            ['activity', 'Comments & Timeline', <Clock className="h-4 w-4" key="a" />],
          ] as [Tab, string, React.ReactNode][]
        ).map(([key, label, icon]) => (
          <button
            key={key}
            onClick={() => setTab(key)}
            className={`flex shrink-0 items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-medium transition ${
              tab === key
                ? 'border-brand-600 text-brand-600 dark:text-blue-400'
                : 'border-transparent text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
            }`}
          >
            {icon}
            {label}
          </button>
        ))}
      </div>

      {/* TAB 1: Brief & AI Analysis */}
      {tab === 'brief' && (
        <div className="space-y-6">
          {/* Original request card */}
          <div className="card p-6">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-navy-900 dark:text-white">Original Client Request</h2>
              {canEditBrief && (
                <div className="flex gap-2">
                  <button
                    disabled={busy}
                    onClick={() =>
                      runAction(
                        () => api(`/projects/${p.numeric_id}/analyse`, { body: {} }).then(() => undefined),
                        'AI analysis re-run complete.',
                      )
                    }
                    className="btn-secondary text-xs"
                  >
                    <Sparkles className="h-3.5 w-3.5" /> Re-run AI Analysis
                  </button>
                  <button
                    onClick={() => {
                      setMText('')
                      setMExtra('')
                      setMCat('Functional')
                      setModal('addReq')
                    }}
                    className="btn-secondary text-xs"
                  >
                    <Plus className="h-3.5 w-3.5" /> Add Requirement
                  </button>
                </div>
              )}
            </div>
            <p className="text-sm text-slate-800 dark:text-slate-200">
              <HighlightedText text={p.desc} keywords={p.ai_keywords || []} />
            </p>
            <div className="mt-4 grid gap-3 border-t border-slate-100 pt-4 text-xs text-slate-600 dark:border-slate-800 dark:text-slate-300 sm:grid-cols-2">
              <div>
                <strong>Business objective:</strong> {p.obj || 'Not specified'}
              </div>
              <div>
                <strong>Target audience:</strong> {p.aud || 'Not specified'}
              </div>
              <div>
                <strong>Expected deliverables:</strong> {p.deliv || 'Not specified'}
              </div>
              <div>
                <strong>Reference links:</strong> {p.links || 'None'}
              </div>
            </div>
          </div>

          <Alert kind="info">
            <strong>{p.ai_mode === 'llm' ? 'Live LLM Analysis' : 'Demonstration Mode · Rule-Based Analysis'}:</strong>{' '}
            {p.ai_summary || 'Run AI analysis to extract structured requirements.'}{' '}
            <span className="font-medium">AI suggestions are never automatically confirmed.</span>
          </Alert>

          {/* Grouped requirement sections */}
          <div className="space-y-4">
            {CATEGORIES.map((cat) => {
              const rows = p.items.filter((x) =>
                cat === 'Confirmed' ? x.state === 'confirmed' : x.cat === cat && x.state !== 'confirmed',
              )
              if (rows.length === 0) return null
              const borderClass =
                cat === 'Confirmed'
                  ? 'border-l-teal-500'
                  : cat === 'Conflict'
                    ? 'border-l-rose-500'
                    : cat === 'Missing' || cat === 'Ambiguous'
                      ? 'border-l-amber-500'
                      : 'border-l-brand-500'

              return (
                <div key={cat} className="card p-5">
                  <h3 className="mb-3 flex items-center justify-between text-sm font-semibold text-navy-900 dark:text-white">
                    <span>{cat === 'Confirmed' ? 'Confirmed Requirements' : cat === 'Missing' ? 'Missing Information' : cat === 'Ambiguous' ? 'Ambiguous Statements' : cat === 'Conflict' ? 'Conflicting Requirements' : `${cat} Requirements`}</span>
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                      {rows.length}
                    </span>
                  </h3>
                  <div className="space-y-3">
                    {rows.map((req) => (
                      <div
                        key={req.id}
                        className={`rounded-lg border border-slate-100 border-l-4 ${borderClass} bg-slate-50/50 p-4 dark:border-slate-800 dark:bg-slate-900/40 ${
                          req.state === 'rejected' ? 'opacity-60' : ''
                        }`}
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <p className="font-semibold text-navy-900 dark:text-white">{req.text}</p>
                            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{req.why}</p>
                          </div>
                          <span className="rounded-full bg-white px-2 py-0.5 text-[11px] font-medium text-slate-600 shadow-sm dark:bg-slate-800 dark:text-slate-300">
                            {req.conf} conf. · {req.state}
                          </span>
                        </div>
                        {req.src && (
                          <p className="mt-2 rounded bg-white/80 px-2.5 py-1.5 text-xs italic text-slate-600 dark:bg-slate-950/40 dark:text-slate-400">
                            Source: “{req.src}”
                          </p>
                        )}
                        {req.q && (
                          <div className="mt-2 text-xs">
                            <span className="font-semibold text-amber-800 dark:text-amber-300">Question: </span>
                            <span className="text-slate-700 dark:text-slate-300">{req.q}</span>
                            <div className="mt-1">
                              <span className="font-semibold text-teal-700 dark:text-teal-300">Answer: </span>
                              <span className="text-slate-700 dark:text-slate-300">
                                {req.ans || <em className="text-slate-400">Unanswered</em>}
                              </span>
                            </div>
                          </div>
                        )}
                        {canEditBrief && (
                          <div className="mt-3 flex flex-wrap gap-2">
                            <button
                              disabled={busy}
                              onClick={() => patchReq(req, { state: 'confirmed' }, 'Requirement confirmed.')}
                              className="inline-flex items-center gap-1 rounded-md bg-teal-50 px-2.5 py-1 text-xs font-medium text-teal-700 hover:bg-teal-100 dark:bg-teal-950/50 dark:text-teal-300"
                            >
                              <Check className="h-3.5 w-3.5" /> Confirm
                            </button>
                            <button
                              disabled={busy}
                              onClick={() => patchReq(req, { state: 'rejected' }, 'Requirement rejected.')}
                              className="inline-flex items-center gap-1 rounded-md bg-rose-50 px-2.5 py-1 text-xs font-medium text-rose-700 hover:bg-rose-100 dark:bg-rose-950/50 dark:text-rose-300"
                            >
                              <X className="h-3.5 w-3.5" /> Reject
                            </button>
                            <button
                              onClick={() => {
                                setActiveReq(req)
                                setMText(req.text)
                                setModal('editReq')
                              }}
                              className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200"
                            >
                              <Edit3 className="h-3.5 w-3.5" /> Edit
                            </button>
                            {req.q && (
                              <button
                                onClick={() => {
                                  setActiveReq(req)
                                  setMText(req.ans)
                                  setModal('answerReq')
                                }}
                                className="inline-flex items-center gap-1 rounded-md bg-brand-50 px-2.5 py-1 text-xs font-medium text-brand-700 hover:bg-brand-100 dark:bg-blue-950/60 dark:text-blue-300"
                              >
                                <MessageSquare className="h-3.5 w-3.5" /> Answer
                              </button>
                            )}
                            <button
                              disabled={busy}
                              onClick={() =>
                                runAction(
                                  () => api(`/projects/${p.numeric_id}/requirements/${req.id}`, { method: 'DELETE' }).then(() => undefined),
                                  'Requirement removed.',
                                )
                              }
                              className="ml-auto inline-flex items-center gap-1 rounded-md p-1 text-slate-400 hover:text-rose-600"
                              title="Delete"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}

      {/* TAB 2: Documents */}
      {tab === 'docs' && (
        <div className="space-y-5">
          {canUploadDoc && (
            <form
              className="card p-5"
              onSubmit={async (e) => {
                e.preventDefault()
                if (!upFile) return
                const fd = new FormData()
                fd.append('file', upFile)
                fd.append('purpose', upPurpose)
                await runAction(async () => {
                  await api(`/projects/${p.numeric_id}/documents`, { form: fd })
                  setUpFile(null)
                  setUpPurpose('')
                }, 'Document uploaded and parsed.')
              }}
            >
              <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-navy-900 dark:text-white">
                <FileUp className="h-4 w-4 text-brand-600" /> Upload Supporting Document
              </h3>
              <div className="grid gap-3 sm:grid-cols-3">
                <input
                  type="file"
                  required
                  accept=".pdf,.docx,.doc,.txt,.md,.csv,.png,.jpg,.jpeg,.webp"
                  className="input"
                  onChange={(e) => setUpFile(e.target.files?.[0] || null)}
                />
                <input
                  className="input"
                  placeholder="Why is this document required?"
                  value={upPurpose}
                  onChange={(e) => setUpPurpose(e.target.value)}
                />
                <button disabled={busy || !upFile} className="btn-primary">
                  <FileUp className="h-4 w-4" /> Upload & Parse
                </button>
              </div>
            </form>
          )}

          {canReviewDocs && (
            <div className="flex justify-end">
              <button
                onClick={() => {
                  setMText('')
                  setMExtra('')
                  setModal('reqDoc')
                }}
                className="btn-secondary text-xs"
              >
                <FilePlus className="h-3.5 w-3.5" /> Request Additional Document
              </button>
            </div>
          )}

          {p.docs.length === 0 ? (
            <div className="card p-8 text-center text-sm text-slate-500">No documents attached yet.</div>
          ) : (
            <div className="space-y-3">
              {p.docs.map((doc) => (
                <div key={doc.id} className="card p-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="font-semibold text-navy-900 dark:text-white">{doc.filename}</p>
                      <p className="mt-0.5 text-xs text-slate-500">
                        {doc.type} · Uploaded by {doc.uploader} on {fmtDate(doc.date)} · Purpose: {doc.purpose || 'General'}
                      </p>
                      <p className="mt-2 text-xs text-slate-600 dark:text-slate-300">{doc.summary}</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-full bg-lavender-100 px-2.5 py-0.5 text-xs font-medium text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
                        {doc.review_status}
                      </span>
                      {doc.has_file && (
                        <button
                          onClick={() => downloadDocument(p.numeric_id, doc.id, doc.filename)}
                          className="btn-secondary px-2.5 py-1 text-xs"
                        >
                          <Download className="h-3.5 w-3.5" /> Download
                        </button>
                      )}
                      {canReviewDocs && !doc.is_request && (
                        <select
                          className="input w-auto py-1 text-xs"
                          value={doc.review_status}
                          onChange={(e) =>
                            runAction(
                              () =>
                                api(`/projects/${p.numeric_id}/documents/${doc.id}`, {
                                  method: 'PATCH',
                                  body: { review_status: e.target.value, relevance: e.target.value },
                                }).then(() => undefined),
                              'Document review updated.',
                            )
                          }
                        >
                          <option>Pending Review</option>
                          <option>Relevant</option>
                          <option>Needs More Info</option>
                          <option>Not Relevant</option>
                        </select>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: Clarifications */}
      {tab === 'clarifications' && (
        <div className="space-y-3">
          {(p.questions || []).length === 0 ? (
            <div className="card p-8 text-center text-sm text-slate-500">No open clarification questions.</div>
          ) : (
            (p.questions || []).map((q) => (
              <ClarificationCard
                key={q.id}
                q={q}
                onAnswer={(answer) =>
                  runAction(
                    () =>
                      api(`/projects/${p.numeric_id}/clarifications/${q.id}/answer`, {
                        body: { answer },
                      }).then(() => undefined),
                    'Answer saved.',
                  )
                }
              />
            ))
          )}
        </div>
      )}

      {/* TAB 4: Deliverables */}
      {tab === 'deliverables' && (
        <div className="space-y-4">
          {(isPM || isAdmin || user.role === 'Partner') && !['Completed', 'Declined'].includes(p.status) && (
            <form
              className="card p-5"
              onSubmit={async (e) => {
                e.preventDefault()
                if (!dlTitle.trim()) return
                await runAction(async () => {
                  await api(`/projects/${p.numeric_id}/deliverables`, {
                    body: { title: dlTitle, description: dlDesc, due_date: dlDue },
                  })
                  setDlTitle('')
                  setDlDesc('')
                  setDlDue('')
                }, 'Deliverable added.')
              }}
            >
              <h3 className="mb-3 text-sm font-semibold text-navy-900 dark:text-white">Add Deliverable Milestone</h3>
              <div className="grid gap-3 sm:grid-cols-4">
                <input
                  className="input"
                  required
                  placeholder="Deliverable title"
                  value={dlTitle}
                  onChange={(e) => setDlTitle(e.target.value)}
                />
                <input
                  className="input"
                  placeholder="Short description"
                  value={dlDesc}
                  onChange={(e) => setDlDesc(e.target.value)}
                />
                <input className="input" type="date" value={dlDue} onChange={(e) => setDlDue(e.target.value)} />
                <button disabled={busy} className="btn-primary">
                  <Plus className="h-4 w-4" /> Add
                </button>
              </div>
            </form>
          )}

          {(p.deliverables || []).length === 0 ? (
            <div className="card p-8 text-center text-sm text-slate-500">No deliverables tracked yet.</div>
          ) : (
            <div className="space-y-2.5">
              {(p.deliverables || []).map((dl) => (
                <div key={dl.id} className="card flex flex-wrap items-center justify-between gap-3 p-4">
                  <div>
                    <p className="font-semibold text-navy-900 dark:text-white">{dl.title}</p>
                    <p className="text-xs text-slate-500">
                      {dl.description || 'No description'} · Due: {dl.due_date || '—'} · Updated by {dl.updated_by}
                    </p>
                  </div>
                  <select
                    className="input w-auto py-1 text-xs"
                    disabled={!(isPM || isAdmin || user.role === 'Partner') || (['Completed', 'Declined'].includes(p.status) && !isAdmin)}
                    value={dl.status}
                    onChange={(e) =>
                      runAction(
                        () =>
                          api(`/projects/${p.numeric_id}/deliverables/${dl.id}`, {
                            method: 'PATCH',
                            body: { status: e.target.value },
                          }).then(() => undefined),
                        'Deliverable status updated.',
                      )
                    }
                  >
                    <option>Pending</option>
                    <option>In Progress</option>
                    <option>In Review</option>
                    <option>Completed</option>
                  </select>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 5: Versions */}
      {tab === 'versions' && (
        <VersionsPanel project={p} canRollback={canEditBrief} onChanged={load} />
      )}

      {/* TAB 6: Assignments & Multi-Partner Allocation */}
      {tab === 'assignments' && (
        <AssignmentsAndPartnersPanel project={p} onChanged={load} />
      )}

      {/* TAB 7: Jira & GitHub Integrations */}
      {tab === 'integrations' && (
        <IntegrationsPanel project={p} onChanged={load} />
      )}

      {/* TAB 8: Comments & Timeline */}
      {tab === 'activity' && (
        <div className="grid gap-6 lg:grid-cols-2">
          <div className="card p-5">
            <h3 className="mb-4 text-sm font-semibold text-navy-900 dark:text-white">Discussion & Notes</h3>
            <div className="mb-4 max-h-96 space-y-3 overflow-y-auto">
              {(p.comments || []).length === 0 ? (
                <p className="text-sm text-slate-400">No comments yet. Start a conversation below.</p>
              ) : (
                (p.comments || []).map((c) => (
                  <div key={c.id} className="rounded-lg bg-slate-50 p-3 dark:bg-slate-900/50">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-navy-900 dark:text-white">
                        {c.who} <span className="font-normal text-slate-400">({c.role})</span>
                      </span>
                      <span className="text-slate-400">{fmtDateTime(c.created)}</span>
                    </div>
                    <p className="mt-1 text-sm text-slate-700 dark:text-slate-300">{c.body}</p>
                  </div>
                ))
              )}
            </div>
            <form
              className="flex gap-2"
              onSubmit={async (e) => {
                e.preventDefault()
                if (!commentBody.trim()) return
                await runAction(async () => {
                  await api(`/projects/${p.numeric_id}/comments`, { body: { body: commentBody } })
                  setCommentBody('')
                })
              }}
            >
              <input
                className="input"
                placeholder="Write a comment or review note..."
                value={commentBody}
                onChange={(e) => setCommentBody(e.target.value)}
              />
              <button disabled={busy || !commentBody.trim()} className="btn-primary">
                Send
              </button>
            </form>
          </div>

          <div className="card p-5">
            <h3 className="mb-4 text-sm font-semibold text-navy-900 dark:text-white">Workflow Timeline</h3>
            <ol className="relative space-y-4 border-l-2 border-slate-100 pl-5 dark:border-slate-800">
              {p.timeline.map((t) => (
                <li key={t.id} className="relative">
                  <span className="absolute -left-[27px] top-1 flex h-3 w-3 rounded-full bg-brand-600 ring-4 ring-white dark:ring-[#131936]" />
                  <p className="text-sm font-semibold text-navy-900 dark:text-white">{t.status}</p>
                  <p className="text-xs text-slate-500">
                    {t.actor} · {fmtDateTime(t.created)}
                  </p>
                  {t.note && <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">{t.note}</p>}
                </li>
              ))}
            </ol>
          </div>
        </div>
      )}

      {/* Edit Project Modal */}
      <EditProjectModal
        open={modal === 'editProject'}
        project={p}
        onClose={() => setModal(null)}
        onSaved={load}
      />

      {/* Confirmation & Action Modals */}
      <Modal open={modal === 'submit'} title="Submit Project for Review" onClose={() => setModal(null)}>
        <p className="text-sm text-slate-600 dark:text-slate-300">
          You have <strong>{p.metrics.pending}</strong> unconfirmed requirement(s) and{' '}
          <strong>{p.metrics.missing + p.metrics.ambiguous + p.metrics.conflicts}</strong> flagged gap(s). Submit now?
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <button onClick={() => setModal(null)} className="btn-secondary">Cancel</button>
          <button disabled={busy} onClick={() => submitWorkflow('submit')} className="btn-primary">Confirm Submit</button>
        </div>
      </Modal>

      <Modal open={modal === 'accept'} title="Accept Project" onClose={() => setModal(null)}>
        <p className="text-sm text-slate-600 dark:text-slate-300">
          Approve <strong>{p.name}</strong> and record your review decision? It will move to <strong>Approved</strong>.
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <button onClick={() => setModal(null)} className="btn-secondary">Cancel</button>
          <button disabled={busy} onClick={() => submitWorkflow('accept')} className="btn-teal">Approve Project</button>
        </div>
      </Modal>

      <Modal open={modal === 'start'} title="Start Execution" onClose={() => setModal(null)}>
        <p className="text-sm text-slate-600 dark:text-slate-300">Move this approved project to <strong>In Progress</strong>?</p>
        <div className="mt-5 flex justify-end gap-2">
          <button onClick={() => setModal(null)} className="btn-secondary">Cancel</button>
          <button disabled={busy} onClick={() => submitWorkflow('start')} className="btn-primary">Start Execution</button>
        </div>
      </Modal>

      <Modal open={modal === 'done'} title="Mark Completed" onClose={() => setModal(null)}>
        <p className="text-sm text-slate-600 dark:text-slate-300">Confirm all deliverables are ready and mark this project <strong>Completed</strong>?</p>
        <div className="mt-5 flex justify-end gap-2">
          <button onClick={() => setModal(null)} className="btn-secondary">Cancel</button>
          <button disabled={busy} onClick={() => submitWorkflow('done')} className="btn-teal">Mark Completed</button>
        </div>
      </Modal>

      <Modal open={modal === 'decline'} title="Decline Project Submission" onClose={() => setModal(null)}>
        <label className="label">Reason for declining *</label>
        <textarea className="input" rows={4} value={mText} onChange={(e) => setMText(e.target.value)} placeholder="Explain clearly why this submission is declined..." />
        <div className="mt-5 flex justify-end gap-2">
          <button onClick={() => setModal(null)} className="btn-secondary">Cancel</button>
          <button disabled={busy || !mText.trim()} onClick={() => submitWorkflow('decline', { reason: mText })} className="btn-danger">Decline Submission</button>
        </div>
      </Modal>

      <Modal open={modal === 'revise'} title="Revert for Revision" onClose={() => setModal(null)}>
        <div className="space-y-3">
          <div>
            <label className="label">Specific feedback & unclear requirements *</label>
            <textarea className="input" rows={3} value={mText} onChange={(e) => setMText(e.target.value)} placeholder="Your brief does not clearly define the delivery date, target users, and payment gateway..." />
          </div>
          <div>
            <label className="label">Missing documents or answers (optional)</label>
            <input className="input" value={mExtra} onChange={(e) => setMExtra(e.target.value)} placeholder="Brand guide PDF, architecture diagram..." />
          </div>
          <div>
            <label className="label">Requested revision deadline *</label>
            <input className="input" type="date" value={mDate} onChange={(e) => setMDate(e.target.value)} />
          </div>
        </div>
        <div className="mt-5 flex justify-end gap-2">
          <button onClick={() => setModal(null)} className="btn-secondary">Cancel</button>
          <button
            disabled={busy || !mText.trim() || !mDate}
            onClick={() => submitWorkflow('revise', { reason: mText, missing_items: mExtra, deadline: mDate })}
            className="btn-primary"
          >
            Send Revision Request
          </button>
        </div>
      </Modal>

      <Modal open={modal === 'editReq'} title="Edit Requirement" onClose={() => setModal(null)}>
        <label className="label">Requirement statement</label>
        <textarea className="input" rows={3} value={mText} onChange={(e) => setMText(e.target.value)} />
        <div className="mt-5 flex justify-end gap-2">
          <button onClick={() => setModal(null)} className="btn-secondary">Cancel</button>
          <button
            disabled={busy || !mText.trim() || !activeReq}
            onClick={async () => {
              if (!activeReq) return
              await patchReq(activeReq, { text: mText }, 'Requirement updated.')
              setModal(null)
            }}
            className="btn-primary"
          >
            Save Changes
          </button>
        </div>
      </Modal>

      <Modal open={modal === 'answerReq'} title="Answer Clarification Question" onClose={() => setModal(null)}>
        <p className="mb-3 text-sm text-slate-600 dark:text-slate-300">{activeReq?.q}</p>
        <textarea className="input" rows={3} value={mText} onChange={(e) => setMText(e.target.value)} placeholder="Type your response..." />
        <div className="mt-5 flex justify-end gap-2">
          <button onClick={() => setModal(null)} className="btn-secondary">Cancel</button>
          <button
            disabled={busy || !mText.trim() || !activeReq}
            onClick={async () => {
              if (!activeReq) return
              await patchReq(activeReq, { ans: mText }, 'Clarification saved.')
              setModal(null)
            }}
            className="btn-primary"
          >
            Save Answer
          </button>
        </div>
      </Modal>

      <Modal open={modal === 'addReq'} title="Add Requirement" onClose={() => setModal(null)}>
        <div className="space-y-3">
          <div>
            <label className="label">Category</label>
            <select className="input" value={mCat} onChange={(e) => setMCat(e.target.value)}>
              {['Objective', 'Functional', 'Non-functional', 'Constraint', 'Deliverable', 'Missing', 'Ambiguous', 'Conflict'].map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="label">Requirement *</label>
            <textarea className="input" rows={3} value={mText} onChange={(e) => setMText(e.target.value)} />
          </div>
          <div>
            <label className="label">Clarification question (optional)</label>
            <input className="input" value={mExtra} onChange={(e) => setMExtra(e.target.value)} />
          </div>
        </div>
        <div className="mt-5 flex justify-end gap-2">
          <button onClick={() => setModal(null)} className="btn-secondary">Cancel</button>
          <button
            disabled={busy || !mText.trim()}
            onClick={() =>
              runAction(async () => {
                await api(`/projects/${p.numeric_id}/requirements`, {
                  body: { cat: mCat, text: mText, q: mExtra, why: 'Added manually.', src: 'Manual entry', conf: 'High' },
                })
                setModal(null)
              }, 'Requirement added.')
            }
            className="btn-primary"
          >
            Add Requirement
          </button>
        </div>
      </Modal>

      <Modal open={modal === 'reqDoc'} title="Request Additional Document" onClose={() => setModal(null)}>
        <div className="space-y-3">
          <div>
            <label className="label">Document name *</label>
            <input className="input" value={mText} onChange={(e) => setMText(e.target.value)} placeholder="e.g. Payment Gateway Compliance Spec" />
          </div>
          <div>
            <label className="label">Why is this document required? *</label>
            <textarea className="input" rows={3} value={mExtra} onChange={(e) => setMExtra(e.target.value)} />
          </div>
        </div>
        <div className="mt-5 flex justify-end gap-2">
          <button onClick={() => setModal(null)} className="btn-secondary">Cancel</button>
          <button
            disabled={busy || !mText.trim() || !mExtra.trim()}
            onClick={() =>
              runAction(async () => {
                await api(`/projects/${p.numeric_id}/documents/request`, {
                  body: { filename: mText, purpose: mExtra },
                })
                setModal(null)
              }, 'Document requested.')
            }
            className="btn-primary"
          >
            Send Request
          </button>
        </div>
      </Modal>
    </div>
  )
}

function ClarificationCard({
  q,
  onAnswer,
}: {
  q: NonNullable<Project['questions']>[number]
  onAnswer: (answer: string) => Promise<void>
}) {
  const [ans, setAns] = useState('')
  return (
    <div className="card p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-medium text-amber-800 dark:bg-amber-950/50 dark:text-amber-300">
          {q.category}
        </span>
        <span className={`inline-flex items-center gap-1 text-xs font-medium ${q.status === 'answered' ? 'text-teal-600' : 'text-slate-400'}`}>
          {q.status === 'answered' ? <CheckCircle2 className="h-3.5 w-3.5" /> : <Clock className="h-3.5 w-3.5" />}
          {q.status}
        </span>
      </div>
      <p className="mt-2 font-semibold text-navy-900 dark:text-white">{q.question}</p>
      {q.answers.map((a) => (
        <div key={a.id} className="mt-2 rounded-lg bg-teal-50/60 px-3 py-2 text-sm text-teal-900 dark:bg-teal-950/30 dark:text-teal-200">
          <strong>{a.user}:</strong> {a.answer}
        </div>
      ))}
      <div className="mt-3 flex gap-2">
        <input
          className="input"
          placeholder="Add an answer or clarification..."
          value={ans}
          onChange={(e) => setAns(e.target.value)}
        />
        <button
          disabled={!ans.trim()}
          onClick={async () => {
            await onAnswer(ans)
            setAns('')
          }}
          className="btn-primary text-xs"
        >
          Answer
        </button>
      </div>
    </div>
  )
}
