import { useEffect, useMemo, useState } from 'react'
import { Building2, ChevronDown, Plus, Trash2 } from 'lucide-react'
import toast from '../utils/toast'
import { confirm } from '../utils/confirm'
import {
  listWorkspaces,
  saveWorkspaces,
  getActiveWorkspaceId,
  setActiveWorkspaceId,
} from '../utils/api'

export default function CreateWorkspace({ identity, onRequireAuth, onNavigate }) {
  const isProfile = identity?.mode === 'profile'
  const [workspaces, setWorkspaces] = useState(() => listWorkspaces())
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [activeId, setActiveId] = useState(() => getActiveWorkspaceId() || listWorkspaces()[0]?.id || null)
  const [showCreateModal, setShowCreateModal] = useState(false)

  const activeWorkspace = useMemo(
    () => workspaces.find((item) => item.id === activeId) || null,
    [activeId, workspaces]
  )

  useEffect(() => {
    const items = listWorkspaces()
    setWorkspaces(items)
    setActiveId(getActiveWorkspaceId() || items[0]?.id || null)
  }, [identity?.mode])

  const handleCreate = () => {
    if (!isProfile) {
      onRequireAuth?.('signup')
      return
    }
    if (!name.trim()) {
      toast.error('Workspace name is required')
      return
    }

    const next = workspaces.map((item) => ({ ...item, active: false }))
    const workspace = {
      id: window.crypto?.randomUUID?.() || Date.now().toString(36),
      name: name.trim(),
      description: description.trim(),
      active: true,
      created_at: new Date().toISOString(),
    }

    const updated = [workspace, ...next]
    setWorkspaces(updated)
    setActiveId(workspace.id)
    saveWorkspaces(updated)
    setActiveWorkspaceId(workspace.id)
    setName('')
    setDescription('')
    setShowCreateModal(false)
  }

  const setActiveWorkspace = (id) => {
    const updated = workspaces.map((item) => ({ ...item, active: item.id === id }))
    setWorkspaces(updated)
    setActiveId(id)
    saveWorkspaces(updated)
    setActiveWorkspaceId(id)
  }

  const removeWorkspace = async (id) => {
    if (!await confirm('Delete this workspace?')) return
    const filtered = workspaces.filter((item) => item.id !== id)
    const fallback = filtered[0]?.id || null
    const updated = filtered.map((item, index) => ({ ...item, active: index === 0 }))
    setWorkspaces(updated)
    setActiveId(fallback)
    saveWorkspaces(updated)
    setActiveWorkspaceId(fallback)
  }

  const openCreate = () => {
    if (!isProfile) {
      onRequireAuth?.('signup')
      return
    }
    setShowCreateModal(true)
  }

  return (
    <div className="animate-fade-up max-w-5xl py-6">
      <div className="mb-6 rounded-2xl border border-ink-100 bg-white/70 p-5 dark:border-ink-600 dark:bg-ink-700/50">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <h1 className="section-title">Workspace</h1>
            <p className="mt-1 text-sm text-ink-400">Switch context fast, then create new workspaces when needed.</p>
          </div>
          <div className="grid grid-cols-1 gap-2 sm:flex sm:items-center">
            <button onClick={() => onNavigate?.('signing')} className="btn-secondary w-full justify-center sm:w-auto">
              Back to Tools
            </button>
            <button onClick={openCreate} className="btn-primary w-full justify-center sm:w-auto" disabled={!isProfile}>
              <Plus className="h-4 w-4" />
              New Workspace
            </button>
          </div>
        </div>
      </div>

      {!isProfile && (
        <div className="card mb-6 p-6">
          <p className="text-sm text-ink-500">Workspace requires an account. Guest mode can browse tools, but nothing is saved.</p>
          <button onClick={() => onRequireAuth?.('signup')} className="btn-primary mt-4">
            <Plus className="h-4 w-4" />
            Sign Up
          </button>
        </div>
      )}

      <div className={`card mb-6 p-6 ${!isProfile ? 'opacity-60' : ''}`}>
        <div className="mb-2 flex items-center justify-between">
          <p className="text-xs font-semibold uppercase tracking-wide text-ink-400">Current Workspace</p>
          <span className="rounded-full bg-ink-50 px-2.5 py-1 text-xs text-ink-500 dark:bg-ink-800 dark:text-ink-300">
            {workspaces.length} total
          </span>
        </div>

        <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
          <div>
            <div className="relative">
              <select
                className="input appearance-none pr-10"
                value={activeId || ''}
                onChange={(event) => setActiveWorkspace(event.target.value)}
                disabled={!isProfile || workspaces.length === 0}
              >
                {workspaces.length === 0 ? (
                  <option value="">No workspace yet</option>
                ) : (
                  workspaces.map((workspace) => (
                    <option key={workspace.id} value={workspace.id}>
                      {workspace.name}
                    </option>
                  ))
                )}
              </select>
              <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-400" />
            </div>
            {activeWorkspace && (
              <p className="mt-2 text-xs text-ink-400">
                {activeWorkspace.description || 'No description'}
              </p>
            )}
          </div>
        </div>
      </div>

      {workspaces.length === 0 ? (
        <div className="card flex min-h-[220px] items-center justify-center text-center">
          <div>
            <Building2 className="mx-auto mb-3 h-10 w-10 text-ink-300" />
            <p className="font-display text-ink-500">No workspace yet</p>
            <p className="mt-1 text-sm text-ink-400">Create your first workspace to organize your documents.</p>
          </div>
        </div>
      ) : (
        <div className="card overflow-hidden">
          <div className="border-b border-ink-100 px-5 py-3 text-xs font-semibold uppercase tracking-wide text-ink-400">
            Your Workspaces
          </div>
          <div className="divide-y divide-ink-100">
            {workspaces.map((workspace) => {
              const isActive = workspace.id === activeWorkspace?.id
              return (
                <div
                  key={workspace.id}
                  className={`flex flex-col gap-3 px-5 py-4 transition-colors sm:flex-row sm:items-start sm:justify-between ${
                    isActive ? 'bg-sage-50/60 dark:bg-sage-900/20' : 'hover:bg-ink-50/70 dark:hover:bg-ink-700/60'
                  }`}
                >
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-ink-700 dark:text-ink-100">
                      {workspace.name}
                      {isActive ? <span className="ml-2 rounded-full bg-sage-100 px-2 py-0.5 text-xs text-sage-700">Active</span> : null}
                    </p>
                    <p className="mt-1 text-sm text-ink-500">{workspace.description || 'No description'}</p>
                  </div>
                  <div className="flex items-center gap-2 self-end sm:self-auto">
                    <button
                      onClick={() => setActiveWorkspace(workspace.id)}
                      className={isActive ? 'btn-primary px-3 py-1.5 text-xs' : 'btn-secondary px-3 py-1.5 text-xs'}
                      disabled={isActive}
                    >
                      {isActive ? 'Selected' : 'Switch'}
                    </button>
                    <button
                      onClick={() => removeWorkspace(workspace.id)}
                      className="rounded-lg p-1.5 text-ink-400 transition-colors hover:bg-red-50 hover:text-red-600"
                      title="Delete workspace"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}

      {showCreateModal && (
        <div className="fixed inset-0 z-50 flex items-end bg-ink-900/45 p-3 backdrop-blur-sm sm:items-center sm:justify-center">
          <div className="w-full max-w-lg rounded-2xl border border-ink-100 bg-white p-5 shadow-2xl dark:border-ink-600 dark:bg-ink-700 sm:p-6">
            <h2 className="font-display text-xl font-semibold text-ink-800 dark:text-ink-100">Create New Workspace</h2>
            <p className="mt-1 text-sm text-ink-400">Your documents and submissions will be organized under this workspace.</p>

            <div className="mt-4 space-y-3">
              <div>
                <label className="mb-1.5 block text-sm font-semibold text-ink-600">Workspace Name</label>
                <input
                  className="input"
                  placeholder="e.g. Legal Team"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                />
              </div>
              <div>
                <label className="mb-1.5 block text-sm font-semibold text-ink-600">Description (optional)</label>
                <textarea
                  className="input min-h-[96px] resize-y"
                  placeholder="What will this workspace be used for?"
                  value={description}
                  onChange={(event) => setDescription(event.target.value)}
                />
              </div>
            </div>

            <div className="mt-5 grid grid-cols-1 gap-2 sm:grid-cols-2">
              <button onClick={() => setShowCreateModal(false)} className="btn-secondary w-full justify-center">
                Cancel
              </button>
              <button onClick={handleCreate} className="btn-primary w-full justify-center">
                <Plus className="h-4 w-4" />
                Create Workspace
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
