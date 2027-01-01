import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowRight, CheckCircle2, ShieldCheck, Sparkles } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { Alert } from '../components/UI'

const DEMO_ACCOUNTS = [
  { label: 'Admin', email: 'admin@briefready.local', pass: 'AdminPass123!', desc: 'Full platform control' },
  { label: 'Client', email: 'client@briefready.local', pass: 'DemoPass123!', desc: 'Create & clarify briefs' },
  { label: 'Project Manager', email: 'pm@briefready.local', pass: 'DemoPass123!', desc: 'Review & approve briefs' },
  { label: 'Partner', email: 'partner@briefready.local', pass: 'DemoPass123!', desc: 'Collaborate & track' },
]

export function AuthPage() {
  const { login, register } = useAuth()
  const nav = useNavigate()
  const [mode, setMode] = useState<'login' | 'register'>('login')
  const [name, setName] = useState('')
  const [org, setOrg] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    setBusy(true)
    try {
      if (mode === 'login') await login(email, password)
      else await register(name, email, password, org)
      nav('/dashboard')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed')
    } finally {
      setBusy(false)
    }
  }

  const quickFill = (acct: (typeof DEMO_ACCOUNTS)[number]) => {
    setMode('login')
    setEmail(acct.email)
    setPassword(acct.pass)
    setError('')
  }

  return (
    <div className="flex min-h-screen flex-col bg-[#f6f7fb] dark:bg-[#0b1026] lg:flex-row">
      {/* Left branding panel */}
      <div className="relative flex flex-col justify-between bg-gradient-to-br from-navy-950 via-navy-900 to-[#192863] p-8 text-white lg:w-[46%] lg:p-14">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-brand-500 to-teal-500 text-lg font-bold shadow-lg">
            B
          </div>
          <span className="text-xl font-bold tracking-tight">BriefReady</span>
        </div>

        <div className="my-12 max-w-lg lg:my-0">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-indigo-400/30 bg-indigo-500/15 px-3 py-1 text-xs font-medium text-indigo-200">
            <Sparkles className="h-3.5 w-3.5 text-teal-300" />
            AI Requirements & Project Governance
          </span>
          <h1 className="mt-5 text-3xl font-bold leading-tight tracking-tight lg:text-4xl">
            Turn unclear project ideas into verified requirements and actionable workflows.
          </h1>
          <p className="mt-4 text-sm leading-relaxed text-slate-300 lg:text-base">
            Connect clients, partners, project managers, and admins in one structured workspace — from AI-assisted requirement extraction to formal review and delivery tracking.
          </p>
          <ul className="mt-8 space-y-3 text-sm text-slate-200">
            {[
              'Structured brief wizard with PDF & DOCX parsing',
              'Transparent requirement extraction — nothing auto-confirmed',
              'Role-based access control enforced on the backend',
              'Full review workflow: Accept, Decline, or Request Revision',
            ].map((item) => (
              <li key={item} className="flex items-center gap-2.5">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-teal-400" />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="flex items-center gap-2 text-xs text-slate-400">
          <ShieldCheck className="h-4 w-4 text-teal-400" />
          <span>Local demonstration mode uses clearly labelled rule-based analysis when no LLM key is set.</span>
        </div>
      </div>

      {/* Right auth card */}
      <div className="flex flex-1 items-center justify-center p-6 lg:p-12">
        <div className="w-full max-w-md">
          <div className="card p-8 shadow-soft">
            <div className="mb-6 flex rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => {
                  setMode('login')
                  setError('')
                }}
                className={`flex-1 rounded-md py-1.5 text-sm font-medium transition ${
                  mode === 'login'
                    ? 'bg-white text-navy-900 shadow-sm dark:bg-slate-900 dark:text-white'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                Sign in
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('register')
                  setError('')
                }}
                className={`flex-1 rounded-md py-1.5 text-sm font-medium transition ${
                  mode === 'register'
                    ? 'bg-white text-navy-900 shadow-sm dark:bg-slate-900 dark:text-white'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                Create client account
              </button>
            </div>

            <h2 className="text-xl font-bold text-navy-900 dark:text-white">
              {mode === 'login' ? 'Welcome back' : 'Get started with BriefReady'}
            </h2>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              {mode === 'login'
                ? 'Enter your credentials or select a demo account below.'
                : 'Self-registration creates a Client account.'}
            </p>

            {error && (
              <div className="mt-4">
                <Alert kind="error">{error}</Alert>
              </div>
            )}

            <form onSubmit={handleSubmit} className="mt-6 space-y-4">
              {mode === 'register' && (
                <>
                  <div>
                    <label className="label">Full name</label>
                    <input
                      className="input"
                      required
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Alex Morgan"
                    />
                  </div>
                  <div>
                    <label className="label">Organisation (optional)</label>
                    <input
                      className="input"
                      value={org}
                      onChange={(e) => setOrg(e.target.value)}
                      placeholder="Acme Retail"
                    />
                  </div>
                </>
              )}
              <div>
                <label className="label">Email</label>
                <input
                  className="input"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@company.com"
                />
              </div>
              <div>
                <label className="label">Password</label>
                <input
                  className="input"
                  type="password"
                  required
                  minLength={mode === 'register' ? 8 : 1}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                />
              </div>
              <button type="submit" disabled={busy} className="btn-primary w-full py-2.5">
                {busy ? 'Please wait...' : mode === 'login' ? 'Sign in' : 'Create account'}
                <ArrowRight className="h-4 w-4" />
              </button>
            </form>
          </div>

          <div className="mt-6">
            <p className="mb-2.5 text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              Demonstration accounts (click to autofill)
            </p>
            <div className="grid grid-cols-2 gap-2">
              {DEMO_ACCOUNTS.map((a) => (
                <button
                  key={a.email}
                  type="button"
                  onClick={() => quickFill(a)}
                  className="card p-3 text-left transition hover:border-brand-500 hover:bg-brand-50/40 dark:hover:bg-navy-800"
                >
                  <p className="text-xs font-semibold text-navy-900 dark:text-white">{a.label}</p>
                  <p className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-slate-400">{a.desc}</p>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
