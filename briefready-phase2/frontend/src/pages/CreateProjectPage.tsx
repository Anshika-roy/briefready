import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  FileUp,
  Loader2,
  Sparkles,
  Trash2,
  UserCheck,
} from 'lucide-react'
import { api, numId } from '../api'
import type { AnalysisPreview, Project, User } from '../types'
import { Alert, HighlightedText, PageHeader } from '../components/UI'

const STEPS = [
  'Basic Information',
  'Supporting Documents',
  'Project Manager',
  'AI Analysis',
  'Review & Submit',
]

export function CreateProjectPage() {
  const nav = useNavigate()
  const [step, setStep] = useState(0)
  const [managers, setManagers] = useState<User[]>([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [analysing, setAnalysing] = useState(false)
  const [preview, setPreview] = useState<AnalysisPreview | null>(null)
  const [files, setFiles] = useState<{ file: File; purpose: string }[]>([])

  const [form, setForm] = useState({
    name: '',
    cat: 'Web Application',
    desc: '',
    obj: '',
    aud: '',
    deliv: '',
    date: '',
    budget: '',
    links: '',
    notes: '',
    pref: '',
  })

  useEffect(() => {
    api<User[]>('/managers')
      .then(setManagers)
      .catch(() => {})
  }, [])

  const update = (k: keyof typeof form, v: string) => setForm((f) => ({ ...f, [k]: v }))

  const runPreview = async () => {
    if (!form.name.trim() || !form.desc.trim()) {
      setError('Please enter a project name and description before running analysis.')
      setStep(0)
      return
    }
    setError('')
    setAnalysing(true)
    try {
      const res = await api<AnalysisPreview>('/ai/preview', {
        body: {
          name: form.name,
          desc: form.desc,
          obj: form.obj,
          aud: form.aud,
          deliv: form.deliv,
          date: form.date,
          budget: form.budget,
          links: form.links,
          notes: form.notes,
        },
      })
      setPreview(res)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Analysis failed')
    } finally {
      setAnalysing(false)
    }
  }

  const goNext = async () => {
    setError('')
    if (step === 0 && (!form.name.trim() || !form.desc.trim())) {
      setError('Project name and project description are required.')
      return
    }
    const next = Math.min(step + 1, STEPS.length - 1)
    setStep(next)
    if (next === 3 && !preview) {
      await runPreview()
    }
  }

  const handleSave = async (submitNow: boolean) => {
    setError('')
    setBusy(true)
    try {
      const created = await api<Project>('/projects', {
        body: {
          ...form,
          pref: form.pref ? Number(form.pref) : null,
          run_analysis: true,
          items: preview
            ? preview.requirements.map((r) => ({
                cat: r.cat,
                text: r.text,
                why: r.why,
                q: r.q,
                src: r.src,
                conf: r.conf,
              }))
            : [],
        },
      })

      // Upload queued supporting documents
      for (const item of files) {
        const fd = new FormData()
        fd.append('file', item.file)
        fd.append('purpose', item.purpose || 'Supporting reference')
        await api(`/projects/${created.numeric_id}/documents`, { form: fd })
      }

      if (submitNow) {
        await api(`/projects/${created.numeric_id}/submit`, { body: {} })
      }
      nav(`/projects/${numId(created.id)}`)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to create project')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader
        title="Create New Project"
        subtitle="Structure your brief step by step. Nothing is auto-confirmed until you review it."
        breadcrumbs={[{ label: 'Dashboard', to: '/dashboard' }, { label: 'Projects', to: '/projects' }, { label: 'New project' }]}
      />

      {/* Stepper */}
      <div className="card mb-6 p-4">
        <div className="flex items-center justify-between gap-2 overflow-x-auto">
          {STEPS.map((label, i) => {
            const done = i < step
            const active = i === step
            return (
              <button
                key={label}
                type="button"
                onClick={() => setStep(i)}
                className="flex shrink-0 items-center gap-2 rounded-lg px-2 py-1 text-left transition hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <span
                  className={`flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold ${
                    done
                      ? 'bg-teal-600 text-white'
                      : active
                        ? 'bg-brand-600 text-white'
                        : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
                  }`}
                >
                  {done ? <CheckCircle2 className="h-4 w-4" /> : i + 1}
                </span>
                <span
                  className={`hidden text-xs font-medium sm:inline ${
                    active ? 'text-navy-900 dark:text-white' : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {label}
                </span>
              </button>
            )
          })}
        </div>
      </div>

      {error && (
        <div className="mb-4">
          <Alert kind="error">{error}</Alert>
        </div>
      )}

      <div className="card p-6">
        {/* Step 0: Basic Information */}
        {step === 0 && (
          <div className="space-y-4">
            <h2 className="text-lg font-semibold text-navy-900 dark:text-white">Step 1 · Basic Information</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="label">Project name *</label>
                <input
                  className="input"
                  value={form.name}
                  onChange={(e) => update('name', e.target.value)}
                  placeholder="e.g. Modern E-Commerce Storefront"
                />
              </div>
              <div>
                <label className="label">Category</label>
                <select className="input" value={form.cat} onChange={(e) => update('cat', e.target.value)}>
                  {['Web Application', 'E-Commerce', 'Mobile App', 'B2B SaaS', 'Data & AI', 'API / Integration', 'Other'].map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <label className="label">Project description *</label>
              <textarea
                className="input min-h-[120px]"
                value={form.desc}
                onChange={(e) => update('desc', e.target.value)}
                placeholder="Describe what you want to build. Example: I need an e-commerce website that is modern, fast and supports payments."
              />
            </div>
            <div>
              <label className="label">Business objective</label>
              <textarea
                className="input"
                rows={2}
                value={form.obj}
                onChange={(e) => update('obj', e.target.value)}
                placeholder="What measurable outcome should this achieve?"
              />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="label">Target audience</label>
                <input
                  className="input"
                  value={form.aud}
                  onChange={(e) => update('aud', e.target.value)}
                  placeholder="Who will use this product?"
                />
              </div>
              <div>
                <label className="label">Expected deliverables</label>
                <input
                  className="input"
                  value={form.deliv}
                  onChange={(e) => update('deliv', e.target.value)}
                  placeholder="Web app, mobile app, API docs..."
                />
              </div>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="label">Expected completion date</label>
                <input className="input" type="date" value={form.date} onChange={(e) => update('date', e.target.value)} />
              </div>
              <div>
                <label className="label">Budget (optional)</label>
                <input
                  className="input"
                  value={form.budget}
                  onChange={(e) => update('budget', e.target.value)}
                  placeholder="e.g. $15,000 - $25,000"
                />
              </div>
            </div>
          </div>
        )}

        {/* Step 1: Supporting Documents */}
        {step === 1 && (
          <div className="space-y-5">
            <h2 className="text-lg font-semibold text-navy-900 dark:text-white">Step 2 · Supporting Documents & References</h2>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Upload PDF, DOCX, TXT, or image references (max 15 MB each). Files are securely stored and text is extracted upon save.
            </p>
            <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-200 bg-slate-50/70 px-6 py-8 text-center transition hover:border-brand-500 dark:border-slate-700 dark:bg-slate-900/40">
              <FileUp className="mb-2 h-8 w-8 text-brand-600" />
              <span className="text-sm font-medium text-navy-900 dark:text-white">Click to select files</span>
              <span className="mt-1 text-xs text-slate-500 dark:text-slate-400">PDF, DOCX, TXT, MD, CSV, PNG, JPG</span>
              <input
                type="file"
                multiple
                accept=".pdf,.docx,.doc,.txt,.md,.csv,.png,.jpg,.jpeg,.webp"
                className="hidden"
                onChange={(e) => {
                  const picked = Array.from(e.target.files || [])
                  setFiles((prev) => [...prev, ...picked.map((file) => ({ file, purpose: '' }))])
                }}
              />
            </label>
            {files.length > 0 && (
              <div className="space-y-2">
                {files.map((item, idx) => (
                  <div key={idx} className="flex flex-col gap-2 rounded-lg border border-slate-200 p-3 dark:border-slate-700 sm:flex-row sm:items-center">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-navy-900 dark:text-white">{item.file.name}</p>
                      <p className="text-xs text-slate-500">{(item.file.size / 1024).toFixed(1)} KB</p>
                    </div>
                    <input
                      className="input sm:w-64"
                      placeholder="Why is this document needed?"
                      value={item.purpose}
                      onChange={(e) => {
                        const val = e.target.value
                        setFiles((prev) => prev.map((f, i) => (i === idx ? { ...f, purpose: val } : f)))
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => setFiles((prev) => prev.filter((_, i) => i !== idx))}
                      className="rounded-lg p-2 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
            <div>
              <label className="label">External reference links</label>
              <textarea
                className="input"
                rows={2}
                value={form.links}
                onChange={(e) => update('links', e.target.value)}
                placeholder="https://competitor-example.com, Figma links, docs..."
              />
            </div>
            <div>
              <label className="label">Additional notes</label>
              <textarea
                className="input"
                rows={3}
                value={form.notes}
                onChange={(e) => update('notes', e.target.value)}
                placeholder="Any constraints, stakeholders, or context for the reviewer..."
              />
            </div>
          </div>
        )}

        {/* Step 2: Project Manager Selection */}
        {step === 2 && (
          <div className="space-y-4">
            <h2 className="text-lg font-semibold text-navy-900 dark:text-white">Step 3 · Request a Preferred Project Manager</h2>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Final assignment is controlled by platform/admin rules, but you may request a manager matching your domain.
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => update('pref', '')}
                className={`card p-4 text-left transition ${
                  form.pref === '' ? 'border-brand-600 ring-2 ring-brand-500/20' : 'hover:border-slate-300'
                }`}
              >
                <p className="font-semibold text-navy-900 dark:text-white">No preference</p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Let the admin assign the best available manager.</p>
              </button>
              {managers.map((m) => {
                const load = m.active_projects || 0
                const pct = Math.min(100, Math.round((load / (m.max_workload || 4)) * 100))
                const selected = form.pref === m.id
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => update('pref', m.id)}
                    className={`card p-4 text-left transition ${
                      selected ? 'border-brand-600 ring-2 ring-brand-500/20' : 'hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-2 font-semibold text-navy-900 dark:text-white">
                        <UserCheck className="h-4 w-4 text-teal-600" />
                        {m.name}
                      </span>
                      <span className="rounded-full bg-teal-50 px-2 py-0.5 text-[11px] font-medium text-teal-700 dark:bg-teal-950/60 dark:text-teal-300">
                        {m.availability}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{m.expertise || 'General delivery'}</p>
                    <div className="mt-3">
                      <div className="mb-1 flex justify-between text-[11px] text-slate-500">
                        <span>Current workload</span>
                        <span>
                          {load} / {m.max_workload || 4} active
                        </span>
                      </div>
                      <div className="h-1.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                        <div className="h-full rounded-full bg-brand-600" style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  </button>
                )
              })}
            </div>
          </div>
        )}

        {/* Step 3: AI Requirement Analysis */}
        {step === 3 && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-lg font-semibold text-navy-900 dark:text-white">Step 4 · AI Requirement Analysis</h2>
              <button type="button" onClick={runPreview} disabled={analysing} className="btn-secondary text-xs">
                {analysing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                Re-run analysis
              </button>
            </div>

            {analysing ? (
              <div className="py-12 text-center">
                <Loader2 className="mx-auto h-6 w-6 animate-spin text-brand-600" />
                <p className="mt-2 text-sm text-slate-500">Running requirement extraction pipeline...</p>
              </div>
            ) : preview ? (
              <>
                <Alert kind="warn">
                  <strong>{preview.mode_label}:</strong> {preview.summary}
                </Alert>

                {/* Highlighted source */}
                <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-4 dark:border-slate-700 dark:bg-slate-900/50">
                  <p className="label">Original request with highlighted keywords</p>
                  <p className="text-sm text-slate-800 dark:text-slate-200">
                    <HighlightedText text={form.desc} keywords={preview.keywords} />
                  </p>
                </div>

                {/* Pipeline trace */}
                <div>
                  <p className="label">Analysis pipeline stages</p>
                  <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                    {preview.pipeline.map((st, idx) => (
                      <div key={idx} className="rounded-lg border border-slate-100 bg-slate-50/60 p-2.5 dark:border-slate-800 dark:bg-slate-900/40">
                        <p className="text-[11px] font-semibold text-navy-900 dark:text-white">{st.stage}</p>
                        <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">{st.detail}</p>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Extracted items preview */}
                <div className="space-y-2">
                  <p className="label">Extracted suggestions ({preview.requirements.length} — all pending human confirmation)</p>
                  {preview.requirements.map((r, i) => (
                    <div key={i} className="rounded-lg border border-slate-200 p-3 dark:border-slate-700">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-sm font-semibold text-navy-900 dark:text-white">{r.text}</span>
                        <span className="rounded-full bg-lavender-100 px-2 py-0.5 text-[11px] font-medium text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
                          {r.cat} · {r.conf} conf.
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{r.why}</p>
                      {r.q && <p className="mt-1.5 text-xs font-medium text-amber-800 dark:text-amber-300">Clarification: {r.q}</p>}
                    </div>
                  ))}
                </div>
              </>
            ) : (
              <p className="text-sm text-slate-500">Click "Re-run analysis" to inspect your project brief.</p>
            )}
          </div>
        )}

        {/* Step 4: Review & Submit */}
        {step === 4 && (
          <div className="space-y-5">
            <h2 className="text-lg font-semibold text-navy-900 dark:text-white">Step 5 · Review & Submit</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="rounded-lg border border-slate-100 bg-slate-50/60 p-4 dark:border-slate-800 dark:bg-slate-900/40">
                <p className="label">Project summary</p>
                <p className="font-semibold text-navy-900 dark:text-white">{form.name || 'Untitled'}</p>
                <p className="mt-1 text-xs text-slate-500">{form.cat} · Due: {form.date || 'Not specified'} · Budget: {form.budget || 'Not specified'}</p>
                <p className="mt-2 text-sm text-slate-700 dark:text-slate-300">{form.desc}</p>
              </div>
              <div className="rounded-lg border border-slate-100 bg-slate-50/60 p-4 dark:border-slate-800 dark:bg-slate-900/40">
                <p className="label">Readiness checklist</p>
                <ul className="space-y-1.5 text-sm text-slate-700 dark:text-slate-300">
                  <li>• {files.length} document(s) queued for upload</li>
                  <li>• Preferred manager: {managers.find((m) => m.id === form.pref)?.name || 'No preference'}</li>
                  <li>• {preview ? preview.requirements.length : 0} AI-suggested requirement(s) (unconfirmed)</li>
                  <li>• {preview ? preview.requirements.filter((r) => ['Missing', 'Ambiguous', 'Conflict'].includes(r.cat)).length : 0} flagged gap(s)/ambiguity items</li>
                </ul>
              </div>
            </div>
            <Alert kind="info">
              You can save this project as a <strong>Draft</strong> to edit requirements, upload more documents, and answer clarification questions before submitting for Project Manager review.
            </Alert>
          </div>
        )}

        {/* Footer navigation */}
        <div className="mt-8 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-5 dark:border-slate-800">
          <button
            type="button"
            disabled={step === 0 || busy}
            onClick={() => setStep((s) => Math.max(0, s - 1))}
            className="btn-secondary"
          >
            <ArrowLeft className="h-4 w-4" /> Back
          </button>
          <div className="flex flex-wrap gap-2">
            {step < STEPS.length - 1 ? (
              <button type="button" onClick={goNext} className="btn-primary">
                Next step <ArrowRight className="h-4 w-4" />
              </button>
            ) : (
              <>
                <button type="button" disabled={busy} onClick={() => handleSave(false)} className="btn-secondary">
                  {busy ? 'Saving...' : 'Save as Draft'}
                </button>
                <button type="button" disabled={busy} onClick={() => handleSave(true)} className="btn-primary">
                  {busy ? 'Submitting...' : 'Submit for Review'}
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
