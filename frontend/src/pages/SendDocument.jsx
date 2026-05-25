import { useEffect, useState } from 'react'
import { dsGetTemplates, dsCreateSubmission } from '../utils/api'
import { sbGetUserPlan, sbGetMonthlyUsage, sbIncrementUsage } from '../utils/supabase'
import toast from '../utils/toast'
import { Send, Plus, Trash2, Loader2, ChevronDown, Zap } from 'lucide-react'

const FREE_LIMIT = 5

export default function SendDocument({ identity, onRequireAuth }) {
  const [templates,        setTemplates]        = useState([])
  const [selectedTemplate, setSelectedTemplate] = useState('')
  const [message,          setMessage]          = useState('')
  const [signers,          setSigners]          = useState([{ name: '', email: '', role: '' }])
  const [sending,          setSending]          = useState(false)
  const [loadingTemplates, setLoadingTemplates] = useState(true)
  const [sendEmailInvites, setSendEmailInvites] = useState(true)
  const [preserveOrder,    setPreserveOrder]    = useState(false)
  const [usageCount,       setUsageCount]       = useState(null)
  const [userPlan,         setUserPlan]         = useState('free')

  const selectedTemplateObj = templates.find((t) => String(t.id) === String(selectedTemplate))
  const templateParties     = selectedTemplateObj?.parties?.length ? selectedTemplateObj.parties : []

  useEffect(() => {
    dsGetTemplates()
      .then((res) => setTemplates(res.data?.data || res.data || []))
      .catch(() => toast.error('Failed to load templates'))
      .finally(() => setLoadingTemplates(false))
  }, [])

  useEffect(() => {
    if (identity?.mode !== 'profile') return
    const userId = identity.userId
    Promise.all([sbGetUserPlan(userId), sbGetMonthlyUsage(userId)]).then(([plan, count]) => {
      setUserPlan(plan)
      setUsageCount(count)
    }).catch(() => {})
  }, [identity?.mode, identity?.userId])

  useEffect(() => {
    if (!selectedTemplate) return
    const template = templates.find((t) => String(t.id) === String(selectedTemplate))
    const parties  = template?.parties?.length ? template.parties : ['First Party']
    setSigners(parties.map((party) => ({ name: '', email: '', role: party })))
  }, [selectedTemplate, templates])

  const addSigner    = () => setSigners([...signers, { name: '', email: '', role: '' }])
  const removeSigner = (i) => setSigners(signers.filter((_, idx) => idx !== i))
  const updateSigner = (i, field, value) =>
    setSigners(signers.map((s, idx) => (idx === i ? { ...s, [field]: value } : s)))

  const handleSend = async () => {
    if (!selectedTemplate) return toast.error('Select a template')
    if (signers.some((s) => !s.email)) return toast.error('All signers need an email')

    const expected = selectedTemplateObj?.signee_count || selectedTemplateObj?.parties?.length || 1
    if (signers.length !== expected) return toast.error(`Template expects ${expected} signee(s).`)

    if (identity?.mode === 'profile' && userPlan === 'free') {
      if (usageCount === null) {
        const count = await sbGetMonthlyUsage(identity.userId).catch(() => 0)
        setUsageCount(count)
        if (count >= FREE_LIMIT) {
          toast.error(`Free plan limit reached (${FREE_LIMIT} sends/month). Upgrade to Pro for unlimited.`)
          return
        }
      } else if (usageCount >= FREE_LIMIT) {
        toast.error(`Free plan limit reached (${FREE_LIMIT} sends/month). Upgrade to Pro for unlimited.`)
        return
      }
    }

    setSending(true)
    try {
      const res = await dsCreateSubmission({
        template_id:    Number.parseInt(selectedTemplate, 10),
        send_email:     sendEmailInvites,
        preserve_order: preserveOrder,
        message:        message || undefined,
        submitters:     signers.map((s) => ({ name: s.name || undefined, email: s.email, role: s.role || undefined })),
      })
      const invites   = res.data?.invites || []
      const sentCount = invites.filter((i) => i.invite_sent).length
      const linkCount = invites.filter((i) => i.invite_link).length

      if (!sendEmailInvites)
        toast.success(`Submission created. ${linkCount} signer link(s) ready.`)
      else if (preserveOrder && sentCount > 0)
        toast.success('First signer invited. Next invited automatically after each completion.')
      else if (sentCount > 0)
        toast.success(`Invite sent to ${sentCount} signer(s).`)
      else
        toast.success('Submission created. Use signer links from Submissions.')

      if (identity?.mode === 'profile' && userPlan === 'free') {
        await sbIncrementUsage(identity.userId, 'envelope_send').catch(() => {})
        setUsageCount((c) => (c ?? 0) + 1)
      }
      setSigners([{ name: '', email: '', role: '' }])
      setMessage(''); setSelectedTemplate(''); setPreserveOrder(false)
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to send document')
    } finally {
      setSending(false)
    }
  }

  return (
    <div className="animate-fade-up max-w-4xl py-6">
      <div className="mb-8">
        <h1 className="section-title">Send Document</h1>
        <p className="mt-1 text-sm text-muted-foreground">Send a template for signature</p>
      </div>

      {/* Usage indicator — free plan only */}
      {identity?.mode === 'profile' && userPlan === 'free' && usageCount !== null && (
        <div className={`mb-6 flex items-center gap-3 rounded-xl border px-4 py-3 text-sm ${
          usageCount >= FREE_LIMIT
            ? 'border-destructive/30 bg-destructive/10 text-destructive'
            : 'border-border bg-secondary/40 text-foreground'
        }`}>
          <Zap className="h-4 w-4 shrink-0" />
          <span className="flex-1">
            {usageCount >= FREE_LIMIT
              ? `Free plan limit reached (${FREE_LIMIT}/${FREE_LIMIT} sends used this month).`
              : `${usageCount}/${FREE_LIMIT} document sends used this month.`}
          </span>
          {usageCount >= FREE_LIMIT && (
            <a href="#pricing" onClick={(e) => { e.preventDefault(); window.dispatchEvent(new CustomEvent('navigate', { detail: 'pricing' })) }}
              className="shrink-0 font-semibold text-primary hover:underline">
              Upgrade
            </a>
          )}
        </div>
      )}

      <div className="space-y-6">
        {/* Template selector */}
        <div className="card p-6">
          <label className="mb-3 block text-sm font-semibold text-foreground">Select Template</label>
          {loadingTemplates ? (
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
              Loading templates…
            </div>
          ) : (
            <div className="relative">
              <select
                className="input appearance-none pr-10"
                value={selectedTemplate}
                onChange={(e) => setSelectedTemplate(e.target.value)}
              >
                <option value="">Choose a template…</option>
                {templates.map((t) => {
                  const count = t.signee_count || t.parties?.length || 1
                  return (
                    <option key={t.id} value={t.id}>
                      {t.name} ({count} signee{count > 1 ? 's' : ''})
                    </option>
                  )
                })}
              </select>
              <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            </div>
          )}
        </div>

        {/* Signers */}
        <div className="card p-6">
          <div className="mb-4 flex items-center justify-between">
            <label className="text-sm font-semibold text-foreground">Signers</label>
            {!selectedTemplateObj && (
              <button onClick={addSigner} className="btn-secondary px-3 py-1.5 text-xs">
                <Plus className="h-3.5 w-3.5" />
                Add Signer
              </button>
            )}
          </div>

          <div className="space-y-4">
            {signers.map((signer, index) => (
              <div key={index} className="space-y-3 rounded-xl border border-border bg-secondary/30 p-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Signer {index + 1}
                  </span>
                  {!selectedTemplateObj && signers.length > 1 && (
                    <button onClick={() => removeSigner(index)} className="text-muted-foreground hover:text-destructive transition-smooth">
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <input className="input" placeholder="Full name"
                    value={signer.name} onChange={(e) => updateSigner(index, 'name', e.target.value)} />
                  <input className="input" placeholder="Email address *" type="email"
                    value={signer.email} onChange={(e) => updateSigner(index, 'email', e.target.value)} />
                </div>
                {selectedTemplateObj ? (
                  <input className="input opacity-70" value={signer.role || templateParties[index] || `Signer ${index + 1}`} readOnly />
                ) : (
                  <input className="input" placeholder="Role (optional)"
                    value={signer.role} onChange={(e) => updateSigner(index, 'role', e.target.value)} />
                )}
              </div>
            ))}
          </div>
        </div>

        {/* Message + options */}
        <div className="card p-6">
          <label className="mb-3 block text-sm font-semibold text-foreground">
            Email Message <span className="font-normal text-muted-foreground">(optional)</span>
          </label>
          <textarea
            className="input resize-none"
            rows={4}
            placeholder="Add a personal note to the signers…"
            value={message}
            onChange={(e) => setMessage(e.target.value)}
          />
          <div className="mt-3 space-y-2">
            <label className="flex items-center gap-2 text-sm text-foreground">
              <input type="checkbox" checked={sendEmailInvites} onChange={(e) => setSendEmailInvites(e.target.checked)} />
              Send email invites to signees
            </label>
            <label className="flex items-center gap-2 text-sm text-foreground">
              <input type="checkbox" checked={preserveOrder} onChange={(e) => setPreserveOrder(e.target.checked)} />
              Preserve signing order
            </label>
          </div>
        </div>

        <button onClick={handleSend} disabled={sending} className="btn-primary w-full justify-center py-3">
          {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
          {sending ? 'Sending…' : 'Send for Signature'}
        </button>
      </div>
    </div>
  )
}
