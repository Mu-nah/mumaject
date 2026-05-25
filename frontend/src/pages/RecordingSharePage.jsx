import { useEffect, useRef, useState } from 'react'
import { Clock, Sparkles, ListChecks, Mic, Lock } from 'lucide-react'
import { formatDistanceToNow } from 'date-fns'
import { sbGetRecordingShare } from '../utils/supabase'
import { supabase } from '../utils/supabase'

const fmtDuration = (secs) => {
  const s = Math.floor(secs || 0)
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
}

export default function RecordingSharePage() {
  const token = window.location.pathname.split('/share/recording/')[1]?.split('/')[0]

  const [share,    setShare]    = useState(null)
  const [loading,  setLoading]  = useState(true)
  const [error,    setError]    = useState(null)
  const [tab,      setTab]      = useState('notes')
  const [checked,  setChecked]  = useState({})
  const audioRef = useRef(null)

  useEffect(() => {
    if (!token) { setError('Invalid share link'); setLoading(false); return }
    ;(async () => {
      try {
        const data = await sbGetRecordingShare(token)
        if (!data) { setError('This link is invalid or has expired'); setLoading(false); return }
        if (!data.recording) { setError('Recording no longer available'); setLoading(false); return }

        // Workspace permission: viewer must be authenticated and in the workspace
        if (data.permission === 'workspace') {
          const { data: { session } } = await supabase.auth.getSession()
          if (!session) { setError('workspace_auth'); setLoading(false); return }

          const userId = session.user.id
          const wsId   = data.workspace_id

          // Check if viewer is owner or member of workspace
          const { data: membership } = await supabase
            .from('workspace_members')
            .select('user_id')
            .eq('workspace_id', wsId)
            .eq('user_id', userId)
            .maybeSingle()

          const { data: ownership } = await supabase
            .from('workspaces')
            .select('id')
            .eq('id', wsId)
            .eq('owner_id', userId)
            .maybeSingle()

          if (!membership && !ownership) { setError('workspace_denied'); setLoading(false); return }
        }

        setShare(data)
      } catch (err) {
        setError(err.message || 'Failed to load recording')
      } finally {
        setLoading(false)
      }
    })()
  }, [token])

  if (loading) return (
    <div className="flex min-h-screen items-center justify-center bg-background">
      <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent" />
    </div>
  )

  if (error === 'workspace_auth') return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-background px-4 text-center">
      <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-primary/10">
        <Lock className="h-8 w-8 text-primary" />
      </div>
      <h1 className="text-xl font-bold text-foreground">Sign in required</h1>
      <p className="text-sm text-muted-foreground">This recording is restricted to workspace teammates. Sign in to access it.</p>
      <a href="/" className="mt-2 rounded-xl bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground hover:opacity-90">
        Go to Muma Office
      </a>
    </div>
  )

  if (error === 'workspace_denied') return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-background px-4 text-center">
      <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-destructive/10">
        <Lock className="h-8 w-8 text-destructive" />
      </div>
      <h1 className="text-xl font-bold text-foreground">Access denied</h1>
      <p className="text-sm text-muted-foreground">You must be a member of this workspace to view this recording.</p>
      <a href="/" className="mt-2 rounded-xl bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground hover:opacity-90">
        Go to Muma Office
      </a>
    </div>
  )

  if (error) return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-background px-4 text-center">
      <Mic className="h-12 w-12 text-muted-foreground/40" />
      <h1 className="text-xl font-bold text-foreground">Recording not found</h1>
      <p className="text-sm text-muted-foreground">{error}</p>
      <a href="/" className="mt-2 rounded-xl bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground hover:opacity-90">
        Go to Muma Office
      </a>
    </div>
  )

  const rec     = share.recording
  const aiData  = rec.ai_summary ? { summary: rec.ai_summary, action_items: rec.ai_action_items || [], topics: rec.ai_topics || [] } : null

  return (
    <div className="min-h-screen bg-background text-foreground">
      {/* Header */}
      <header className="sticky top-0 z-10 border-b border-border bg-card/80 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between px-4 sm:px-6">
          <div className="flex items-center gap-3">
            <img src="/muma-suite-logo.svg" alt="Muma Office" className="h-8 w-auto" onError={(e) => { e.target.style.display = 'none' }} />
            <span className="font-bold text-foreground">Muma <span className="text-primary">Office</span></span>
          </div>
          <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
            share.permission === 'anyone'
              ? 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400'
              : 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400'
          }`}>
            {share.permission === 'anyone' ? 'Public' : 'Workspace only'}
          </span>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
        {/* Recording header */}
        <div className="mb-6">
          <h1 className="text-2xl font-bold text-foreground">{rec.title}</h1>
          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
            <span className="flex items-center gap-1"><Clock className="h-3.5 w-3.5" />{fmtDuration(rec.duration)}</span>
            <span className="capitalize">{rec.source || 'mic'}</span>
            <span>{rec.created_at ? formatDistanceToNow(new Date(rec.created_at), { addSuffix: true }) : ''}</span>
            {aiData && (
              <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 text-xs font-semibold text-primary">
                <Sparkles className="h-3 w-3" />AI Notes
              </span>
            )}
          </div>
        </div>

        <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
          {/* Left — notes / transcript */}
          <div className="space-y-4">
            {/* Tabs */}
            <div className="flex border-b border-border">
              {['notes', 'transcript'].map((t) => (
                <button
                  key={t}
                  onClick={() => setTab(t)}
                  className={`border-b-2 px-4 py-2 text-sm font-semibold capitalize transition-colors ${
                    tab === t ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>

            {tab === 'notes' && (
              <div className="rounded-2xl border border-border bg-card p-6">
                {aiData ? (
                  <div className="space-y-5">
                    <div>
                      <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Summary</p>
                      <p className="text-sm leading-relaxed text-foreground">{aiData.summary}</p>
                    </div>
                    {aiData.topics?.length > 0 && (
                      <div>
                        <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Topics</p>
                        <div className="flex flex-wrap gap-2">
                          {aiData.topics.map((t) => (
                            <span key={t} className="rounded-full border border-border bg-secondary px-3 py-0.5 text-xs">{t}</span>
                          ))}
                        </div>
                      </div>
                    )}
                    {aiData.action_items?.length > 0 && (
                      <div>
                        <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                          <ListChecks className="h-3.5 w-3.5" />Action Items
                        </p>
                        <ul className="space-y-2">
                          {aiData.action_items.map((item, i) => (
                            <li
                              key={i}
                              onClick={() => setChecked((p) => ({ ...p, [i]: !p[i] }))}
                              className="flex cursor-pointer items-start gap-3 rounded-xl border border-border px-4 py-3 hover:bg-secondary/50"
                            >
                              <div className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                                checked[i] ? 'border-primary bg-primary text-primary-foreground' : 'border-muted-foreground/40'
                              }`}>
                                {checked[i] && <svg className="h-3 w-3" viewBox="0 0 12 12" fill="none"><path d="M2 6l3 3 5-5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>}
                              </div>
                              <span className={`text-sm ${checked[i] ? 'text-muted-foreground line-through' : 'text-foreground'}`}>{item}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="py-8 text-center text-sm text-muted-foreground">No AI notes for this recording.</div>
                )}
              </div>
            )}

            {tab === 'transcript' && (
              <div className="rounded-2xl border border-border bg-card p-6">
                {rec.transcript
                  ? <p className="whitespace-pre-wrap text-sm leading-relaxed text-muted-foreground">{rec.transcript}</p>
                  : <p className="py-8 text-center text-sm text-muted-foreground">No transcript available.</p>
                }
              </div>
            )}
          </div>

          {/* Right — audio */}
          <div className="space-y-4">
            <div className="rounded-2xl border border-border bg-card p-5">
              <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Audio Playback</p>
              <audio ref={audioRef} src={share.audio_url} controls preload="auto" className="w-full" />
              <div className="mt-4 space-y-2 text-sm">
                {[
                  ['Duration', fmtDuration(rec.duration)],
                  ['Source',   (rec.source || 'mic').charAt(0).toUpperCase() + (rec.source || 'mic').slice(1)],
                  ['Recorded', rec.created_at ? new Date(rec.created_at).toLocaleString() : '—'],
                ].map(([label, value]) => (
                  <div key={label} className="flex justify-between">
                    <span className="text-muted-foreground">{label}</span>
                    <span className="font-medium">{value}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-2xl border border-border bg-card p-5 text-center">
              <p className="text-xs text-muted-foreground">Shared via</p>
              <a href="/" className="mt-1 block font-bold text-primary hover:underline">Muma Office</a>
              <p className="mt-1 text-xs text-muted-foreground">Record, transcribe & share meetings</p>
            </div>
          </div>
        </div>
      </main>
    </div>
  )
}
