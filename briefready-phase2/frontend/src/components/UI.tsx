import React from 'react'
import { AlertCircle, CheckCircle2, Clock, Loader2, X } from 'lucide-react'
import type { KeywordHit } from '../types'

const STATUS_STYLES: Record<string, string> = {
  Draft: 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
  'AI Analysis Pending': 'bg-lavender-100 text-indigo-700 border-lavender-200 dark:bg-indigo-950/60 dark:text-indigo-300 dark:border-indigo-900',
  'Clarification Required': 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-900',
  'Ready for Review': 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-900',
  'Under Project Manager Review': 'bg-brand-50 text-brand-700 border-brand-100 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-900',
  'Revision Requested': 'bg-orange-50 text-orange-800 border-orange-200 dark:bg-orange-950/50 dark:text-orange-300 dark:border-orange-900',
  Approved: 'bg-teal-50 text-teal-700 border-teal-200 dark:bg-teal-950/50 dark:text-teal-300 dark:border-teal-900',
  Declined: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-900',
  'In Progress': 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/60 dark:text-indigo-300 dark:border-indigo-900',
  Completed: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-900',
}

export function StatusBadge({ status }: { status: string }) {
  const cls = STATUS_STYLES[status] || STATUS_STYLES.Draft
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-medium ${cls}`}>
      <span className="h-1.5 w-1.5 rounded-full bg-current opacity-80" />
      {status}
    </span>
  )
}

export function StatCard({
  label,
  value,
  hint,
  icon,
  tone = 'blue',
}: {
  label: string
  value: string | number
  hint?: string
  icon?: React.ReactNode
  tone?: 'blue' | 'teal' | 'amber' | 'rose' | 'navy' | 'lavender'
}) {
  const iconBg: Record<string, string> = {
    blue: 'bg-brand-50 text-brand-600 dark:bg-brand-500/15 dark:text-blue-300',
    teal: 'bg-teal-50 text-teal-600 dark:bg-teal-500/15 dark:text-teal-300',
    amber: 'bg-amber-50 text-amber-600 dark:bg-amber-500/15 dark:text-amber-300',
    rose: 'bg-rose-50 text-rose-600 dark:bg-rose-500/15 dark:text-rose-300',
    navy: 'bg-navy-50 text-navy-800 dark:bg-slate-700/60 dark:text-slate-200',
    lavender: 'bg-lavender-100 text-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-300',
  }
  return (
    <div className="card p-5 transition hover:border-slate-300 dark:hover:border-slate-700">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
            {label}
          </p>
          <p className="mt-2 text-2xl font-bold tracking-tight text-navy-900 dark:text-white">{value}</p>
          {hint && <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{hint}</p>}
        </div>
        {icon && (
          <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${iconBg[tone]}`}>
            {icon}
          </div>
        )}
      </div>
    </div>
  )
}

export function PageHeader({
  title,
  subtitle,
  breadcrumbs,
  actions,
}: {
  title: string
  subtitle?: string
  breadcrumbs?: { label: string; to?: string }[]
  actions?: React.ReactNode
}) {
  return (
    <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div>
        {breadcrumbs && breadcrumbs.length > 0 && (
          <nav className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
            {breadcrumbs.map((b, i) => (
              <React.Fragment key={i}>
                {i > 0 && <span>/</span>}
                {b.to ? (
                  <a href={b.to} className="hover:text-brand-600 dark:hover:text-blue-400">
                    {b.label}
                  </a>
                ) : (
                  <span className="text-slate-700 dark:text-slate-200">{b.label}</span>
                )}
              </React.Fragment>
            ))}
          </nav>
        )}
        <h1 className="text-2xl font-bold tracking-tight text-navy-900 dark:text-white">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  )
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon?: React.ReactNode
  title: string
  description: string
  action?: React.ReactNode
}) {
  return (
    <div className="card flex flex-col items-center justify-center px-6 py-12 text-center">
      {icon && (
        <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-lavender-100 text-brand-600 dark:bg-indigo-950/60 dark:text-indigo-300">
          {icon}
        </div>
      )}
      <h3 className="text-sm font-semibold text-navy-900 dark:text-white">{title}</h3>
      <p className="mt-1 max-w-md text-sm text-slate-500 dark:text-slate-400">{description}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  )
}

