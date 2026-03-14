import { useEffect, useMemo, useState } from 'react'
import { Loader2, CheckCircle2, FileText, Download } from 'lucide-react'
import toast from 'react-hot-toast'
import { API_BASE, dsCompleteSigning, dsGetSigningInvite } from '../utils/api'

function parseTokenFromPath() {
  const parts = window.location.pathname.split('/').filter(Boolean)
  if (parts.length >= 2 && parts[0] === 'sign') return parts[1]
  return null
}

export default function SignInvite() {
  const [loading, setLoading] = useState(true)
  const [submitting, setSubmitting] = useState(false)
  const [invite, setInvite] = useState(null)

  const token = useMemo(parseTokenFromPath, [])

  useEffect(() => {
    if (!token) {
      setLoading(false)
      return
    }

    dsGetSigningInvite(token)
      .then((response) => setInvite(response.data))
      .catch((error) => toast.error(error.response?.data?.detail || 'Invite not found'))
      .finally(() => setLoading(false))
  }, [token])

  const complete = async () => {
    if (!token) return
    setSubmitting(true)
    try {
      const response = await dsCompleteSigning(token)
      setInvite((prev) => ({
        ...prev,
        submitter: { ...prev.submitter, status: 'completed', signed_at: response.data?.signed_at || prev.submitter.signed_at },
        submission: { ...prev.submission, status: response.data?.submission_status || 'completed' },
      }))
      toast.success('Signature submitted successfully')
    } catch (error) {
      toast.error(error.response?.data?.detail || 'Could not complete signing')
    } finally {
      setSubmitting(false)
    }
  }

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-ink-50">
        <Loader2 className="h-6 w-6 animate-spin text-ink-500" />
      </div>
    )
  }

  if (!token || !invite) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-ink-50 p-4">
        <div className="card max-w-lg p-8 text-center">
          <p className="font-display text-xl font-semibold text-ink-800">Signing Link Invalid</p>
          <p className="mt-2 text-sm text-ink-500">Please check your invite email and try again.</p>
        </div>
      </div>
    )
  }

  const isDone = invite.submitter?.status === 'completed'

  return (
    <div className="min-h-screen bg-ink-50 px-4 py-10">
      <div className="mx-auto max-w-3xl space-y-6">
        <div className="card p-6">
          <p className="font-display text-2xl font-bold text-ink-800">Signature Request</p>
          <p className="mt-1 text-sm text-ink-500">You were invited to sign this document.</p>
        </div>

        <div className="card p-6">
          <div className="mb-4 flex items-start justify-between gap-4">
            <div>
              <p className="text-xs uppercase tracking-wide text-ink-400">Document</p>
              <p className="font-display text-lg font-semibold text-ink-800">{invite.template?.name}</p>
            </div>
            <a className="btn-secondary" href={`${API_BASE}${invite.template?.download_url}`} target="_blank" rel="noreferrer">
              <Download className="h-4 w-4" />
              Open PDF
            </a>
          </div>

          <div className="rounded-xl bg-ink-50 p-4">
            <p className="text-sm text-ink-600"><span className="font-semibold">Signer:</span> {invite.submitter?.name || invite.submitter?.email}</p>
            <p className="mt-1 text-sm text-ink-600"><span className="font-semibold">Email:</span> {invite.submitter?.email}</p>
            {invite.submission?.message && (
              <p className="mt-3 text-sm text-ink-700"><span className="font-semibold">Message:</span> {invite.submission.message}</p>
            )}
          </div>

          {isDone ? (
            <div className="mt-5 flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-emerald-700">
              <CheckCircle2 className="h-4 w-4" />
              You have completed signing.
            </div>
          ) : (
            <button onClick={complete} disabled={submitting} className="btn-primary mt-5 w-full justify-center py-3">
              {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileText className="h-4 w-4" />}
              {submitting ? 'Submitting Signature...' : 'I Have Signed This Document'}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
