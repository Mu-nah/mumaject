import { useEffect, useMemo, useRef, useState } from 'react'
import { Document, Page, pdfjs } from 'react-pdf'
import {
  Save,
  X,
  Trash2,
  Type,
  Signature,
  CalendarDays,
  CheckSquare,
  Plus,
  Users,
  Phone,
  CircleDot,
  Hash,
  Image as ImageIcon,
  Paperclip,
  ListFilter,
  AtSign,
  PenLine,
} from 'lucide-react'
import toast from 'react-hot-toast'
import { dsCreateSubmission, dsGetTemplateBinary, dsGetTemplateFields, dsSaveTemplateFields } from '../utils/api'

import 'react-pdf/dist/Page/AnnotationLayer.css'
import 'react-pdf/dist/Page/TextLayer.css'

pdfjs.GlobalWorkerOptions.workerSrc = `https://unpkg.com/pdfjs-dist@${pdfjs.version}/build/pdf.worker.min.mjs`

const FIELD_TYPES = [
  { type: 'signature', label: 'Signature', icon: Signature, width: 26, height: 6 },
  { type: 'initials', label: 'Initials', icon: PenLine, width: 12, height: 5 },
  { type: 'text', label: 'Text', icon: Type, width: 22, height: 5 },
  { type: 'email', label: 'Email', icon: AtSign, width: 24, height: 5 },
  { type: 'phone', label: 'Phone', icon: Phone, width: 20, height: 5 },
  { type: 'date', label: 'Date', icon: CalendarDays, width: 18, height: 5 },
  { type: 'number', label: 'Number', icon: Hash, width: 14, height: 5 },
  { type: 'radio', label: 'Radio', icon: CircleDot, width: 10, height: 5 },
  { type: 'select', label: 'Select', icon: ListFilter, width: 18, height: 5 },
  { type: 'image', label: 'Image', icon: ImageIcon, width: 18, height: 8 },
  { type: 'file', label: 'File', icon: Paperclip, width: 16, height: 5 },
  { type: 'checkbox', label: 'Checkbox', icon: CheckSquare, width: 8, height: 5 },
]

const clamp = (value, min, max) => Math.min(Math.max(value, min), max)
const MIN_FIELD_WIDTH = 4
const MIN_FIELD_HEIGHT = 3
const PARTY_ORDER = [
  'First Party',
  'Second Party',
  'Third Party',
  'Fourth Party',
  'Fifth Party',
  'Sixth Party',
  'Seventh Party',
  'Eighth Party',
  'Ninth Party',
  'Tenth Party',
]

