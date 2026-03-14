import { useEffect, useState } from 'react'
import { dsGetTemplates, dsCreateSubmission } from '../utils/api'
import toast from 'react-hot-toast'
import { Send, Plus, Trash2, Loader2, ChevronDown } from 'lucide-react'

export default function SendDocument({ identity, onRequireAuth }) {
  const isProfile = identity?.mode === 'profile'
  const [templates, setTemplates] = useState([])
  const [selectedTemplate, setSelectedTemplate] = useState('')
  const [message, setMessage] = useState('')
  const [signers, setSigners] = useState([{ name: '', email: '', role: '' }])
  const [sending, setSending] = useState(false)
  const [loadingTemplates, setLoadingTemplates] = useState(true)
  const [sendEmailInvites, setSendEmailInvites] = useState(true)
  const [preserveOrder, setPreserveOrder] = useState(false)
  const selectedTemplateObj = templates.find((item) => String(item.id) === String(selectedTemplate))
  const templateParties = selectedTemplateObj?.parties?.length ? selectedTemplateObj.parties : []

  useEffect(() => {
    if (!isProfile) {
      setTemplates([])
      setLoadingTemplates(false)
      return
    }
    dsGetTemplates()
      .then((response) => setTemplates(response.data?.data || response.data || []))
      .catch(() => toast.error('Failed to load templates'))
      .finally(() => setLoadingTemplates(false))
  }, [isProfile])

  useEffect(() => {
    if (!selectedTemplate) return
    const template = templates.find((item) => String(item.id) === String(selectedTemplate))
    const parties = template?.parties?.length ? template.parties : ['First Party']
    setSigners(parties.map((party) => ({ name: '', email: '', role: party })))
  }, [selectedTemplate, templates])

  const addSigner = () => setSigners([...signers, { name: '', email: '', role: '' }])

  const removeSigner = (index) =>
    setSigners(signers.filter((_, currentIndex) => currentIndex !== index))

  const updateSigner = (index, field, value) =>
    setSigners(signers.map((signer, currentIndex) => (currentIndex === index ? { ...signer, [field]: value } : signer)))

  const handleSend = async () => {
    if (!isProfile) {
      toast.error('Sign in to send documents')
      onRequireAuth?.('signup')
      return
    }
    if (!selectedTemplate) return toast.error('Select a template')
    if (signers.some((signer) => !signer.email)) return toast.error('All signers need an email')

    const template = selectedTemplateObj
    const expected = template?.signee_count || template?.parties?.length || 1
    if (signers.length !== expected) {
      return toast.error(`Template expects ${expected} signee(s).`)
    }

    setSending(true)
    try {
      const payload = {
        template_id: Number.parseInt(selectedTemplate, 10),
        send_email: sendEmailInvites,
        preserve_order: preserveOrder,
        message: message || undefined,
        submitters: signers.map((signer) => ({
          name: signer.name || undefined,
          email: signer.email,
          role: signer.role || undefined,
        })),
      }

      const response = await dsCreateSubmission(payload)
      const invites = response.data?.invites || []
      const sentCount = invites.filter((item) => item.invite_sent).length
      const linkCount = invites.filter((item) => item.invite_link).length

      if (!sendEmailInvites) {
        toast.success(`Submission created. ${linkCount} signer link(s) ready.`)
      } else if (preserveOrder && sentCount > 0) {
        toast.success(`First signer invited. Next signer is invited automatically after each completion.`)
      } else if (sentCount > 0) {
        toast.success(`Invite sent to ${sentCount} signer(s).`)
      } else {
        toast.success('Submission created. Email was not sent; use signer links from submissions.')
      }

      setSigners([{ name: '', email: '', role: '' }])
      setMessage('')
      setSelectedTemplate('')
      setPreserveOrder(false)
    } catch (error) {
      toast.error(error.response?.data?.detail || 'Failed to send document')
    } finally {
      setSending(false)
    }
  }

  return (
    <div className="animate-fade-up max-w-4xl py-6">
      <div className="mb-8">
        <h1 className="section-title">Send Document</h1>
        <p className="mt-1 text-sm text-ink-400">Send a template for signature via email</p>
      </div>

      {!isProfile && (
        <div className="card mb-6 p-4">
          <p className="text-sm text-ink-500">Guest mode is active. Sending and saved submissions require an account.</p>
        </div>
      )}

      <div className="space-y-6">
        <div className="card p-6">
          <label className="mb-3 block text-sm font-display font-semibold text-ink-700">Select Template</label>
          {loadingTemplates ? (
            <div className="flex items-center gap-2 text-sm text-ink-400">
              <Loader2 className="h-4 w-4 animate-spin" />
              Loading templates...
            </div>
          ) : (
            <div className="relative">
              <select
                className="input appearance-none pr-10"
                value={selectedTemplate}
                onChange={(event) => setSelectedTemplate(event.target.value)}
              >
                <option value="">Choose a template...</option>
                {templates.map((template) => (
                  <option key={template.id} value={template.id}>
                    {template.name} ({template.signee_count || template.parties?.length || 1} signee{(template.signee_count || template.parties?.length || 1) > 1 ? 's' : ''})
                  </option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-400" />
            </div>
          )}
          {selectedTemplate && (
            <p className="mt-2 text-xs text-ink-500">
              This template requires {selectedTemplateObj?.signee_count || 1} signee(s) based on assigned parties.
            </p>
          )}
        </div>

        <div className="card p-6">
          <div className="mb-4 flex items-center justify-between">
            <label className="text-sm font-display font-semibold text-ink-700">Signers</label>
            {!selectedTemplateObj && (
              <button onClick={addSigner} className="btn-secondary px-3 py-1.5 text-xs">
                <Plus className="h-3.5 w-3.5" />
                Add Signer
              </button>
            )}
          </div>

          <div className="space-y-4">
            {signers.map((signer, index) => (
              <div key={index} className="space-y-3 rounded-xl bg-ink-50 p-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-display font-semibold uppercase tracking-wide text-ink-500">
                    Signer {index + 1}
                  </span>
                  {!selectedTemplateObj && signers.length > 1 && (
                    <button
                      onClick={() => removeSigner(index)}
                      className="text-ink-300 transition-colors hover:text-red-500"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <input
                    className="input"
                    placeholder="Full name"
                    value={signer.name}
                    onChange={(event) => updateSigner(index, 'name', event.target.value)}
                  />
                  <input
                    className="input"
                    placeholder="Email address *"
                    type="email"
                    value={signer.email}
                    onChange={(event) => updateSigner(index, 'email', event.target.value)}
                  />
                </div>

                {selectedTemplateObj ? (
                  <input
                    className="input bg-ink-100"
                    value={signer.role || templateParties[index] || `Signer ${index + 1}`}
                    readOnly
                  />
                ) : (
                  <input
                    className="input"
                    placeholder="Role (optional)"
                    value={signer.role}
                    onChange={(event) => updateSigner(index, 'role', event.target.value)}
                  />
                )}
              </div>
            ))}
          </div>
        </div>

        <div className="card p-6">
          <label className="mb-3 block text-sm font-display font-semibold text-ink-700">
            Email Message <span className="font-normal text-ink-400">(optional)</span>
          </label>
          <textarea
            className="input resize-none"
            rows={4}
            placeholder="Add a personal note to the signers..."
            value={message}
            onChange={(event) => setMessage(event.target.value)}
          />
          <label className="mt-3 flex items-center gap-2 text-sm text-ink-600">
            <input
              type="checkbox"
              checked={sendEmailInvites}
              onChange={(event) => setSendEmailInvites(event.target.checked)}
            />
            Send email invites to signees
          </label>
          <label className="mt-2 flex items-center gap-2 text-sm text-ink-600">
            <input
              type="checkbox"
              checked={preserveOrder}
              onChange={(event) => setPreserveOrder(event.target.checked)}
            />
            Preserve signing order (invite next signer only after previous completes)
          </label>
        </div>

        <button onClick={handleSend} disabled={sending || !isProfile} className="btn-primary w-full justify-center py-3">
          {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
          {sending ? 'Sending...' : 'Send for Signature'}
        </button>
      </div>
    </div>
  )
}

