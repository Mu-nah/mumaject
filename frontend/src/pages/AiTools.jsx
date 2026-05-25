import { useRef, useState } from 'react'
import toast from '../utils/toast'
import {
  Sparkles, MessageSquare, FileSearch, FileSpreadsheet,
  AlertTriangle, CheckCircle, AlertCircle, Send, Loader2,
  Download, X, CornerDownRight, Plus, Trash2, Clock, Menu,
} from 'lucide-react'
import DropZone from '../components/DropZone'
import { aiDocumentChat, aiContractReview, aiExtractInvoice, editorExtractText } from '../utils/api'
import { formatDistanceToNow } from 'date-fns'

const CHATS_KEY = 'dm_gpt_chats'
const MAX_CHATS = 30

function loadChats() {
  try { return JSON.parse(localStorage.getItem(CHATS_KEY) || '[]') } catch { return [] }
}
function saveChats(chats) {
  localStorage.setItem(CHATS_KEY, JSON.stringify(chats.slice(0, MAX_CHATS)))
}
function newChat() {
  return {
    id: crypto.randomUUID(),
    title: 'New chat',
    docLabel: '',
    docText: '',
    messages: [],
    updatedAt: new Date().toISOString(),
  }
}

// ── file type maps ────────────────────────────────────────────────────────

const ACCEPT_DOCS = {
  'application/pdf': ['.pdf'],
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': ['.docx'],
  'application/msword': ['.doc'],
  'text/plain': ['.txt'],
}

const ACCEPT_DOCS_AND_IMAGES = {
  ...ACCEPT_DOCS,
  'image/jpeg': ['.jpg', '.jpeg'],
  'image/png': ['.png'],
  'image/webp': ['.webp'],
}

async function extractDocText(file) {
  const resp = await editorExtractText(file)
  return resp.data?.text || ''
}

function stripMd(text = '') {
  return text
    .replace(/^#{1,6}\s+/gm, '')          // # headers
    .replace(/\*\*(.*?)\*\*/gs, '$1')      // **bold**
    .replace(/\*(.*?)\*/gs, '$1')          // *italic*
    .replace(/^[\-\*\+]\s+/gm, '')        // - bullet dashes
    .replace(/^\d+\.\s+/gm, '')           // 1. numbered lists
    .replace(/`{1,3}[^`]*`{1,3}/g, (m) => m.replace(/`/g, '')) // `code`
    .replace(/\n{3,}/g, '\n\n')            // collapse excess blank lines
    .trim()
}

function downloadCsv(invoice) {
  const header = 'Field,Value'
  const mainRows = [
    ['Vendor',        invoice.vendor        || ''],
    ['Invoice Number',invoice.invoice_number|| ''],
    ['Date',          invoice.date          || ''],
    ['Due Date',      invoice.due_date      || ''],
    ['Bill To',       invoice.bill_to       || ''],
    ['Currency',      invoice.currency      || ''],
    ['Subtotal',      invoice.subtotal      ?? ''],
    ['Tax',           invoice.tax           ?? ''],
    ['Discount',      invoice.discount      ?? ''],
    ['Total',         invoice.total         ?? ''],
    ['Payment Terms', invoice.payment_terms || ''],
    ['Notes',         invoice.notes         || ''],
  ].map(([k, v]) => `"${k}","${String(v).replace(/"/g, '""')}"`)

  const lineHeader = '\r\nLine Items,Description,Qty,Unit Price,Amount'
  const lineRows = (invoice.line_items || []).map(
    (li, i) =>
      `${i + 1},"${(li.description || '').replace(/"/g, '""')}",${li.quantity ?? ''},${li.unit_price ?? ''},${li.amount ?? ''}`,
  )

  const csv = [header, ...mainRows, lineHeader, ...lineRows].join('\r\n')
  const blob = new Blob([csv], { type: 'text/csv' })
  const url  = URL.createObjectURL(blob)
  const a    = document.createElement('a')
  a.href = url; a.download = 'invoice.csv'
  document.body.appendChild(a); a.click(); a.remove()
  URL.revokeObjectURL(url)
}

