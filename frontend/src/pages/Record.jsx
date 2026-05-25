import { useEffect, useRef, useState, useCallback } from 'react'
import toast from '../utils/toast'
import {
  Mic, Monitor, Square, Play, Trash2, X,
  Loader2, RefreshCw, Clock, LogIn,
  Sparkles, ListChecks, Share2, Link2, Globe, Users, Check,
} from 'lucide-react'
import { formatDistanceToNow } from 'date-fns'
import {
  sbListRecordings, sbSaveRecording, sbGetRecordingUrl,
  sbDeleteRecording, sbUpdateRecordingAI,
  sbCreateRecordingShare, sbGetRecordingShares, sbDeleteRecordingShare,
  sbGetWorkspaces,
} from '../utils/supabase'
import { aiSummarizeTranscript, aiTranscribeAudio } from '../utils/api'
import { confirm } from '../utils/confirm'

const fmtDuration = (secs) => {
  const s = Math.floor(secs || 0)
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
}

/* ══════════════════════════════
   Recording detail modal
══════════════════════════════ */
function RecordingModal({ rec, onClose, onDelete, onAiUpdate, identity, autoOpenShare = false }) {
  const [activeTab,      setActiveTab]      = useState('notes')
  const [loadingUrl,     setLoadingUrl]     = useState(false)
  const [audioUrl,       setAudioUrl]       = useState(null)
  const [summarizing,    setSummarizing]    = useState(false)
  const [checked,        setChecked]        = useState({})
  const [aiData,         setAiData]         = useState(
    rec.ai_summary
      ? { summary: rec.ai_summary, action_items: rec.ai_action_items || [], topics: rec.ai_topics || [] }
      : null,
  )
  const [showShare,      setShowShare]      = useState(autoOpenShare)
  const [shares,         setShares]         = useState([])
  const [sharesLoading,  setSharesLoading]  = useState(false)
  const [sharePerm,      setSharePerm]      = useState('anyone')
  const [shareWsId,      setShareWsId]      = useState('')
  const [workspaces,     setWorkspaces]     = useState([])
  const [creating,       setCreating]       = useState(false)
  const [copiedId,       setCopiedId]       = useState(null)
  const audioRef = useRef(null)

  /* Load audio on mount */
  useEffect(() => {
    let cancelled = false
    setLoadingUrl(true)
    sbGetRecordingUrl(rec.storage_path)
      .then((url) => { if (!cancelled) setAudioUrl(url) })
      .catch(() => toast.error('Could not load audio'))
      .finally(() => { if (!cancelled) setLoadingUrl(false) })
    return () => { cancelled = true }
  }, [rec.storage_path])

  /* Close on Escape */
  useEffect(() => {
    const handler = (e) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [onClose])

  const handleSummarize = async () => {
    if (!rec.transcript) return toast.error('No transcript — record with microphone for live transcription')
    setSummarizing(true)
    try {
      const res  = await aiSummarizeTranscript(rec.transcript, rec.title)
      const data = res.data
      setAiData(data)
      await sbUpdateRecordingAI(rec.id, data)
      onAiUpdate?.(rec.id, data)
    } catch (err) {
      toast.error(err.response?.data?.detail || 'AI summary failed — check ANTHROPIC_API_KEY')
    } finally {
      setSummarizing(false)
    }
  }

  /* Load shares + workspaces when share panel opens */
  useEffect(() => {
    if (!showShare) return
    setSharesLoading(true)
    sbGetRecordingShares(rec.id)
      .then(setShares)
      .catch(() => {})
      .finally(() => setSharesLoading(false))
    if (identity?.userId) {
      sbGetWorkspaces(identity.userId)
        .then(setWorkspaces)
        .catch(() => {})
    }
  }, [showShare, rec.id, identity?.userId])

  const createShare = async () => {
    setCreating(true)
    try {
      const share = await sbCreateRecordingShare({
        recordingId: rec.id,
        storagePath: rec.storage_path,
        permission: sharePerm,
        workspaceId: sharePerm === 'workspace' ? shareWsId : null,
        userId: identity.userId,
      })
      setShares((prev) => [share, ...prev])
      toast.success('Share link created')
    } catch (err) {
      toast.error(err.message || 'Failed to create share link')
    } finally {
      setCreating(false)
    }
  }

  const copyShareLink = async (token, id) => {
    const url = `${window.location.origin}/share/recording/${token}`
    try {
      await navigator.clipboard.writeText(url)
      setCopiedId(id)
      setTimeout(() => setCopiedId(null), 2000)
      toast.success('Link copied')
    } catch {
      toast.error('Could not copy link')
    }
  }

  const removeShare = async (id) => {
    try {
      await sbDeleteRecordingShare(id)
      setShares((prev) => prev.filter((s) => s.id !== id))
      toast.success('Share link deleted')
    } catch {
      toast.error('Failed to delete share')
    }
  }

  const TABS = [{ id: 'notes', label: 'Notes' }, { id: 'transcript', label: 'Transcript' }]

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm"
      onClick={(e) => { if (e.target === e.currentTarget) onClose() }}
    >
      <div className="flex h-[90vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-2xl">

        {/* Modal header */}
        <div className="flex shrink-0 items-start justify-between border-b border-border px-6 py-4">
          <div>
            <h2 className="font-display text-lg font-bold text-foreground">{rec.title}</h2>
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
              <span className="flex items-center gap-1"><Clock className="h-3 w-3" />{fmtDuration(rec.duration)}</span>
              <span className="capitalize">{rec.source || 'mic'}</span>
              <span>{rec.created_at ? formatDistanceToNow(new Date(rec.created_at), { addSuffix: true }) : ''}</span>
              {aiData && (
                <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-semibold text-primary">
                  <Sparkles className="h-2.5 w-2.5" />AI Notes
                </span>
              )}
            </div>
          </div>
          <div className="ml-4 flex shrink-0 items-center gap-1">
            {identity?.mode === 'profile' && (
              <button
                onClick={() => setShowShare((p) => !p)}
                className={`rounded-lg p-1.5 transition-smooth hover:bg-secondary ${showShare ? 'bg-primary/10 text-primary' : 'text-muted-foreground hover:text-foreground'}`}
                title="Share recording"
              >
                <Share2 className="h-5 w-5" />
              </button>
            )}
            <button
              onClick={onClose}
              className="rounded-lg p-1.5 text-muted-foreground transition-smooth hover:bg-secondary hover:text-foreground"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Tabs */}
        <div className="flex shrink-0 border-b border-border bg-secondary/30 px-6">
          {TABS.map((t) => (
            <button
              key={t.id}
              onClick={() => setActiveTab(t.id)}
              className={`border-b-2 px-4 py-2.5 text-sm font-semibold transition-smooth ${
                activeTab === t.id
                  ? 'border-primary text-primary'
                  : 'border-transparent text-muted-foreground hover:text-foreground'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* Two-column body */}
        <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[1fr_320px]">

          {/* Left — Notes / Transcript */}
          <div className="overflow-y-auto p-6 lg:border-r lg:border-border">
            {activeTab === 'notes' && (
              <>
                {aiData ? (
                  <div className="space-y-6">
                    <div>
                      <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Summary</p>
                      <p className="text-sm leading-relaxed text-foreground">{aiData.summary}</p>
                    </div>

                    {aiData.topics?.length > 0 && (
                      <div>
                        <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Topics</p>
                        <div className="flex flex-wrap gap-2">
                          {aiData.topics.map((t) => (
                            <span key={t} className="rounded-full border border-border bg-secondary px-3 py-0.5 text-xs text-foreground">
                              {t}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}

                    {aiData.action_items?.length > 0 && (
                      <div>
                        <p className="mb-3 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                          <ListChecks className="h-3.5 w-3.5" />Action Items
                        </p>
                        <ul className="space-y-2">
                          {aiData.action_items.map((item, i) => (
                            <li
                              key={i}
                              onClick={() => setChecked((p) => ({ ...p, [i]: !p[i] }))}
                              className="flex cursor-pointer items-start gap-3 rounded-xl border border-border bg-secondary/30 px-4 py-3 transition-smooth hover:bg-secondary/60"
                            >
                              <div className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-smooth ${
                                checked[i] ? 'border-primary bg-primary text-primary-foreground' : 'border-muted-foreground/40'
                              }`}>
                                {checked[i] && (
                                  <svg className="h-3 w-3" viewBox="0 0 12 12" fill="none">
                                    <path d="M2 6l3 3 5-5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                                  </svg>
                                )}
                              </div>
                              <span className={`text-sm leading-snug ${checked[i] ? 'text-muted-foreground line-through' : 'text-foreground'}`}>
                                {item}
                              </span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    <button onClick={handleSummarize} disabled={summarizing} className="btn-secondary text-xs">
                      {summarizing ? <><Loader2 className="h-3 w-3 animate-spin" />Regenerating…</> : <><RefreshCw className="h-3 w-3" />Regenerate Notes</>}
                    </button>
                  </div>
                ) : (
                  <div className="flex h-full flex-col items-center justify-center gap-4 py-12 text-center">
                    <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-primary/10">
                      <Sparkles className="h-7 w-7 text-primary" />
                    </div>
                    <div>
                      <p className="font-semibold text-foreground">No AI notes yet</p>
                      <p className="mt-1 text-sm text-muted-foreground">
                        {rec.transcript
                          ? 'Generate a summary, action items, and key topics.'
                          : 'Record with microphone to get a transcript first.'}
                      </p>
                    </div>
                    {rec.transcript && (
                      <button onClick={handleSummarize} disabled={summarizing} className="btn-primary">
                        {summarizing
                          ? <><Loader2 className="h-4 w-4 animate-spin" />Generating…</>
                          : <><Sparkles className="h-4 w-4" />Generate AI Notes</>}
                      </button>
                    )}
                  </div>
                )}
              </>
            )}

            {activeTab === 'transcript' && (
              rec.transcript
                ? <p className="whitespace-pre-wrap text-sm leading-relaxed text-muted-foreground">{rec.transcript}</p>
                : <p className="py-12 text-center text-sm text-muted-foreground">No transcript — record with microphone for live transcription.</p>
            )}
          </div>

          {/* Right — Audio + metadata */}
          <div className="overflow-y-auto border-t border-border bg-secondary/20 p-6 lg:border-t-0">
            <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Audio Playback</p>
            <div className="rounded-xl border border-border bg-card p-4">
              {loadingUrl ? (
                <div className="flex items-center justify-center gap-2 py-3 text-sm text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin" />Loading audio…
                </div>
              ) : (
                <audio
                  ref={audioRef}
                  src={audioUrl || undefined}
                  controls
                  preload="auto"
                  className="w-full"
                />
              )}
            </div>

            <div className="mt-5 space-y-2.5 text-sm">
              {[
                ['Duration', fmtDuration(rec.duration)],
                ['Source',   (rec.source || 'mic').charAt(0).toUpperCase() + (rec.source || 'mic').slice(1)],
                ['Recorded', rec.created_at ? new Date(rec.created_at).toLocaleString() : '—'],
              ].map(([label, value]) => (
                <div key={label} className="flex justify-between">
                  <span className="text-muted-foreground">{label}</span>
                  <span className="font-medium text-foreground">{value}</span>
                </div>
              ))}
            </div>

            {/* Share panel */}
            {showShare && (
              <div className="mt-5 border-t border-border pt-5">
                <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Share Recording</p>

                {/* Create new share */}
                <div className="space-y-2.5 rounded-xl border border-border bg-secondary/30 p-3">
                  <div className="flex gap-2">
                    <button
                      onClick={() => setSharePerm('anyone')}
                      className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-smooth ${
                        sharePerm === 'anyone' ? 'border-primary bg-primary/10 text-primary' : 'border-border text-muted-foreground hover:border-primary/50'
                      }`}
                    >
                      <Globe className="h-3.5 w-3.5" />Anyone
                    </button>
                    <button
                      onClick={() => setSharePerm('workspace')}
                      className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-smooth ${
                        sharePerm === 'workspace' ? 'border-primary bg-primary/10 text-primary' : 'border-border text-muted-foreground hover:border-primary/50'
                      }`}
                    >
                      <Users className="h-3.5 w-3.5" />Teammates
                    </button>
                  </div>
                  {sharePerm === 'workspace' && (
                    workspaces.length > 0 ? (
                      <select
                        className="input text-xs"
                        value={shareWsId}
                        onChange={(e) => setShareWsId(e.target.value)}
                      >
                        <option value="">Select workspace…</option>
                        {workspaces.map((ws) => (
                          <option key={ws.id} value={ws.id}>{ws.name}</option>
                        ))}
                      </select>
                    ) : (
                      <p className="text-xs text-muted-foreground">Create a workspace first to restrict access to teammates.</p>
                    )
                  )}
                  <button
                    onClick={createShare}
                    disabled={creating || (sharePerm === 'workspace' && !shareWsId)}
                    className="btn-primary w-full justify-center text-xs"
                  >
                    {creating ? <><Loader2 className="h-3.5 w-3.5 animate-spin" />Creating…</> : <><Link2 className="h-3.5 w-3.5" />Generate Link</>}
                  </button>
                </div>

                {/* Existing shares */}
                {sharesLoading ? (
                  <div className="mt-3 flex items-center justify-center py-3">
                    <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
                  </div>
                ) : shares.length > 0 ? (
                  <div className="mt-3 space-y-2">
                    {shares.map((s) => (
                      <div key={s.id} className="flex items-center gap-2 rounded-lg border border-border bg-card px-3 py-2">
                        {s.permission === 'anyone' ? <Globe className="h-3.5 w-3.5 shrink-0 text-green-500" /> : <Users className="h-3.5 w-3.5 shrink-0 text-blue-500" />}
                        <span className="flex-1 truncate text-xs text-muted-foreground capitalize">{s.permission === 'anyone' ? 'Anyone' : 'Teammates'}</span>
                        <button
                          onClick={() => copyShareLink(s.share_token, s.id)}
                          className="shrink-0 rounded p-1 text-muted-foreground hover:text-foreground"
                          title="Copy link"
                        >
                          {copiedId === s.id ? <Check className="h-3.5 w-3.5 text-green-500" /> : <Link2 className="h-3.5 w-3.5" />}
                        </button>
                        <button
                          onClick={() => removeShare(s.id)}
                          className="shrink-0 rounded p-1 text-muted-foreground hover:text-destructive"
                          title="Delete share"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>
            )}

            <div className="mt-6 border-t border-border pt-5">
              <button
                onClick={() => { onClose(); onDelete(rec.id, rec.storage_path) }}
                className="flex w-full items-center justify-center gap-2 rounded-xl border border-destructive/30 px-4 py-2 text-sm font-medium text-destructive transition-smooth hover:bg-destructive/10"
              >
                <Trash2 className="h-4 w-4" />
                Delete Recording
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

/* ══════════════════════════════
   Compact row card
══════════════════════════════ */
function RecordingRow({ rec, isLoggedIn, onClick, onShare, onDelete }) {
  return (
    <div
      onClick={onClick}
      className="card group flex cursor-pointer items-center gap-3 p-4 transition-smooth hover:shadow-elegant hover:-translate-y-0.5"
    >
      {/* Play icon */}
      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gradient-hero text-primary-foreground shadow-soft">
        <Play className="h-4 w-4 ml-0.5" />
      </div>

      {/* Title + meta */}
      <div className="min-w-0 flex-1">
        <p className="truncate font-semibold text-foreground">{rec.title}</p>
        <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
          <span className="flex items-center gap-1"><Clock className="h-3 w-3" />{fmtDuration(rec.duration)}</span>
          <span className="capitalize">{rec.source || 'mic'}</span>
          <span>{rec.created_at ? formatDistanceToNow(new Date(rec.created_at), { addSuffix: true }) : ''}</span>
          {rec.transcript && (
            <span className="text-primary">Transcript</span>
          )}
        </div>
      </div>

      {/* Action buttons — stop propagation so clicking them doesn't open modal */}
      <div className="flex shrink-0 items-center gap-1" onClick={(e) => e.stopPropagation()}>
        {isLoggedIn && (
          <button
            onClick={(e) => { e.stopPropagation(); onShare() }}
            title="Share recording"
            className="rounded-lg p-1.5 text-muted-foreground transition-smooth hover:bg-secondary hover:text-foreground"
          >
            <Share2 className="h-4 w-4" />
          </button>
        )}
        <button
          onClick={(e) => { e.stopPropagation(); onDelete(rec.id, rec.storage_path) }}
          title="Delete recording"
          className="rounded-lg p-1.5 text-muted-foreground transition-smooth hover:bg-destructive/10 hover:text-destructive"
        >
          <Trash2 className="h-4 w-4" />
        </button>
      </div>
    </div>
  )
}

/* ══════════════════════════════
   Main Record page
══════════════════════════════ */
export default function Record({ identity, onRequireAuth }) {
  const isLoggedIn = identity?.mode === 'profile'

  const [source,      setSource]      = useState('mic')
  const [recording,   setRecording]   = useState(false)
  const [uploading,   setUploading]   = useState(false)
  const [elapsed,     setElapsed]     = useState(0)
  const [title,       setTitle]       = useState('')
  const [transcript,  setTranscript]  = useState('')
  const [interim,     setInterim]     = useState('')
  const [recordings,    setRecordings]    = useState([])
  const [loadingList,   setLoadingList]   = useState(false)
  const [selectedRec,   setSelectedRec]   = useState(null)
  const [shareOnOpen,   setShareOnOpen]   = useState(false)

  const mrRef         = useRef(null)
  const chunksRef     = useRef([])
  const timerRef      = useRef(null)
  const elapsedRef    = useRef(0)
  const speechRef     = useRef(null)
  const transcriptRef = useRef('')   // finalized words
  const interimRef    = useRef('')   // words in-flight (not yet final)
  const recordingRef  = useRef(false) // mirrors `recording` state for closures

  const loadRecordings = useCallback(async () => {
    if (!isLoggedIn) return
    setLoadingList(true)
    try {
      const { data, error } = await sbListRecordings(identity.userId)
      if (error) throw error
      setRecordings(data || [])
    } catch {
      toast.error('Failed to load recordings')
    } finally {
      setLoadingList(false)
    }
  }, [isLoggedIn, identity?.userId])

  useEffect(() => { loadRecordings() }, [loadRecordings])

  const startTimer = () => {
    setElapsed(0); elapsedRef.current = 0
    timerRef.current = setInterval(() => { elapsedRef.current += 1; setElapsed(elapsedRef.current) }, 1000)
  }
  const stopTimer = () => { clearInterval(timerRef.current); timerRef.current = null }

  const startSpeech = () => {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition
    if (!SR) return

    const launch = () => {
      const sr = new SR()
      sr.continuous     = true
      sr.interimResults = true
      sr.maxAlternatives = 1
      sr.lang           = 'en-US'

      sr.onresult = (e) => {
        let newFinal = ''
        let currentInterim = ''
        for (let i = e.resultIndex; i < e.results.length; i++) {
          const t = e.results[i][0].transcript
          if (e.results[i].isFinal) {
            newFinal += t + ' '
          } else {
            currentInterim += t
          }
        }
        if (newFinal.trim()) {
          transcriptRef.current = (transcriptRef.current
            ? transcriptRef.current + ' ' + newFinal
            : newFinal
          ).trim()
          setTranscript(transcriptRef.current)
        }
        interimRef.current = currentInterim
        setInterim(currentInterim)
      }

      sr.onerror = (e) => {
        // 'no-speech' and 'audio-capture' are non-fatal — recognizer will auto-restart
        if (e.error !== 'no-speech' && e.error !== 'audio-capture') {
          setInterim('')
        }
      }

      sr.onend = () => {
        // Flush any interim text to the finalized buffer before restarting
        // so no words are lost during the brief gap between sessions
        if (interimRef.current.trim()) {
          transcriptRef.current = [transcriptRef.current, interimRef.current]
            .filter(Boolean).join(' ').trim()
          setTranscript(transcriptRef.current)
        }
        interimRef.current = ''
        setInterim('')

        if (recordingRef.current) {
          // Brief delay lets the browser release the audio context before reopening it
          setTimeout(() => {
            if (recordingRef.current) {
              try { launch() } catch {}
            }
          }, 250)
        }
      }

      sr.start()
      speechRef.current = sr
    }

    launch()
  }

  const stopSpeech = () => {
    recordingRef.current = false   // prevent auto-restart in onend
    try { speechRef.current?.stop() } catch {}
    speechRef.current = null
    setInterim('')
  }

  const startRecording = async () => {
    setTranscript(''); transcriptRef.current = ''; interimRef.current = ''; setInterim(''); chunksRef.current = []
    try {
      let stream
      if (source === 'mic') {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true, sampleRate: 44100 },
        })
      } else {
        const display = await navigator.mediaDevices.getDisplayMedia({ audio: true, video: true }).catch(() =>
          navigator.mediaDevices.getDisplayMedia({ video: true, audio: true }),
        )
        try {
          const mic  = await navigator.mediaDevices.getUserMedia({ audio: true })
          const ctx  = new AudioContext()
          const dest = ctx.createMediaStreamDestination()
          ctx.createMediaStreamSource(display).connect(dest)
          ctx.createMediaStreamSource(mic).connect(dest)
          stream = dest.stream
        } catch { stream = display }
      }

      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : ''

      const mr = new MediaRecorder(stream, mimeType ? { mimeType } : {})
      mr.ondataavailable = (e) => { if (e.data.size > 0) chunksRef.current.push(e.data) }
      mr.start(1000)
      mrRef.current = mr
      recordingRef.current = true
      setRecording(true); startTimer()
      if (source === 'mic') startSpeech()
    } catch (err) {
      toast.error(err.name === 'NotAllowedError' ? 'Permission denied' : 'Could not start recording')
    }
  }

  const stopRecording = () => {
    const mr = mrRef.current
    if (!mr) return
    stopSpeech()

    mr.onstop = async () => {
      stopTimer()
      const dur = elapsedRef.current
      // Combine finalized words + any words still in-flight (interim)
      const finalTranscript = [transcriptRef.current, interimRef.current]
        .filter(Boolean).join(' ').trim()

      // Reset UI immediately — don't wait for the upload
      setRecording(false)
      setElapsed(0); elapsedRef.current = 0
      setTranscript(''); transcriptRef.current = ''; interimRef.current = ''
      setInterim('')

      if (!isLoggedIn) {
        mr.stream?.getTracks().forEach((t) => t.stop())
        mrRef.current = null; chunksRef.current = []
        toast.error('Sign in to save recordings')
        onRequireAuth?.('signup')
        return
      }

      const blob = new Blob(chunksRef.current, { type: mr.mimeType || 'audio/webm' })
      const recordingTitle = title.trim() || `Recording ${new Date().toLocaleString()}`
      setTitle('')

      setUploading(true)
      try {
        // Whisper transcription — more accurate than real-time Speech API
        let transcript = finalTranscript
        try {
          const whisperRes = await aiTranscribeAudio(blob, `${recordingTitle}.webm`)
          if (whisperRes.data?.transcript?.trim()) {
            transcript = whisperRes.data.transcript.trim()
          }
        } catch {
          // Whisper unavailable — fall back to real-time transcript
        }

        const saved = await sbSaveRecording({
          userId: identity.userId, title: recordingTitle,
          blob, duration: dur, transcript, source,
        })
        toast.success('Recording saved')

        if (transcript.trim() && saved?.id) {
          try {
            const aiRes = await aiSummarizeTranscript(transcript, recordingTitle)
            await sbUpdateRecordingAI(saved.id, aiRes.data)
          } catch {
            toast.warning('AI summary skipped — check ANTHROPIC_API_KEY in backend/.env')
          }
        }

        loadRecordings()
      } catch (err) {
        toast.error(err?.message || 'Failed to save recording')
      } finally {
        setUploading(false)
      }

      mr.stream?.getTracks().forEach((t) => t.stop())
      mrRef.current = null; chunksRef.current = []
    }

    mr.stop()
  }

  const deleteRecording = async (id, storagePath) => {
    if (!await confirm('Delete this recording?')) return
    try {
      await sbDeleteRecording(id, storagePath)
      toast.success('Deleted')
      setRecordings((prev) => prev.filter((r) => r.id !== id))
      if (selectedRec?.id === id) setSelectedRec(null)
    } catch (err) {
      toast.error(err?.message || 'Failed to delete')
    }
  }

  useEffect(() => () => { stopTimer(); stopSpeech() }, [])

  return (
    <div className="animate-fade-up py-8">
      <div className="mb-8 flex items-center justify-between gap-4">
        <div>
          <h1 className="section-title">Meeting Recorder</h1>
          <p className="mt-1 text-sm text-muted-foreground">Record mic or screen audio — transcribed live</p>
        </div>
        {isLoggedIn && (
          <button onClick={loadRecordings} className="btn-secondary shrink-0" disabled={loadingList}>
            <RefreshCw className="h-4 w-4" />Refresh
          </button>
        )}
      </div>

      {/* Recording card */}
      <div className="card mb-8 p-6">
        <div className="mb-6">
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Audio source</p>
          <div className="inline-flex rounded-xl border border-border bg-secondary p-1">
            {[{ id: 'mic', label: 'Microphone', Icon: Mic }, { id: 'screen', label: 'Screen / Tab', Icon: Monitor }].map(({ id, label, Icon }) => (
              <button
                key={id} disabled={recording} onClick={() => setSource(id)}
                className={`inline-flex items-center gap-2 rounded-lg px-4 py-1.5 text-sm font-semibold transition-smooth disabled:cursor-not-allowed ${
                  source === id ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <Icon className="h-4 w-4" />{label}
              </button>
            ))}
          </div>
        </div>

        <div className="mb-6">
          <label className="mb-1 block text-xs font-medium text-muted-foreground">Recording title</label>
          <input
            className="input" placeholder={`Meeting ${new Date().toLocaleDateString()}`}
            value={title} onChange={(e) => setTitle(e.target.value)} disabled={recording}
          />
        </div>

        <div className="mb-6 flex flex-col items-center gap-4 py-4">
          <div className="relative flex h-24 w-24 items-center justify-center">
            {recording && <span className="absolute inset-0 animate-ping rounded-full bg-destructive/30" />}
            <div className={`flex h-20 w-20 items-center justify-center rounded-full border-4 transition-smooth ${
              recording ? 'border-destructive bg-destructive/10' : 'border-border bg-secondary/50'
            }`}>
              <Mic className={`h-8 w-8 transition-smooth ${recording ? 'text-destructive' : 'text-muted-foreground'}`} />
            </div>
          </div>
          <p className="font-mono text-3xl font-semibold tabular-nums text-foreground">{fmtDuration(elapsed)}</p>
          {recording ? (
            <button onClick={stopRecording} disabled={uploading}
              className="inline-flex items-center gap-2 rounded-xl bg-destructive px-6 py-2.5 text-sm font-semibold text-destructive-foreground transition-all hover:bg-destructive/90 active:scale-[0.97] disabled:opacity-50">
              {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Square className="h-4 w-4" />}
              {uploading ? 'Saving…' : 'Stop Recording'}
            </button>
          ) : (
            <button onClick={startRecording} className="btn-primary px-6 py-2.5 text-sm">
              <Mic className="h-4 w-4" />Start Recording
            </button>
          )}
        </div>

        {recording && (transcript || interim) && (
          <div className="rounded-xl border border-border bg-secondary/40 p-3">
            <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Live transcript</p>
            <p className="text-sm leading-relaxed text-foreground">
              {transcript}
              {interim && <span className="text-muted-foreground"> {interim}</span>}
            </p>
          </div>
        )}
      </div>

      {/* Saved recordings list */}
      <div>
        <h2 className="mb-4 font-display text-lg font-semibold text-foreground">Saved Recordings</h2>

        {!isLoggedIn ? (
          <div className="card flex flex-col items-center justify-center gap-4 py-14 text-center">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-hero shadow-glow">
              <Mic className="h-7 w-7 text-primary-foreground" />
            </div>
            <div>
              <p className="font-display font-semibold text-foreground">Sign in to save recordings</p>
              <p className="mt-1 text-sm text-muted-foreground">Recordings are saved to your account in the cloud.</p>
            </div>
            <button onClick={() => onRequireAuth?.('signup')} className="btn-primary gap-2">
              <LogIn className="h-4 w-4" />Sign in to save
            </button>
          </div>
        ) : loadingList ? (
          <div className="flex items-center justify-center py-16">
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          </div>
        ) : recordings.length === 0 ? (
          <div className="card flex min-h-[200px] flex-col items-center justify-center gap-3 py-12 text-center">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-hero shadow-glow">
              <Mic className="h-7 w-7 text-primary-foreground" />
            </div>
            <p className="font-display font-semibold text-foreground">No recordings yet</p>
            <p className="text-sm text-muted-foreground">Start a recording above to get started</p>
          </div>
        ) : (
          <div className="space-y-3">
            {recordings.map((rec) => (
              <RecordingRow
                key={rec.id}
                rec={rec}
                isLoggedIn={isLoggedIn}
                onClick={() => { setShareOnOpen(false); setSelectedRec(rec) }}
                onShare={() => { setShareOnOpen(true); setSelectedRec(rec) }}
                onDelete={deleteRecording}
              />
            ))}
          </div>
        )}
      </div>

      {/* Detail modal */}
      {selectedRec && (
        <RecordingModal
          key={`${selectedRec.id}-${shareOnOpen}`}
          rec={selectedRec}
          identity={identity}
          autoOpenShare={shareOnOpen}
          onClose={() => { setSelectedRec(null); setShareOnOpen(false) }}
          onDelete={deleteRecording}
          onAiUpdate={(id, data) => {
            setRecordings((prev) =>
              prev.map((r) => r.id === id ? { ...r, ai_summary: data.summary, ai_action_items: data.action_items, ai_topics: data.topics } : r),
            )
            setSelectedRec((r) => r?.id === id ? { ...r, ai_summary: data.summary, ai_action_items: data.action_items, ai_topics: data.topics } : r)
          }}
        />
      )}
    </div>
  )
}
