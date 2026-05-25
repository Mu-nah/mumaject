/* Promise-based confirm dialog — replaces window.confirm */

let _open = null   // setter injected by ConfirmDialog component

export const _setOpener = (fn) => { _open = fn }

export const confirm = (title, message) =>
  new Promise((resolve) => {
    if (!_open) { resolve(window.confirm(message || title)); return }
    _open({ title, message, resolve })
  })
