import { useEffect, useState } from 'react'
import { X, CheckCircle2, XCircle, AlertTriangle, Info } from 'lucide-react'
import { subscribeToasts } from '../utils/toast'

const ICONS = {
  success: <CheckCircle2 className="h-4 w-4 text-green-500 shrink-0" />,
  error:   <XCircle      className="h-4 w-4 text-destructive shrink-0" />,
  warning: <AlertTriangle className="h-4 w-4 text-yellow-500 shrink-0" />,
  default: <Info          className="h-4 w-4 text-primary shrink-0" />,
}

const BAR_COLORS = {
  success: 'bg-green-500',
  error:   'bg-destructive',
  warning: 'bg-yellow-500',
  default: 'bg-primary',
}

function Toast({ id, message, type, icon, onDismiss }) {
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    const t = requestAnimationFrame(() => setVisible(true))
    return () => cancelAnimationFrame(t)
  }, [])

  const barColor = BAR_COLORS[type] || BAR_COLORS.default
  const renderedIcon = icon
    ? <span className="shrink-0 text-base leading-none">{icon}</span>
    : ICONS[type] || ICONS.default

  return (
    <div
      className={`relative overflow-hidden rounded-xl border border-border bg-card shadow-lg transition-all duration-300 ${
        visible ? 'translate-x-0 opacity-100' : 'translate-x-8 opacity-0'
      }`}
      style={{ minWidth: '280px', maxWidth: '380px' }}
    >
      <div className={`h-0.5 w-full ${barColor}`} />
      <div className="flex items-start gap-3 px-4 py-3">
        {renderedIcon}
        <p className="flex-1 text-sm text-foreground leading-snug">{message}</p>
        <button
          onClick={() => onDismiss(id)}
          className="shrink-0 rounded p-0.5 text-muted-foreground hover:text-foreground transition-colors"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  )
}

export default function AppToaster() {
  const [toasts, setToasts] = useState([])

  useEffect(() => subscribeToasts(setToasts), [])

  if (toasts.length === 0) return null

  return (
    <div className="fixed top-4 right-4 z-[200] flex flex-col gap-2 pointer-events-none">
      {toasts.map((t) => (
        <div key={t.id} className="pointer-events-auto">
          <Toast {...t} onDismiss={(id) => {
            import('../utils/toast').then(({ default: toast }) => toast.dismiss(id))
          }} />
        </div>
      ))}
    </div>
  )
}
