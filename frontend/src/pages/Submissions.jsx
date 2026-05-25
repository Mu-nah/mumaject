import { useEffect, useState } from 'react'
import { dsGetSubmissions, dsArchiveSubmission, dsUpdateSubmissionStatus } from '../utils/api'
import toast from '../utils/toast'
import { confirm } from '../utils/confirm'
import { Loader2, Search, Trash2, RefreshCw, ChevronDown, Link2 } from 'lucide-react'
import { formatDistanceToNow } from 'date-fns'

const STATUS_STYLES = {
  pending:     'badge-pending',
  in_progress: 'badge-in_progress',
  completed:   'badge-completed',
  declined:    'badge-declined',
  expired:     'badge-expired',
  archived:    'badge-archived',
}

const StatusBadge = ({ status }) => (
  <span className={STATUS_STYLES[status] || 'badge bg-secondary text-muted-foreground'}>
    {status?.replace('_', ' ')}
  </span>
)

export default function Submissions({ identity, onRequireAuth }) {
  const isProfile = identity?.mode === 'profile'
  const [submissions, setSubmissions] = useState([])
  const [loading,     setLoading]     = useState(true)
  const [search,      setSearch]      = useState('')
  const [status,      setStatus]      = useState('')
  const [page,        setPage]        = useState(1)

  const loadSubmissions = async () => {
    setLoading(true)
    try {
      const res = await dsGetSubmissions({ page, q: search || undefined, status: status || undefined })
      setSubmissions(res.data?.data || res.data || [])
    } catch {
      toast.error('Failed to load submissions')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { loadSubmissions() }, [page, search, status])

  const updateStatus = async (id, next) => {
    try {
      await dsUpdateSubmissionStatus(id, next)
      toast.success(`Marked ${next.replace('_', ' ')}`)
      loadSubmissions()
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to update')
    }
  }

  const archiveSubmission = async (id) => {
    if (!await confirm('Archive this submission?')) return
    try {
      await dsArchiveSubmission(id)
      toast.success('Archived')
      loadSubmissions()
    } catch {
      toast.error('Failed to archive')
    }
  }

  const copySignerLink = async (token) => {
    const url = `${window.location.origin}/sign/${token}`
    try { await navigator.clipboard.writeText(url); toast.success('Signer link copied') }
    catch { toast.error('Could not copy link') }
  }

  return (
    <div className="animate-fade-up py-8">
      {/* Header */}
      <div className="mb-8 flex items-center justify-between gap-4">
        <div>
          <h1 className="section-title">Submissions</h1>
          <p className="mt-1 text-sm text-muted-foreground">Track all sent documents and update signing progress</p>
        </div>
        <button onClick={loadSubmissions} className="btn-secondary shrink-0">
          <RefreshCw className="h-4 w-4" />
          Refresh
        </button>
      </div>

      {/* Filters */}
      <div className="mb-6 flex flex-col gap-3 sm:flex-row">
        <div className="relative flex-1">
          <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <input
            className="input pl-10"
            placeholder="Search submissions…"
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(1) }}
          />
        </div>
        <div className="relative">
          <select
            className="input min-w-40 appearance-none pr-8"
            value={status}
            onChange={(e) => { setStatus(e.target.value); setPage(1) }}
          >
            <option value="">All Status</option>
            <option value="pending">Pending</option>
            <option value="in_progress">In Progress</option>
            <option value="completed">Completed</option>
            <option value="declined">Declined</option>
            <option value="expired">Expired</option>
            <option value="archived">Archived</option>
          </select>
          <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        </div>
      </div>

      {/* Table */}
      {loading ? (
        <div className="flex items-center justify-center py-20">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      ) : submissions.length === 0 ? (
        <div className="py-20 text-center">
          <p className="font-display text-muted-foreground">No submissions found</p>
        </div>
      ) : (
        <div className="card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-sm">
              <thead>
                <tr className="border-b border-border bg-secondary/50">
                  {['DOCUMENT', 'SIGNERS', 'STATUS', 'SENT', 'ACTIONS'].map((h, i) => (
                    <th
                      key={h}
                      className={`px-5 py-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground ${i === 4 ? 'text-right' : 'text-left'}`}
                    >
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {submissions.map((sub) => (
                  <tr key={sub.id} className="transition-smooth hover:bg-secondary/30">
                    <td className="px-5 py-4">
                      <p className="max-w-48 truncate font-semibold text-foreground">
                        {sub.template?.name || `Submission #${sub.id}`}
                      </p>
                    </td>
                    <td className="px-5 py-4">
                      <div className="space-y-0.5">
                        {sub.submitters?.slice(0, 3).map((s) => (
                          <div key={s.id} className="flex items-center gap-2 text-xs">
                            <p className="max-w-44 truncate text-muted-foreground">{s.name || s.email}</p>
                            <span className="rounded-full bg-secondary px-2 py-0.5 text-[10px] text-foreground">
                              {s.status || 'pending'}
                            </span>
                            {s.token && (
                              <button
                                onClick={() => copySignerLink(s.token)}
                                className="rounded p-0.5 text-muted-foreground hover:text-foreground"
                                title="Copy signer link"
                              >
                                <Link2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        ))}
                        {sub.submitters?.length > 3 && (
                          <p className="text-xs text-muted-foreground">+{sub.submitters.length - 3} more</p>
                        )}
                      </div>
                    </td>
                    <td className="px-5 py-4"><StatusBadge status={sub.status} /></td>
                    <td className="px-5 py-4 font-mono text-xs text-muted-foreground">
                      {sub.created_at ? formatDistanceToNow(new Date(sub.created_at), { addSuffix: true }) : '-'}
                    </td>
                    <td className="px-5 py-4">
                      <div className="flex items-center justify-end gap-2">
                        <button onClick={() => updateStatus(sub.id, 'in_progress')} className="btn-secondary px-2.5 py-1 text-xs">In Progress</button>
                        <button onClick={() => updateStatus(sub.id, 'completed')}   className="btn-secondary px-2.5 py-1 text-xs">Complete</button>
                        <button onClick={() => updateStatus(sub.id, 'declined')}    className="btn-secondary px-2.5 py-1 text-xs">Decline</button>
                        <button
                          onClick={() => archiveSubmission(sub.id)}
                          className="rounded-lg p-1.5 text-muted-foreground transition-smooth hover:bg-destructive/10 hover:text-destructive"
                          title="Archive"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Pagination */}
          <div className="flex items-center justify-between border-t border-border bg-secondary/30 px-5 py-3">
            <button
              onClick={() => setPage(Math.max(1, page - 1))}
              disabled={page === 1}
              className="btn-secondary px-3 py-1.5 text-xs"
            >
              Previous
            </button>
            <span className="font-mono text-xs text-muted-foreground">Page {page}</span>
            <button
              onClick={() => setPage(page + 1)}
              disabled={submissions.length < 10}
              className="btn-secondary px-3 py-1.5 text-xs"
            >
              Next
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