export default function TemplateFieldEditor({ template, onClose, onSaved }) {
  const [numPages, setNumPages] = useState(1)
  const [fields, setFields] = useState([])
  const [saving, setSaving] = useState(false)
  const [selectedFieldId, setSelectedFieldId] = useState(null)
  const [pdfUrl, setPdfUrl] = useState(null)
  const [pdfLoading, setPdfLoading] = useState(true)
  const [parties, setParties] = useState(['First Party'])
  const [activeParty, setActiveParty] = useState('First Party')
  const [editorSigners, setEditorSigners] = useState([{ name: '', email: '', role: 'First Party' }])
  const [editorMessage, setEditorMessage] = useState('')
  const [editorSendEmail, setEditorSendEmail] = useState(true)
  const [editorPreserveOrder, setEditorPreserveOrder] = useState(false)
  const [editorSending, setEditorSending] = useState(false)
  const [pageRenderWidth, setPageRenderWidth] = useState(850)
  const pageRefs = useRef({})
  const pdfViewportRef = useRef(null)

  useEffect(() => {
    dsGetTemplateFields(template.id)
      .then((res) => {
        const loadedFields = res.data?.fields || []
        setFields(loadedFields)

        const assignedParties = Array.from(new Set(loadedFields.map((field) => field.assignee).filter(Boolean)))
        if (assignedParties.length > 0) {
          setParties(assignedParties)
          setActiveParty(assignedParties[0])
          setEditorSigners(assignedParties.map((party) => ({ name: '', email: '', role: party })))
        }
      })
      .catch(() => toast.error('Failed to load template fields'))
  }, [template.id])

  useEffect(() => {
    setEditorSigners((prev) =>
      parties.map((party, index) => ({
        name: prev[index]?.name || '',
        email: prev[index]?.email || '',
        role: party,
      })),
    )
  }, [parties])

  useEffect(() => {
    let mounted = true
    let objectUrl = null
    setPdfLoading(true)

    dsGetTemplateBinary(template.id)
      .then((res) => {
        if (!mounted) return
        const blob = new Blob([res.data], { type: 'application/pdf' })
        objectUrl = URL.createObjectURL(blob)
        setPdfUrl(objectUrl)
      })
      .catch((error) => {
        const detail = error?.response?.data?.detail
        toast.error(detail || 'Failed to load PDF file for editing')
      })
      .finally(() => {
        if (mounted) setPdfLoading(false)
      })

    return () => {
      mounted = false
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [template.id])

  useEffect(() => {
    const updateWidth = () => {
      const viewport = pdfViewportRef.current
      if (!viewport) return
      const next = Math.max(320, Math.floor(viewport.clientWidth - 24))
      setPageRenderWidth(next)
    }

    updateWidth()
    window.addEventListener('resize', updateWidth)

    let observer
    if (typeof ResizeObserver !== 'undefined' && pdfViewportRef.current) {
      observer = new ResizeObserver(updateWidth)
      observer.observe(pdfViewportRef.current)
    }

    return () => {
      window.removeEventListener('resize', updateWidth)
      if (observer) observer.disconnect()
    }
  }, [])

  const selectedField = useMemo(
    () => fields.find((field) => field.id === selectedFieldId) || null,
    [fields, selectedFieldId],
  )

  const pageNumbers = useMemo(() => Array.from({ length: numPages }, (_, index) => index + 1), [numPages])

  const fieldsForPage = (page) => fields.filter((field) => field.page === page)

  const addFieldAtPoint = (page, fieldType, px, py) => {
    const newField = {
      id: crypto.randomUUID(),
      type: fieldType.type,
      label: fieldType.label,
      page,
      x: clamp(px, 0, 100),
      y: clamp(py, 0, 100),
      width: fieldType.width,
      height: fieldType.height,
      required: true,
      assignee: activeParty,
    }

    setFields((prev) => [...prev, newField])
    setSelectedFieldId(newField.id)
  }

  const updateSelectedField = (patch) => {
    if (!selectedFieldId) return
    setFields((prev) => prev.map((field) => (field.id === selectedFieldId ? { ...field, ...patch } : field)))
  }

  const addParty = () => {
    const nextParty = PARTY_ORDER[parties.length] || `Party ${parties.length + 1}`
    setParties((prev) => [...prev, nextParty])
    setActiveParty(nextParty)
    toast.success(`Added ${nextParty}`)
  }

  const removeParty = (partyName) => {
    if (parties.length <= 1) return toast.error('At least one party is required')
    const fallbackParty = parties.find((party) => party !== partyName) || 'First Party'

    setParties((prev) => prev.filter((party) => party !== partyName))
    setFields((prev) => prev.map((field) => (field.assignee === partyName ? { ...field, assignee: fallbackParty } : field)))
    if (activeParty === partyName) setActiveParty(fallbackParty)
  }

  const updateEditorSigner = (index, key, value) => {
    setEditorSigners((prev) => prev.map((signer, i) => (i === index ? { ...signer, [key]: value } : signer)))
  }

  const partyPillClass = (partyName) => {
    const index = parties.indexOf(partyName)
    const palette = [
      'border-indigo-200 bg-indigo-50 text-indigo-700',
      'border-emerald-200 bg-emerald-50 text-emerald-700',
      'border-amber-200 bg-amber-50 text-amber-700',
      'border-rose-200 bg-rose-50 text-rose-700',
    ]
    return palette[index % palette.length]
  }

  const handleDrop = (event, page) => {
    event.preventDefault()
    const type = event.dataTransfer.getData('application/x-field-type')
    const fieldType = FIELD_TYPES.find((item) => item.type === type)
    const box = pageRefs.current[page]?.getBoundingClientRect()
    if (!fieldType || !box) return

    const x = ((event.clientX - box.left) / box.width) * 100
    const y = ((event.clientY - box.top) / box.height) * 100
    addFieldAtPoint(page, fieldType, x, y)
  }

  const startDraggingExisting = (event, fieldId, page) => {
    event.preventDefault()
    setSelectedFieldId(fieldId)

    const box = pageRefs.current[page]?.getBoundingClientRect()
    const field = fields.find((item) => item.id === fieldId)
    if (!box || !field) return

    const pointerX = ((event.clientX - box.left) / box.width) * 100
    const pointerY = ((event.clientY - box.top) / box.height) * 100
    const offsetX = pointerX - field.x
    const offsetY = pointerY - field.y

    const move = (moveEvent) => {
      const x = ((moveEvent.clientX - box.left) / box.width) * 100 - offsetX
      const y = ((moveEvent.clientY - box.top) / box.height) * 100 - offsetY
      setFields((prev) =>
        prev.map((item) =>
          item.id === fieldId
            ? {
                ...item,
                x: clamp(x, 0, 100 - item.width),
                y: clamp(y, 0, 100 - item.height),
              }
            : item,
        ),
      )
    }

    const stop = () => {
      window.removeEventListener('mousemove', move)
      window.removeEventListener('mouseup', stop)
    }

    window.addEventListener('mousemove', move)
    window.addEventListener('mouseup', stop)
  }

  const startResizingExisting = (event, fieldId, page) => {
    event.preventDefault()
    event.stopPropagation()
    setSelectedFieldId(fieldId)

    const box = pageRefs.current[page]?.getBoundingClientRect()
    const field = fields.find((item) => item.id === fieldId)
    if (!box || !field) return

    const startX = event.clientX
    const startY = event.clientY
    const startWidth = field.width
    const startHeight = field.height

    const move = (moveEvent) => {
      const deltaXPercent = ((moveEvent.clientX - startX) / box.width) * 100
      const deltaYPercent = ((moveEvent.clientY - startY) / box.height) * 100
      setFields((prev) =>
        prev.map((item) =>
          item.id === fieldId
            ? {
                ...item,
                width: clamp(startWidth + deltaXPercent, MIN_FIELD_WIDTH, 100 - item.x),
                height: clamp(startHeight + deltaYPercent, MIN_FIELD_HEIGHT, 100 - item.y),
              }
            : item,
        ),
      )
    }

    const stop = () => {
      window.removeEventListener('mousemove', move)
      window.removeEventListener('mouseup', stop)
    }

    window.addEventListener('mousemove', move)
    window.addEventListener('mouseup', stop)
  }

  const removeField = (id) => {
    setFields((prev) => prev.filter((field) => field.id !== id))
    if (selectedFieldId === id) setSelectedFieldId(null)
  }

  const saveLayout = async () => {
    setSaving(true)
    try {
      await dsSaveTemplateFields(template.id, fields)
      toast.success('Template fields saved')
      onSaved?.()
      onClose()
    } catch (error) {
      toast.error(error.response?.data?.detail || 'Failed to save template fields')
    } finally {
      setSaving(false)
    }
  }

  const sendFromEditor = async () => {
    if (editorSigners.some((signer) => !signer.email)) return toast.error('Add email for all signees')

    setEditorSending(true)
    try {
      const payload = {
        template_id: template.id,
        send_email: editorSendEmail,
        preserve_order: editorPreserveOrder,
        message: editorMessage || undefined,
        submitters: editorSigners.map((signer) => ({
          name: signer.name || undefined,
          email: signer.email,
          role: signer.role,
        })),
      }
      const response = await dsCreateSubmission(payload)
      const sentCount = (response.data?.invites || []).filter((item) => item.invite_sent).length
      if (editorSendEmail && editorPreserveOrder && sentCount > 0) {
        toast.success('First signee invited. Next signee is invited automatically after completion.')
      } else if (editorSendEmail && sentCount > 0) {
        toast.success(`Invite sent to ${sentCount} signee(s)`)
      }
      else toast.success('Submission created from editor')
      setEditorMessage('')
    } catch (error) {
      toast.error(error.response?.data?.detail || 'Failed to send document')
    } finally {
      setEditorSending(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-ink-900/60 p-2 sm:p-4 md:p-8">
      <div className="mx-auto flex h-full w-full max-w-[1500px] flex-col gap-3 overflow-auto rounded-2xl bg-white p-3 shadow-2xl sm:gap-4 sm:p-4 xl:flex-row">
        <aside className="flex w-full shrink-0 flex-col rounded-xl border border-ink-100 bg-ink-50 p-3 xl:w-80">
          <div className="mb-3 flex items-start justify-between gap-3">
            <div>
              <h3 className="font-display text-base font-bold text-ink-800">Field Builder</h3>
              <p className="text-xs text-ink-500">Drag a field type onto any PDF page</p>
            </div>
            <button onClick={onClose} className="rounded-md p-1.5 text-ink-500 hover:bg-ink-100">
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto pr-1">
            <div className="rounded-lg border border-ink-200 bg-white p-3">
              <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-ink-700">
                <Users className="h-4 w-4 text-sage-600" />
                Parties
              </div>
              <div className="space-y-2">
                {parties.map((party) => (
                  <div key={party} className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setActiveParty(party)}
                      className={`flex-1 rounded-md border px-2 py-1 text-left text-xs ${partyPillClass(party)} ${
                        activeParty === party ? 'ring-2 ring-offset-1 ring-sage-400' : ''
                      }`}
                    >
                      {party}
                    </button>
                    <button
                      type="button"
                      onClick={() => removeParty(party)}
                      className="rounded p-1 text-ink-400 hover:bg-red-50 hover:text-red-600"
                      title="Remove party"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>

              <button type="button" onClick={addParty} className="btn-secondary mt-3 h-8 w-full px-2 py-1 text-xs">
                <Plus className="h-3.5 w-3.5" />
                Add Next Party
              </button>
            </div>

            <p className="mt-3 text-xs text-ink-500">
              New fields are assigned to: <span className="font-semibold text-ink-700">{activeParty}</span>
            </p>

            <div className="mt-3 grid grid-cols-4 gap-2">
              {FIELD_TYPES.map((field) => {
                const Icon = field.icon
                return (
                  <div
                    key={field.type}
                    draggable
                    onDragStart={(event) => event.dataTransfer.setData('application/x-field-type', field.type)}
                    className="flex cursor-grab flex-col items-center justify-center gap-1 rounded-lg border border-ink-200 bg-white p-2 text-center text-[10px] text-ink-700 hover:border-sage-400"
                    title={field.label}
                  >
                    <Icon className="h-4 w-4 text-sage-600" />
                    <span className="leading-tight">{field.label}</span>
                  </div>
                )
              })}
            </div>

            {selectedField && (
              <div className="mt-4 rounded-lg border border-ink-200 bg-white p-3">
                <p className="text-xs font-semibold uppercase tracking-wide text-ink-500">Selected Field</p>
                <div className="mt-2 space-y-2">
                  <div>
                    <label className="mb-1 block text-xs text-ink-500">Label</label>
                    <input
                      className="input h-8 px-2 py-1 text-xs"
                      value={selectedField.label || ''}
                      onChange={(event) => updateSelectedField({ label: event.target.value })}
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs text-ink-500">Assigned Party</label>
                    <select
                      className="input h-8 px-2 py-1 text-xs"
                      value={selectedField.assignee || parties[0]}
                      onChange={(event) => updateSelectedField({ assignee: event.target.value })}
                    >
                      {parties.map((party) => (
                        <option key={party} value={party}>
                          {party}
                        </option>
                      ))}
                    </select>
                  </div>
                  <label className="flex items-center gap-2 text-xs text-ink-600">
                    <input
                      type="checkbox"
                      checked={Boolean(selectedField.required)}
                      onChange={(event) => updateSelectedField({ required: event.target.checked })}
                    />
                    Required field
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="mb-1 block text-xs text-ink-500">Width (%)</label>
                      <input
                        type="number"
                        step="0.5"
                        min={MIN_FIELD_WIDTH}
                        max={100 - selectedField.x}
                        className="input h-8 px-2 py-1 text-xs"
                        value={Number(selectedField.width).toFixed(1)}
                        onChange={(event) =>
                          updateSelectedField({
                            width: clamp(Number(event.target.value) || MIN_FIELD_WIDTH, MIN_FIELD_WIDTH, 100 - selectedField.x),
                          })}
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs text-ink-500">Height (%)</label>
                      <input
                        type="number"
                        step="0.5"
                        min={MIN_FIELD_HEIGHT}
                        max={100 - selectedField.y}
                        className="input h-8 px-2 py-1 text-xs"
                        value={Number(selectedField.height).toFixed(1)}
                        onChange={(event) =>
                          updateSelectedField({
                            height: clamp(Number(event.target.value) || MIN_FIELD_HEIGHT, MIN_FIELD_HEIGHT, 100 - selectedField.y),
                          })}
                      />
                    </div>
                  </div>
                </div>
              </div>
            )}

            <div className="mt-4 rounded-lg border border-ink-200 bg-white p-3">
              <p className="text-xs font-semibold uppercase tracking-wide text-ink-500">Template</p>
              <p className="mt-1 truncate text-sm font-medium text-ink-800">{template.name}</p>
              <p className="mt-1 text-xs text-ink-500">{fields.length} field(s)</p>
            </div>
          </div>
        </aside>

        <section className="flex min-h-[320px] min-w-0 flex-1 overflow-hidden rounded-xl border border-ink-100 bg-ink-50 sm:min-h-[420px]">
          <div className="flex min-w-0 flex-1 flex-col">
            <div className="flex items-center justify-between border-b border-ink-100 bg-white px-4 py-2">
              <p className="text-sm font-medium text-ink-700">{template.original_filename || `${template.name}.pdf`}</p>
              <span className="text-xs text-ink-500">{numPages} page(s) • scroll to navigate</span>
            </div>

            <div ref={pdfViewportRef} className="overflow-y-auto overflow-x-hidden p-4">
              {pdfLoading || !pdfUrl ? (
                <p className="p-6 text-sm text-ink-500">Loading PDF...</p>
              ) : (
                <Document
                  file={pdfUrl}
                  onLoadSuccess={({ numPages: loadedPages }) => setNumPages(loadedPages)}
                  onLoadError={(error) => toast.error(error?.message || 'Failed to render PDF')}
                >
                  <div className="space-y-6">
                    {pageNumbers.map((page) => (
                      <div
                        key={page}
                        className="relative mx-auto w-fit"
                        ref={(el) => {
                          if (el) pageRefs.current[page] = el
                        }}
                        onDrop={(event) => handleDrop(event, page)}
                        onDragOver={(event) => event.preventDefault()}
                      >
                        <Page pageNumber={page} width={pageRenderWidth} renderTextLayer={false} />

                        <div className="pointer-events-none absolute inset-0">
                          {fieldsForPage(page).map((field) => (
                            <div
                              key={field.id}
                              onMouseDown={(event) => startDraggingExisting(event, field.id, page)}
                              onClick={() => setSelectedFieldId(field.id)}
                              className={`pointer-events-auto absolute cursor-move rounded border px-1 py-0.5 text-[11px] ${partyPillClass(
                                field.assignee || parties[0],
                              )} ${selectedFieldId === field.id ? 'shadow ring-1 ring-offset-1 ring-ink-400' : ''}`}
                              style={{
                                left: `${field.x}%`,
                                top: `${field.y}%`,
                                width: `${field.width}%`,
                                height: `${field.height}%`,
                              }}
                              title="Drag to move"
                            >
                              <div className="flex items-center justify-between gap-1">
                                <span className="truncate">{field.label || field.type}</span>
                                <span className="truncate text-[10px] opacity-80">{field.assignee || parties[0]}</span>
                                <button
                                  type="button"
                                  onMouseDown={(event) => event.stopPropagation()}
                                  onClick={(event) => {
                                    event.stopPropagation()
                                    removeField(field.id)
                                  }}
                                  className="rounded p-0.5 hover:bg-black/5"
                                >
                                  <Trash2 className="h-3 w-3" />
                                </button>
                              </div>
                              <button
                                type="button"
                                onMouseDown={(event) => startResizingExisting(event, field.id, page)}
                                onClick={(event) => event.stopPropagation()}
                                className="absolute bottom-0 right-0 h-2.5 w-2.5 cursor-se-resize rounded-tl bg-ink-700/70"
                                title="Resize field"
                              />
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </Document>
              )}
            </div>
          </div>

          <aside className="w-full shrink-0 border-t border-ink-100 bg-white p-3 lg:w-80 lg:border-l lg:border-t-0">
            <button
              onClick={saveLayout}
              disabled={saving}
              className="btn-primary w-full justify-center disabled:opacity-60"
            >
              <Save className="h-4 w-4" />
              {saving ? 'Saving...' : 'Save Layout'}
            </button>

            <div className="mt-3 rounded-lg border border-ink-200 bg-white p-3">
              <p className="text-xs font-semibold uppercase tracking-wide text-ink-500">Send From Editor</p>
              <p className="mt-1 text-xs text-ink-500">Template requires {parties.length} signee(s).</p>
              <div className="mt-2 max-h-[48vh] space-y-2 overflow-auto pr-1">
                {editorSigners.map((signer, index) => (
                  <div key={signer.role} className="rounded-md bg-ink-50 p-2">
                    <p className="mb-1 text-[11px] font-semibold text-ink-600">{signer.role}</p>
                    <input
                      className="input mb-1 h-8 px-2 py-1 text-xs"
                      placeholder="Full name"
                      value={signer.name}
                      onChange={(event) => updateEditorSigner(index, 'name', event.target.value)}
                    />
                    <input
                      className="input h-8 px-2 py-1 text-xs"
                      placeholder="Email address *"
                      type="email"
                      value={signer.email}
                      onChange={(event) => updateEditorSigner(index, 'email', event.target.value)}
                    />
                  </div>
                ))}
              </div>
              <textarea
                className="input mt-2 resize-none text-xs"
                rows={2}
                placeholder="Optional invite message..."
                value={editorMessage}
                onChange={(event) => setEditorMessage(event.target.value)}
              />
              <label className="mt-2 flex items-center gap-2 text-xs text-ink-600">
                <input type="checkbox" checked={editorSendEmail} onChange={(event) => setEditorSendEmail(event.target.checked)} />
                Send email invites
              </label>
              <label className="mt-2 flex items-center gap-2 text-xs text-ink-600">
                <input
                  type="checkbox"
                  checked={editorPreserveOrder}
                  onChange={(event) => setEditorPreserveOrder(event.target.checked)}
                />
                Preserve signing order
              </label>
              <button
                onClick={sendFromEditor}
                disabled={editorSending}
                className="btn-primary mt-2 w-full justify-center py-2 text-xs disabled:opacity-60"
              >
                {editorSending ? 'Sending...' : 'Send Document'}
              </button>
            </div>
          </aside>
        </section>
      </div>
    </div>
  )
}
