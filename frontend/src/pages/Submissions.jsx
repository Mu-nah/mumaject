import { useEffect, useState } from 'react'
import { dsGetSubmissions, dsArchiveSubmission, dsUpdateSubmissionStatus } from '../utils/api'
import toast from 'react-hot-toast'
import { Loader2, Search, Trash2, RefreshCw, ChevronDown, Link2 } from 'lucide-react'
import { formatDistanceToNow } from 'date-fns'

const StatusBadge = ({ status }) => {
  const styles = {
    pending: 'badge-pending',
    in_progress: 'badge bg-blue-100 text-blue-700',
    completed: 'badge-completed',
    declined: 'badge-declined',
    expired: 'badge-expired',
    archived: 'badge bg-ink-200 text-ink-600',
  }

  return <span className={styles[status] || 'badge bg-ink-100 text-ink-500'}>{status?.replace('_', ' ')}</span>
}

export default function Submissions({ identity, onRequireAuth }) {
  const isProfile = identity?.mode === 'profile'
  const [submissions, setSubmissions] = useState([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('')
  const [page, setPage] = useState(1)

  const loadSubmissions = async () => {
    if (!isProfile) {
      setSubmissions([])
      setLoading(false)
      return
    }
    setLoading(true)
    try {
      const response = await dsGetSubmissions({ page, q: search || undefined, status: status || undefined })
      setSubmissions(response.data?.data || response.data || [])
    } catch {
      toast.error('Failed to load submissions')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadSubmissions()
  }, [page, search, status, isProfile])

  const updateStatus = async (id, nextStatus) => {
    try {
      await dsUpdateSubmissionStatus(id, nextStatus)
      toast.success(`Submission marked ${nextStatus.replace('_', ' ')}`)
      loadSubmissions()
    } catch (error) {
      toast.error(error.response?.data?.detail || 'Failed to update status')
    }
  }

  const archiveSubmission = async (id) => {
    if (!window.confirm('Archive this submission?')) return

    try {
      await dsArchiveSubmission(id)
      toast.success('Submission archived')
      loadSubmissions()
    } catch {
      toast.error('Failed to archive')
    }
  }

  const copySignerLink = async (token) => {
    const url = `${window.location.origin}/sign/${token}`
    try {
      await navigator.clipboard.writeText(url)
      toast.success('Signer link copied')
    } catch {
      toast.error('Could not copy signer link')
    }
  }

  return (
    <div className="animate-fade-up py-8">
      <div className="mb-8 flex items-center justify-between">
        <div>
          <h1 className="section-title">Submissions</h1>
          <p className="mt-1 text-sm text-ink-400">Track all sent documents and update signing progress</p>
        </div>
        <button onClick={loadSubmissions} className="btn-secondary" disabled={!isProfile}>
          <RefreshCw className="h-4 w-4" />
          Refresh
        </button>
      </div>

      {!isProfile && (
        <div className="card mb-6 p-4">
          <p className="text-sm text-ink-500">Guest mode is active. Submissions history is available after you sign in.</p>
          <button onClick={() => onRequireAuth?.('login')} className="btn-primary mt-3">
            Sign In
          </button>
        </div>
      )}

      <div className="mb-6 flex flex-col gap-3 sm:flex-row">
        <div className="relative flex-1">
          <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-300" />
          <input
            className="input pl-10"
            placeholder="Search submissions..."
            value={search}
            onChange={(event) => {
              setSearch(event.target.value)
              setPage(1)
            }}
          />
        </div>
        <div className="relative">
          <select
            className="input min-w-40 appearance-none pr-8"
            value={status}
            onChange={(event) => {
              setStatus(event.target.value)
              setPage(1)
            }}
          >
            <option value="">All Status</option>
            <option value="pending">Pending</option>
            <option value="in_progress">In Progress</option>
            <option value="completed">Completed</option>
            <option value="declined">Declined</option>
            <option value="expired">Expired</option>
            <option value="archived">Archived</option>
          </select>
          <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-400" />
        </div>
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-20">
          <Loader2 className="h-6 w-6 animate-spin text-ink-400" />
        </div>
      ) : submissions.length === 0 ? (
        <div className="py-20 text-center">
          <p className="font-display text-ink-400">No submissions found</p>
        </div>
      ) : (
        <div className="card overflow-hidden">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-ink-100 bg-ink-50">
                <th className="px-5 py-3 text-left text-xs font-display font-semibold tracking-wide text-ink-500">DOCUMENT</th>
                <th className="px-5 py-3 text-left text-xs font-display font-semibold tracking-wide text-ink-500">SIGNERS</th>
                <th className="px-5 py-3 text-left text-xs font-display font-semibold tracking-wide text-ink-500">STATUS</th>
                <th className="px-5 py-3 text-left text-xs font-display font-semibold tracking-wide text-ink-500">SENT</th>
                <th className="px-5 py-3 text-right text-xs font-display font-semibold tracking-wide text-ink-500">ACTIONS</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-ink-50">
              {submissions.map((submission) => (
                <tr key={submission.id} className="transition-colors hover:bg-ink-50/50">
                  <td className="px-5 py-4">
                    <p className="max-w-48 truncate font-display font-medium text-ink-800">
                      {submission.template?.name || `Submission #${submission.id}`}
                    </p>
                  </td>
                  <td className="px-5 py-4">
                    <div className="space-y-0.5">
                      {submission.submitters?.slice(0, 3).map((submitter) => (
                        <div key={submitter.id} className="flex items-center gap-2 text-xs">
                          <p className="max-w-44 truncate text-ink-500">
                            {submitter.name || submitter.email}
                          </p>
                          <span className="rounded-full bg-ink-100 px-2 py-0.5 text-[10px] text-ink-600">
                            {submitter.status || 'pending'}
                          </span>
                          {submitter.token && (
                            <button
                              onClick={() => copySignerLink(submitter.token)}
                              className="rounded p-0.5 text-ink-400 hover:bg-ink-100 hover:text-ink-700"
                              title="Copy signer link"
                            >
                              <Link2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      ))}
                      {submission.submitters?.length > 2 && (
                        <p className="text-xs text-ink-400">+{submission.submitters.length - 3} more</p>
                      )}
                    </div>
                  </td>
                  <td className="px-5 py-4">
                    <StatusBadge status={submission.status} />
                  </td>
                  <td className="px-5 py-4 font-mono text-xs text-ink-400">
                    {submission.created_at
                      ? formatDistanceToNow(new Date(submission.created_at), { addSuffix: true })
                      : '-'}
                  </td>
                  <td className="px-5 py-4">
                    <div className="flex items-center justify-end gap-2">
                      <button
                        onClick={() => updateStatus(submission.id, 'in_progress')}
                        className="btn-secondary px-2.5 py-1 text-xs"
                      >
                        In Progress
                      </button>
                      <button
                        onClick={() => updateStatus(submission.id, 'completed')}
                        className="btn-secondary px-2.5 py-1 text-xs"
                      >
                        Complete
                      </button>
                      <button
                        onClick={() => updateStatus(submission.id, 'declined')}
                        className="btn-secondary px-2.5 py-1 text-xs"
                      >
                        Decline
                      </button>
                      <button
                        onClick={() => archiveSubmission(submission.id)}
                        className="rounded-lg p-1.5 text-ink-400 transition-colors hover:bg-red-50 hover:text-red-600"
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

          <div className="flex items-center justify-between border-t border-ink-100 bg-ink-50 px-5 py-3">
            <button
              onClick={() => setPage(Math.max(1, page - 1))}
              disabled={page === 1}
              className="btn-secondary px-3 py-1.5 text-xs disabled:opacity-40"
            >
              Previous
            </button>
            <span className="font-mono text-xs text-ink-400">Page {page}</span>
            <button
              onClick={() => setPage(page + 1)}
              disabled={submissions.length < 10}
              className="btn-secondary px-3 py-1.5 text-xs disabled:opacity-40"
            >
              Next
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