// ── shared sub-components ────────────────────────────────────────────────

const STATUS_CFG = {
  ok:      { label: 'OK',      cls: 'bg-green-100  text-green-700  dark:bg-green-900/30  dark:text-green-400'  },
  warning: { label: 'Warning', cls: 'bg-yellow-100 text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-400' },
  risk:    { label: 'Risk',    cls: 'bg-red-100    text-red-700    dark:bg-red-900/30    dark:text-red-400'    },
}

function StatusBadge({ status }) {
  const cfg = STATUS_CFG[status] || STATUS_CFG.ok
  return (
    <span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${cfg.cls}`}>
      {cfg.label}
    </span>
  )
}

const RISK_CFG = {
  low:    { cls: 'bg-green-50  border-green-200  text-green-800  dark:bg-green-900/20  dark:border-green-800  dark:text-green-300',  Icon: CheckCircle  },
  medium: { cls: 'bg-yellow-50 border-yellow-200 text-yellow-800 dark:bg-yellow-900/20 dark:border-yellow-800 dark:text-yellow-300', Icon: AlertCircle  },
  high:   { cls: 'bg-red-50    border-red-200    text-red-800    dark:bg-red-900/20    dark:border-red-800    dark:text-red-300',    Icon: AlertTriangle },
}

function DocLabel({ label, onClear }) {
  return (
    <div className="flex items-center gap-2 rounded-xl border border-border bg-secondary/50 px-4 py-2.5">
      <FileSearch className="h-4 w-4 shrink-0 text-primary" />
      <span className="flex-1 truncate text-sm text-foreground">{label}</span>
      <button onClick={onClear} className="text-muted-foreground hover:text-destructive transition-smooth">
        <X className="h-4 w-4" />
      </button>
    </div>
  )
}

// ── Document Chat ─────────────────────────────────────────────────────────

function DocumentChat() {
  const [chats,       setChats]       = useState(() => loadChats())
  const [activeId,    setActiveId]    = useState(() => loadChats()[0]?.id || null)
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [extracting,  setExtracting]  = useState(false)
  const [loading,     setLoading]     = useState(false)
  const [question,    setQuestion]    = useState('')
  const bottomRef = useRef(null)

  const active = chats.find((c) => c.id === activeId) || null

  const persist = (updated) => { setChats(updated); saveChats(updated) }

  const patchActive = (patch) => {
    persist(chats.map((c) =>
      c.id === activeId ? { ...c, ...patch, updatedAt: new Date().toISOString() } : c,
    ))
  }

  const startNew = () => {
    const chat = newChat()
    persist([chat, ...chats])
    setActiveId(chat.id)
    setQuestion('')
    setSidebarOpen(false)
  }

  const deleteChat = (id) => {
    const updated = chats.filter((c) => c.id !== id)
    persist(updated)
    if (activeId === id) setActiveId(updated[0]?.id || null)
  }

  const selectChat = (id) => { setActiveId(id); setQuestion(''); setSidebarOpen(false) }

  const handleDrop = async (files) => {
    const file = files[0]
    if (!file) return
    if (!activeId) { startNew(); return }
    setExtracting(true)
    try {
      const text = await extractDocText(file)
      if (!text.trim()) { toast.error('Could not extract text from this file'); return }
      const title = file.name.replace(/\.[^.]+$/, '')
      patchActive({ docText: text, docLabel: `${file.name} — ${text.length.toLocaleString()} chars`, messages: [], title })
    } catch {
      toast.error('Failed to load document')
    } finally {
      setExtracting(false)
    }
  }

  const clearDoc = () => patchActive({ docText: '', docLabel: '', messages: [] })

  const sendMessage = async () => {
    if (!active?.docText) { toast.error('Upload a document first'); return }
    const q = question.trim()
    if (!q) return
    setQuestion('')
    const next  = [...(active.messages || []), { role: 'user', content: q }]
    const title = active.messages.length === 0 ? (q.slice(0, 48) || active.title) : active.title
    patchActive({ messages: next, title })
    setLoading(true)
    try {
      const resp  = await aiDocumentChat(active.docText, q, active.messages)
      const final = [...next, { role: 'assistant', content: resp.data?.answer || '(No response)' }]
      patchActive({ messages: final, title })
      setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }), 50)
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Chat failed')
      patchActive({ messages: next, title })
    } finally {
      setLoading(false)
    }
  }

  return (
    /* Outer wrapper — no negative margins, fills the padded card naturally */
    <div className="flex min-h-[420px] sm:min-h-[520px] md:min-h-[580px]">

      {/* ── Mobile backdrop ── */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/40 md:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* ── Sidebar ── */}
      {/*
        Mobile:  fixed full-height drawer, slides in from the left over the page.
        Desktop: static flex column alongside the main area.
      */}
      <aside
        className={[
          'fixed top-0 left-0 z-50 flex h-full w-72 flex-col',
          'border-r border-border bg-card shadow-2xl',
          'transition-transform duration-200 ease-out',
          'md:static md:z-auto md:h-auto md:w-56 md:shadow-none md:translate-x-0',
          sidebarOpen ? 'translate-x-0' : '-translate-x-full',
        ].join(' ')}
      >
        {/* Sidebar header */}
        <div className="flex items-center justify-between border-b border-border px-4 py-3.5">
          <span className="text-xs font-bold uppercase tracking-widest text-muted-foreground">
            Chats
          </span>
          <button
            onClick={startNew}
            className="rounded-lg p-1.5 text-muted-foreground hover:bg-secondary hover:text-foreground transition-smooth"
            title="New chat"
          >
            <Plus className="h-4 w-4" />
          </button>
        </div>

        {/* Chat list */}
        <div className="flex-1 overflow-y-auto">
          {chats.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-3 px-4 py-10 text-center">
              <MessageSquare className="h-9 w-9 text-muted-foreground/25" />
              <p className="text-xs text-muted-foreground leading-relaxed">
                No chats yet.
                <br />
                Start a new one above.
              </p>
            </div>
          ) : (
            chats.map((c) => (
              <div
                key={c.id}
                onClick={() => selectChat(c.id)}
                className={[
                  'group relative flex cursor-pointer flex-col gap-0.5 px-4 py-3',
                  'border-b border-border/40 transition-smooth',
                  c.id === activeId
                    ? 'bg-primary/10 border-l-2 border-l-primary'
                    : 'hover:bg-secondary border-l-2 border-l-transparent',
                ].join(' ')}
              >
                <p className="truncate pr-6 text-[13px] font-semibold text-foreground leading-snug">
                  {c.title}
                </p>
                {c.docLabel && (
                  <p className="truncate pr-6 text-[10px] text-muted-foreground">
                    {c.docLabel.split(' — ')[0]}
                  </p>
                )}
                <p className="mt-0.5 flex items-center gap-1 text-[10px] text-muted-foreground">
                  <Clock className="h-2.5 w-2.5" />
                  {formatDistanceToNow(new Date(c.updatedAt), { addSuffix: true })}
                </p>
                <button
                  onClick={(e) => { e.stopPropagation(); deleteChat(c.id) }}
                  className="absolute right-3 top-3 rounded p-0.5 opacity-0 group-hover:opacity-100 text-muted-foreground hover:text-destructive transition-smooth"
                  title="Delete chat"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))
          )}
        </div>
      </aside>

      {/* ── Main chat area ── */}
      <div className="flex flex-1 flex-col min-w-0 border-l border-border">

        {/* Mobile top bar (hidden on md+) */}
        <div className="flex items-center gap-3 border-b border-border bg-card px-4 py-3 md:hidden">
          <button
            onClick={() => setSidebarOpen(true)}
            className="rounded-lg p-1.5 text-muted-foreground hover:bg-secondary hover:text-foreground transition-smooth"
          >
            <Menu className="h-4 w-4" />
          </button>
          <p className="flex-1 truncate text-sm font-semibold text-foreground">
            {active?.title || 'Doc GPT'}
          </p>
          <button
            onClick={startNew}
            className="rounded-lg p-1.5 text-muted-foreground hover:bg-secondary hover:text-foreground transition-smooth"
            title="New chat"
          >
            <Plus className="h-4 w-4" />
          </button>
        </div>

        {/* Empty state (no chat selected) */}
        {!activeId ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-4 px-6 py-12 text-center">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-secondary">
              <MessageSquare className="h-7 w-7 text-muted-foreground/30" />
            </div>
            <div>
              <p className="font-semibold text-foreground">No chat selected</p>
              <p className="mt-1 text-sm text-muted-foreground">
                Start a new chat or pick one from the sidebar
              </p>
            </div>
            <button onClick={startNew} className="btn-primary">
              <Plus className="h-4 w-4" />
              New Chat
            </button>
          </div>
        ) : (
          <div className="flex flex-1 flex-col overflow-hidden">

            {/* Document upload / label */}
            <div className="border-b border-border p-4 sm:p-5">
              {active?.docLabel ? (
                <DocLabel label={active.docLabel} onClear={clearDoc} />
              ) : (
                <DropZone
                  files={[]}
                  onDrop={handleDrop}
                  accept={ACCEPT_DOCS}
                  multiple={false}
                  label={extracting ? 'Extracting…' : 'Drop a PDF, Word, or .txt file here'}
                  hint="Document text becomes the AI's context — ask anything about it"
                />
              )}
            </div>

            {/* Messages */}
            <div
              className="flex-1 overflow-y-auto space-y-3 p-4 sm:p-5"
              style={{ minHeight: 160, maxHeight: 'calc(100vh - 460px)', minBlockSize: '200px' }}
            >
              {!active?.messages?.length ? (
                <p className="pt-10 text-center text-sm text-muted-foreground">
                  {active?.docText
                    ? 'Ask a question about your document'
                    : 'Upload a document to start chatting'}
                </p>
              ) : (
                active.messages.map((m, i) => (
                  <div
                    key={i}
                    className={`flex gap-2 ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
                  >
                    <div
                      className={[
                        'max-w-[88%] rounded-2xl px-4 py-2.5 text-sm leading-6 whitespace-pre-wrap',
                        m.role === 'user'
                          ? 'bg-primary text-primary-foreground'
                          : 'bg-secondary text-foreground',
                      ].join(' ')}
                    >
                      {m.role === 'assistant' ? stripMd(m.content) : m.content}
                    </div>
                  </div>
                ))
              )}
              {loading && (
                <div className="flex justify-start">
                  <div className="flex items-center gap-2 rounded-2xl bg-secondary px-4 py-2.5 text-sm text-muted-foreground">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Thinking…
                  </div>
                </div>
              )}
              <div ref={bottomRef} />
            </div>

            {/* Input bar */}
            <div className="border-t border-border p-4 sm:p-5">
              <div className="flex gap-2">
                <input
                  className="input flex-1"
                  placeholder={
                    active?.docText
                      ? 'Ask anything about the document…'
                      : 'Upload a document first…'
                  }
                  value={question}
                  onChange={(e) => setQuestion(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && !e.shiftKey && sendMessage()}
                  disabled={loading || !active?.docText}
                />
                <button
                  onClick={sendMessage}
                  disabled={loading || !active?.docText || !question.trim()}
                  className="btn-primary shrink-0 px-4 disabled:opacity-50"
                >
                  {loading
                    ? <Loader2 className="h-4 w-4 animate-spin" />
                    : <Send className="h-4 w-4" />}
                </button>
              </div>
            </div>

          </div>
        )}
      </div>
    </div>
  )
}