export function LoadingSpinner({ label = 'Loading...' }: { label?: string }) {
  return (
    <div className="flex items-center justify-center gap-2 py-12 text-sm text-slate-500 dark:text-slate-400">
      <Loader2 className="h-4 w-4 animate-spin text-brand-600" />
      <span>{label}</span>
    </div>
  )
}

export function SkeletonRows({ rows = 4 }: { rows?: number }) {
  return (
    <div className="card space-y-3 p-5">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="flex items-center gap-4 animate-pulse">
          <div className="h-4 w-1/3 rounded bg-slate-200 dark:bg-slate-800" />
          <div className="h-4 w-1/4 rounded bg-slate-100 dark:bg-slate-800/70" />
          <div className="h-4 flex-1 rounded bg-slate-100 dark:bg-slate-800/70" />
        </div>
      ))}
    </div>
  )
}

export function Alert({
  kind = 'info',
  children,
}: {
  kind?: 'info' | 'error' | 'success' | 'warn'
  children: React.ReactNode
}) {
  const styles = {
    info: 'border-brand-100 bg-brand-50/70 text-brand-700 dark:border-blue-900 dark:bg-blue-950/40 dark:text-blue-200',
    error: 'border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200',
    success: 'border-teal-200 bg-teal-50 text-teal-800 dark:border-teal-900 dark:bg-teal-950/40 dark:text-teal-200',
    warn: 'border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200',
  }
  const Icon = kind === 'error' ? AlertCircle : kind === 'success' ? CheckCircle2 : Clock
  return (
    <div className={`flex items-start gap-2.5 rounded-lg border px-3.5 py-2.5 text-sm ${styles[kind]}`}>
      <Icon className="mt-0.5 h-4 w-4 shrink-0" />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  )
}

export function Modal({
  open,
  title,
  onClose,
  children,
}: {
  open: boolean
  title: string
  onClose: () => void
  children: React.ReactNode
}) {
  if (!open) return null
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-navy-950/60 p-4 backdrop-blur-sm">
      <div className="card w-full max-w-lg p-6 shadow-soft">
        <div className="mb-4 flex items-center justify-between gap-2">
          <h3 className="text-lg font-semibold text-navy-900 dark:text-white">{title}</h3>
          <button
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        {children}
      </div>
    </div>
  )
}

export function HighlightedText({ text, keywords }: { text: string; keywords: KeywordHit[] }) {
  if (!text) return null
  if (!keywords || keywords.length === 0) return <span>{text}</span>

  const uniqueTerms = Array.from(
    new Map(keywords.map((k) => [k.term.toLowerCase(), k])).values(),
  ).sort((a, b) => b.term.length - a.term.length)

  const escaped = uniqueTerms.map((k) => k.term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  const regex = new RegExp(`(${escaped.join('|')})`, 'gi')
  const parts = text.split(regex)

  const catColor: Record<string, string> = {
    Objective: 'bg-brand-100 text-brand-700 dark:bg-blue-900/60 dark:text-blue-200',
    Functional: 'bg-teal-100 text-teal-800 dark:bg-teal-900/60 dark:text-teal-200',
    'Non-functional': 'bg-lavender-100 text-indigo-700 dark:bg-indigo-900/60 dark:text-indigo-200',
    Constraint: 'bg-slate-200 text-slate-800 dark:bg-slate-700 dark:text-slate-100',
    Ambiguous: 'bg-amber-100 text-amber-900 dark:bg-amber-900/60 dark:text-amber-200',
    Conflict: 'bg-rose-100 text-rose-800 dark:bg-rose-900/60 dark:text-rose-200',
  }

  return (
    <span className="leading-relaxed">
      {parts.map((part, idx) => {
        const hit = uniqueTerms.find((k) => k.term.toLowerCase() === part.toLowerCase())
        if (!hit) return <React.Fragment key={idx}>{part}</React.Fragment>
        return (
          <mark
            key={idx}
            title={`${hit.category}: ${hit.reason}`}
            className={`rounded px-1 py-0.5 font-medium ${catColor[hit.category] || catColor.Functional}`}
          >
            {part}
          </mark>
        )
      })}
    </span>
  )
}
