import { createContext, useCallback, useContext, useState } from 'react'
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react'

type ToastKind = 'success' | 'error' | 'info'
interface ToastItem {
  id: number
  kind: ToastKind
  message: string
}

interface ToastCtx {
  push: (message: string, kind?: ToastKind) => void
}

const ToastContext = createContext<ToastCtx | null>(null)

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([])

  const push = useCallback((message: string, kind: ToastKind = 'info') => {
    const id = Date.now() + Math.floor(Math.random() * 1000)
    setItems((prev) => [...prev, { id, kind, message }])
    setTimeout(() => {
      setItems((prev) => prev.filter((x) => x.id !== id))
    }, 3500)
  }, [])

  const remove = (id: number) => setItems((prev) => prev.filter((x) => x.id !== id))

  return (
    <ToastContext.Provider value={{ push }}>
      {children}
      <div className="fixed bottom-4 right-4 z-50 flex max-w-sm flex-col gap-2">
        {items.map((t) => {
          const Icon = t.kind === 'success' ? CheckCircle2 : t.kind === 'error' ? AlertCircle : Info
          const cls =
            t.kind === 'success'
              ? 'border-teal-200 bg-white text-teal-800 dark:border-teal-900 dark:bg-[#131936] dark:text-teal-300'
              : t.kind === 'error'
                ? 'border-rose-200 bg-white text-rose-800 dark:border-rose-900 dark:bg-[#131936] dark:text-rose-300'
                : 'border-brand-100 bg-white text-navy-900 dark:border-blue-900 dark:bg-[#131936] dark:text-blue-200'
          return (
            <div key={t.id} className={`flex items-start gap-2 rounded-lg border px-3.5 py-2.5 text-sm shadow-soft ${cls}`}>
              <Icon className="mt-0.5 h-4 w-4 shrink-0" />
              <span className="flex-1">{t.message}</span>
              <button onClick={() => remove(t.id)} className="text-slate-400 hover:text-slate-600" aria-label="Dismiss">
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )
        })}
      </div>
    </ToastContext.Provider>
  )
}

export function useToast() {
  const ctx = useContext(ToastContext)
  if (!ctx) return { push: () => {} }
  return ctx
}
