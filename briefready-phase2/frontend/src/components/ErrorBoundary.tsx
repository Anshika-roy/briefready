import React from 'react'
import { AlertCircle } from 'lucide-react'

interface State {
  hasError: boolean
  message: string
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { hasError: false, message: '' }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error.message || 'Unexpected rendering error.' }
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-[#f6f7fb] p-6 dark:bg-[#0b1026]">
          <div className="card max-w-md p-6 text-center">
            <AlertCircle className="mx-auto mb-3 h-8 w-8 text-rose-500" />
            <h2 className="text-lg font-semibold text-navy-900 dark:text-white">Something went wrong</h2>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">{this.state.message}</p>
            <button onClick={() => window.location.reload()} className="btn-primary mt-4">
              Reload application
            </button>
          </div>
        </div>
      )
    }
    return this.props.children
  }
}
