/* Custom toast — drop-in replacement for react-hot-toast */

let _toasts = []
let _listeners = []
let _uid = 0

const _broadcast = () => _listeners.forEach((fn) => fn([..._toasts]))

const _add = (message, type, opts = {}) => {
  const id = String(++_uid)
  const duration = opts.duration ?? (type === 'error' ? 5000 : 4000)
  _toasts = [{ id, message, type, icon: opts.icon }, ..._toasts.slice(0, 4)]
  _broadcast()
  if (duration > 0) setTimeout(() => _remove(id), duration)
  return id
}

const _remove = (id) => {
  _toasts = _toasts.filter((t) => t.id !== id)
  _broadcast()
}

/* subscribe — returns unsubscribe fn */
export const subscribeToasts = (fn) => {
  _listeners.push(fn)
  fn([..._toasts])
  return () => { _listeners = _listeners.filter((l) => l !== fn) }
}

/* API matches react-hot-toast */
const toast = (message, opts = {}) => _add(message, 'default', opts)
toast.success  = (msg, opts) => _add(msg, 'success', opts)
toast.error    = (msg, opts) => _add(msg, 'error',   opts)
toast.warning  = (msg, opts) => _add(msg, 'warning', opts)
toast.dismiss  = (id) => { if (id) _remove(id); else { _toasts = []; _broadcast() } }
toast.remove   = toast.dismiss

export default toast