// ── Contract Review ───────────────────────────────────────────────────────

function ContractReview() {
  const [docText,    setDocText]    = useState('')
  const [docLabel,   setDocLabel]   = useState('')
  const [filename,   setFilename]   = useState('')
  const [extracting, setExtracting] = useState(false)
  const [loading,    setLoading]    = useState(false)
  const [report,     setReport]     = useState(null)

  const clear = () => { setDocText(''); setDocLabel(''); setFilename(''); setReport(null) }

  const handleDrop = async (files) => {
    const file = files[0]
    if (!file) return
    setExtracting(true)
    setReport(null)
    try {
      const text = await extractDocText(file)
      if (!text.trim()) { toast.error('Could not extract text'); return }
      setDocText(text)
      setFilename(file.name)
      setDocLabel(`${file.name} — ${text.length.toLocaleString()} chars`)
    } catch {
      toast.error('Failed to load document')
    } finally {
      setExtracting(false)
    }
  }

  const analyze = async () => {
    if (!docText) { toast.error('Upload a contract first'); return }
    setLoading(true)
    try {
      const resp = await aiContractReview(docText, filename)
      setReport(resp.data)
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Analysis failed')
    } finally {
      setLoading(false)
    }
  }

  const riskCfg  = RISK_CFG[report?.risk_level] || RISK_CFG.low
  const RiskIcon = riskCfg.Icon

  return (
    <div className="space-y-4">
      {docLabel ? (
        <DocLabel label={docLabel} onClear={clear} />
      ) : (
        <DropZone
          files={[]} onDrop={handleDrop} accept={ACCEPT_DOCS} multiple={false}
          label={extracting ? 'Extracting…' : 'Drop your contract — PDF or Word'}
          hint="AI flags risky clauses, missing terms, and gives plain-English recommendations"
        />
      )}

      {docText && !report && (
        <button onClick={analyze} disabled={loading} className="btn-primary w-full justify-center py-3">
          {loading
            ? <><Loader2 className="h-4 w-4 animate-spin" />Analyzing contract…</>
            : <><Sparkles className="h-4 w-4" />Analyze Contract</>}
        </button>
      )}

      {report && (
        <div className="space-y-5">
          {/* Risk banner */}
          <div className={`rounded-xl border p-4 ${riskCfg.cls}`}>
            <div className="flex items-start gap-3">
              <RiskIcon className="mt-0.5 h-5 w-5 shrink-0" />
              <div className="min-w-0">
                <p className="font-semibold text-sm sm:text-base">
                  {(report.risk_level || 'unknown').toUpperCase()} RISK
                  <span className="ml-2 font-normal opacity-75 text-xs sm:text-sm">
                    Score: {report.overall_score ?? '–'}/100
                  </span>
                </p>
                <p className="mt-1.5 text-sm leading-relaxed">{stripMd(report.summary)}</p>
              </div>
            </div>
          </div>

          {/* Clauses */}
          {report.clauses?.length > 0 && (
            <div>
              <h3 className="mb-3 text-sm font-bold text-foreground">Clauses Found</h3>
              <div className="space-y-2">
                {report.clauses.map((clause, i) => (
                  <div key={i} className="rounded-xl border border-border bg-secondary/30 p-3 sm:p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="font-medium text-sm text-foreground">{clause.title}</p>
                      <StatusBadge status={clause.status} />
                    </div>
                    {clause.excerpt && (
                      <p className="mt-2 line-clamp-2 text-xs italic text-muted-foreground">
                        "{clause.excerpt}"
                      </p>
                    )}
                    {clause.note && (
                      <p className="mt-1.5 text-xs text-foreground leading-relaxed">{stripMd(clause.note)}</p>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Missing clauses */}
          {report.missing_clauses?.length > 0 && (
            <div>
              <h3 className="mb-3 text-sm font-bold text-foreground">Missing Clauses</h3>
              <ul className="space-y-2">
                {report.missing_clauses.map((c, i) => (
                  <li key={i} className="flex items-start gap-2 text-sm text-muted-foreground">
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-yellow-500" />
                    {c}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Recommendations */}
          {report.recommendations?.length > 0 && (
            <div>
              <h3 className="mb-3 text-sm font-bold text-foreground">Recommendations</h3>
              <ul className="space-y-2">
                {report.recommendations.map((r, i) => (
                  <li key={i} className="flex items-start gap-2 text-sm text-foreground leading-relaxed">
                    <CornerDownRight className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
                    {stripMd(r)}
                  </li>
                ))}
              </ul>
            </div>
          )}

          <button onClick={clear} className="btn-secondary w-full justify-center">
            <X className="h-4 w-4" />
            Clear &amp; Start Over
          </button>
        </div>
      )}
    </div>
  )
}

// ── Invoice Extractor ─────────────────────────────────────────────────────

function InvoiceExtractor() {
  const [file,       setFile]       = useState(null)
  const [extracting, setExtracting] = useState(false)
  const [loading,    setLoading]    = useState(false)
  const [invoice,    setInvoice]    = useState(null)

  const handleDrop = (files) => { setFile(files[0] || null); setInvoice(null) }
  const clear = () => { setFile(null); setInvoice(null) }

  const extract = async () => {
    if (!file) { toast.error('Upload an invoice first'); return }
    setLoading(true)
    try {
      const fd = new FormData()
      if (file.type.startsWith('image/')) {
        fd.append('file', file)
      } else {
        setExtracting(true)
        const text = await extractDocText(file).finally(() => setExtracting(false))
        if (!text.trim()) { toast.error('Could not extract text'); setLoading(false); return }
        fd.append('document_text', text)
      }
      const resp = await aiExtractInvoice(fd)
      setInvoice(resp.data)
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Extraction failed')
    } finally {
      setLoading(false)
    }
  }

  const Field = ({ label, value }) =>
    value == null || value === '' || value === 'null' ? null : (
      <div className="flex flex-col gap-0.5 rounded-lg border border-border bg-secondary/30 px-3 py-2.5">
        <span className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
          {label}
        </span>
        <span className="text-sm font-medium text-foreground">{String(value)}</span>
      </div>
    )

  return (
    <div className="space-y-4">
      {file ? (
        <div className="flex items-center gap-2 rounded-xl border border-border bg-secondary/50 px-4 py-2.5">
          <FileSpreadsheet className="h-4 w-4 shrink-0 text-primary" />
          <span className="flex-1 truncate text-sm text-foreground">{file.name}</span>
          <button
            onClick={clear}
            className="text-muted-foreground hover:text-destructive transition-smooth"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      ) : (
        <DropZone
          files={[]} onDrop={handleDrop} accept={ACCEPT_DOCS_AND_IMAGES} multiple={false}
          label="Drop invoice — PDF, Word, JPG, or PNG"
          hint="Extracts vendor, totals, line items, payment terms, and more"
        />
      )}

      {file && !invoice && (
        <button
          onClick={extract}
          disabled={loading || extracting}
          className="btn-primary w-full justify-center py-3"
        >
          {(loading || extracting)
            ? <><Loader2 className="h-4 w-4 animate-spin" />Extracting…</>
            : <><Sparkles className="h-4 w-4" />Extract Invoice Data</>}
        </button>
      )}

      {invoice && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            <Field label="Vendor"         value={invoice.vendor}         />
            <Field label="Invoice #"      value={invoice.invoice_number} />
            <Field label="Date"           value={invoice.date}           />
            <Field label="Due Date"       value={invoice.due_date}       />
            <Field label="Bill To"        value={invoice.bill_to}        />
            <Field label="Currency"       value={invoice.currency}       />
            <Field label="Subtotal"       value={invoice.subtotal}       />
            <Field label="Tax"            value={invoice.tax}            />
            <Field label="Discount"       value={invoice.discount}       />
            <Field label="Total"          value={invoice.total}          />
            <Field label="Payment Terms"  value={invoice.payment_terms}  />
            <Field label="Notes"          value={invoice.notes}          />
          </div>

          {invoice.line_items?.length > 0 && (
            <div>
              <h3 className="mb-2 text-sm font-bold text-foreground">Line Items</h3>
              <div className="overflow-x-auto rounded-xl border border-border">
                <table className="w-full min-w-[400px] text-sm">
                  <thead className="bg-secondary/50">
                    <tr>
                      {['Description', 'Qty', 'Unit Price', 'Amount'].map((h) => (
                        <th
                          key={h}
                          className="px-3 py-2.5 text-left text-xs font-bold uppercase tracking-wide text-muted-foreground"
                        >
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {invoice.line_items.map((li, i) => (
                      <tr key={i} className="hover:bg-secondary/20 transition-smooth">
                        <td className="px-3 py-2 text-foreground">{li.description}</td>
                        <td className="px-3 py-2 text-foreground">{li.quantity}</td>
                        <td className="px-3 py-2 text-foreground">{li.unit_price}</td>
                        <td className="px-3 py-2 font-medium text-foreground">{li.amount}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <div className="flex flex-col gap-2 sm:flex-row">
            <button onClick={() => downloadCsv(invoice)} className="btn-secondary flex-1 justify-center">
              <Download className="h-4 w-4" />
              Download CSV
            </button>
            <button onClick={clear} className="btn-secondary flex-1 justify-center">
              <X className="h-4 w-4" />
              Clear
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

// ── Main AiTools Page ─────────────────────────────────────────────────────

const TABS = [
  { id: 'chat',     label: 'Document Chat',     shortLabel: 'Chat',     icon: MessageSquare,   component: DocumentChat     },
  { id: 'contract', label: 'Contract Review',   shortLabel: 'Contract', icon: FileSearch,      component: ContractReview   },
  { id: 'invoice',  label: 'Invoice Extractor', shortLabel: 'Invoice',  icon: FileSpreadsheet, component: InvoiceExtractor },
]

export default function AiTools() {
  const [tab, setTab] = useState('chat')
  const ActiveTab = TABS.find((t) => t.id === tab)?.component ?? DocumentChat
  const isChat = tab === 'chat'

  return (
    <div className="animate-fade-up py-4 sm:py-6">

      {/* Page header */}
      <div className="mb-5">
        <h1 className="section-title">Doc GPT</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Chat with documents, review contracts, and extract invoice data.
        </p>
      </div>

      {/* Tab bar */}
      <div className="mb-5 rounded-2xl border border-border bg-secondary/40 p-1.5">
        <nav className="flex gap-1">
          {TABS.map(({ id, label, shortLabel, icon: Icon }) => {
            const isActive = tab === id
            return (
              <button
                key={id}
                onClick={() => setTab(id)}
                className={[
                  'flex flex-1 items-center justify-center gap-1.5 rounded-xl px-2 py-2.5',
                  'text-sm font-semibold transition-smooth',
                  isActive
                    ? 'bg-primary text-primary-foreground shadow-soft'
                    : 'text-muted-foreground hover:bg-secondary hover:text-foreground',
                ].join(' ')}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span className="sm:hidden text-xs">{shortLabel}</span>
                <span className="hidden sm:inline">{label}</span>
              </button>
            )
          })}
        </nav>
      </div>

      {/* Content card */}
      <div className={`card overflow-hidden ${isChat ? '' : 'p-4 sm:p-6'}`}>
        <ActiveTab />
      </div>
    </div>
  )
}
