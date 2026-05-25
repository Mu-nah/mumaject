import { useEffect, useState } from 'react'
import { AlertTriangle } from 'lucide-react'
import { _setOpener } from '../utils/confirm'

export default function ConfirmDialog() {
  const [state, setState] = useState(null)  // { title, message, resolve }

  useEffect(() => {
    _setOpener((opts) => setState(opts))
    return () => _setOpener(null)
  }, [])

  const answer = (value) => {
    state?.resolve(value)
    setState(null)
  }

  if (!state) return null

  return (
    <div
      className="fixed inset-0 z-[300] flex items-center justify-center bg-black/40 backdrop-blur-sm p-4"
      onClick={(e) => { if (e.target === e.currentTarget) answer(false) }}
    >
      <div className="w-full max-w-sm rounded-2xl border border-border bg-card p-6 shadow-2xl">
        <div className="mb-4 flex items-start gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-destructive/10">
            <AlertTriangle className="h-5 w-5 text-destructive" />
          </div>
          <div>
            <p className="font-semibold text-foreground">{state.title}</p>
            {state.message && (
              <p className="mt-1 text-sm text-muted-foreground">{state.message}</p>
            )}
          </div>
        </div>
        <div className="flex justify-end gap-2">
          <button
            onClick={() => answer(false)}
            className="btn-secondary px-4 py-2 text-sm"
          >
            Cancel
          </button>
          <button
            onClick={() => answer(true)}
            className="rounded-xl bg-destructive px-4 py-2 text-sm font-semibold text-destructive-foreground transition-smooth hover:bg-destructive/90 active:scale-[0.97]"
          >
            Confirm
          </button>
        </div>
      </div>
    </div>
  )
}
