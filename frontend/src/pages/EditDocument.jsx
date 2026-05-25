import { useEffect, useMemo, useRef, useState } from 'react'
import { Document, Page, pdfjs } from 'react-pdf'
import toast from '../utils/toast'
import {
  Download,
  Loader2,
  PenLine,
  SendHorizonal,
  Sparkles,
  Type,
  Square,
  Circle,
  Trash2,
  MoveDiagonal2,
} from 'lucide-react'
import DropZone from '../components/DropZone'
import { aiWriteAssist, dsCreateTemplate, editorAnnotatePdfBlob, editorExtractText, editorRenderBlob } from '../utils/api'

import 'react-pdf/dist/Page/AnnotationLayer.css'
import 'react-pdf/dist/Page/TextLayer.css'

pdfjs.GlobalWorkerOptions.workerSrc = `https://unpkg.com/pdfjs-dist@${pdfjs.version}/build/pdf.worker.min.mjs`

const acceptTypes = {
  'application/pdf': ['.pdf'],
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': ['.docx'],
  'application/msword': ['.doc'],
}

const clamp = (value, min, max) => Math.min(Math.max(value, min), max)
const MIN_OBJECT_WIDTH = 1
const MIN_OBJECT_HEIGHT = 1
const FONT_OPTIONS = [
  { label: 'Sans (Helvetica)', value: 'Helvetica', preview: 'Helvetica, Arial, sans-serif' },
  { label: 'Serif (Times)', value: 'Times-Roman', preview: '"Times New Roman", Times, serif' },
  { label: 'Mono (Courier)', value: 'Courier', preview: '"Courier New", Courier, monospace' },
]

const AI_ACTIONS = [
  { id: 'improve',     label: 'Improve'     },
  { id: 'formal',      label: 'Formal'      },
  { id: 'casual',      label: 'Casual'      },
  { id: 'shorten',     label: 'Shorten'     },
  { id: 'expand',      label: 'Expand'      },
  { id: 'fix_grammar', label: 'Fix Grammar' },
  { id: 'translate',   label: 'Translate…'  },
]
const getFontPreview = (fontFamily) => FONT_OPTIONS.find((option) => option.value === fontFamily)?.preview || FONT_OPTIONS[0].preview

const downloadBlob = (blob, filename) => {
  const url = window.URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  window.URL.revokeObjectURL(url)
}

const newAnnotation = (type, page) => ({
  id: crypto.randomUUID(),
  type,
  page,
  x: 0,
  y: 0,
  width: type === 'text' ? 30 : 22,
  height: type === 'text' ? 8 : 14,
  text: 'Text',
  fontSize: 16,
  fontFamily: 'Helvetica',
  bold: false,
  italic: false,
  color: '#111827',
  fillColor: '#22c55e',
  strokeColor: '#166534',
  strokeWidth: 1.2,
})

export default function EditDocument({ onNavigate }) {
  const [files, setFiles] = useState([])
  const [documentText, setDocumentText] = useState('')
  const [documentName, setDocumentName] = useState('edited-document')
  const [extracting, setExtracting] = useState(false)
  const [busyAction, setBusyAction] = useState('')
  const [sourceExt, setSourceExt] = useState('')
  const [pdfUrl, setPdfUrl] = useState('')
  const [numPages, setNumPages] = useState(0)
  const [activePage, setActivePage] = useState(1)
  const [annotations, setAnnotations] = useState([])
  const [selectedAnnotationId, setSelectedAnnotationId] = useState(null)
  const [editingAnnotationId, setEditingAnnotationId] = useState(null)
  const pageRefs = useRef({})
  const pdfViewportRef = useRef(null)
  const inlineEditorRef = useRef(null)
  const [pdfRenderWidth, setPdfRenderWidth] = useState(900)

  const [aiWorking,     setAiWorking]     = useState('')
  const [showTranslate, setShowTranslate] = useState(false)
  const [translateLang, setTranslateLang] = useState('')

  const handleAiAssist = async (action) => {
    if (!documentText.trim()) return
    if (action === 'translate' && !showTranslate) {
      setShowTranslate(true)
      return
    }
    setAiWorking(action)
    try {
      const lang = action === 'translate' ? translateLang.trim() || 'French' : 'English'
      const resp = await aiWriteAssist(documentText, action, lang)
      setDocumentText(resp.data?.result || documentText)
      if (action === 'translate') setShowTranslate(false)
      toast.success('Done')
    } catch (err) {
      toast.error(err.response?.data?.detail || 'AI assist failed — check ANTHROPIC_API_KEY')
    } finally {
      setAiWorking('')
    }
  }

  const isPdfMode = sourceExt === '.pdf'
  const hasLoadedDocument = useMemo(() => {
    if (isPdfMode) return files.length > 0
    return Boolean(documentText.trim())
  }, [documentText, files.length, isPdfMode])

  const selectedAnnotation = useMemo(
    () => annotations.find((item) => item.id === selectedAnnotationId) || null,
    [annotations, selectedAnnotationId],
  )

  useEffect(() => {
    if (!isPdfMode) return undefined

    const updateWidth = () => {
      const viewport = pdfViewportRef.current
      if (!viewport) return
      const next = Math.max(320, Math.floor(viewport.clientWidth - 24))
      setPdfRenderWidth(next)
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
  }, [isPdfMode])

  const annotationsForPage = (page) => annotations.filter((item) => item.page === page)

  const getPageInView = () => {
    const viewportBox = pdfViewportRef.current?.getBoundingClientRect()
    if (!viewportBox) return activePage || 1

    const centerY = viewportBox.top + viewportBox.height / 2
    let containingPage = null
    let nearestPage = activePage || 1
    let nearestDistance = Number.POSITIVE_INFINITY

    for (const [pageKey, element] of Object.entries(pageRefs.current)) {
      if (!element) continue
      const pageNumber = Number(pageKey)
      if (!Number.isFinite(pageNumber)) continue
      const rect = element.getBoundingClientRect()
      if (centerY >= rect.top && centerY <= rect.bottom) {
        containingPage = pageNumber
        break
      }
      const distance = Math.min(Math.abs(centerY - rect.top), Math.abs(centerY - rect.bottom))
      if (distance < nearestDistance) {
        nearestDistance = distance
        nearestPage = pageNumber
      }
    }

    return containingPage || nearestPage
  }

  const handleExtract = async (selectedFiles) => {
    const file = selectedFiles?.[0]
    if (!file) return

    if (pdfUrl) URL.revokeObjectURL(pdfUrl)
    setExtracting(true)
    setFiles([file])
    setAnnotations([])
    setSelectedAnnotationId(null)

    const extension = `.${(file.name.split('.').pop() || '').toLowerCase()}`
    setSourceExt(extension)

    if (extension === '.pdf') {
      const localUrl = URL.createObjectURL(file)
      setPdfUrl(localUrl)
      setDocumentText('')
      setDocumentName(file.name.replace(/\.[^/.]+$/, '') || 'edited-document')
      setExtracting(false)
      return
    }

    try {
      const response = await editorExtractText(file)
      setDocumentText(response.data?.text || '')
      setDocumentName(response.data?.filename || file.name.replace(/\.[^/.]+$/, '') || 'edited-document')
    } catch (error) {
      setDocumentText('')
      setDocumentName('edited-document')
      toast.error(error.response?.data?.detail || 'Could not load document for editing')
    } finally {
      setExtracting(false)
    }
  }

  const addAnnotation = (type) => {
    if (!isPdfMode || !files.length) return toast.error('Upload a PDF first')
    const page = getPageInView()
    setActivePage(page)
    const next = newAnnotation(type, page)
    const pageBox = pageRefs.current[page]?.getBoundingClientRect()
    const viewportBox = pdfViewportRef.current?.getBoundingClientRect()

    if (pageBox && viewportBox && pageBox.width > 0 && pageBox.height > 0) {
      const centerX = clamp(viewportBox.left + viewportBox.width / 2, pageBox.left, pageBox.right)
      const centerY = clamp(viewportBox.top + viewportBox.height / 2, pageBox.top, pageBox.bottom)
      const xPct = ((centerX - pageBox.left) / pageBox.width) * 100 - next.width / 2
      const yPct = ((centerY - pageBox.top) / pageBox.height) * 100 - next.height / 2
      next.x = clamp(xPct, 0, 100 - next.width)
      next.y = clamp(yPct, 0, 100 - next.height)
    } else {
      // Fallback if page metrics are not ready yet.
      next.x = clamp(50 - next.width / 2, 0, 100 - next.width)
      next.y = clamp(20, 0, 100 - next.height)
    }

    setAnnotations((prev) => [...prev, next])
    setSelectedAnnotationId(next.id)
  }

  const updateAnnotation = (patch) => {
    if (!selectedAnnotationId) return
    setAnnotations((prev) =>
      prev.map((item) => {
        if (item.id !== selectedAnnotationId) return item
        const next = { ...item, ...patch }
        next.width = clamp(next.width || item.width || 20, MIN_OBJECT_WIDTH, 100)
        next.height = clamp(next.height || item.height || 10, MIN_OBJECT_HEIGHT, 100)
        next.x = clamp(next.x || item.x || 0, 0, 100 - next.width)
        next.y = clamp(next.y || item.y || 0, 0, 100 - next.height)
        return next
      }),
    )
  }

  const updateAnnotationById = (annotationId, patch) => {
    if (!annotationId) return
    setAnnotations((prev) =>
      prev.map((item) => {
        if (item.id !== annotationId) return item
        const next = { ...item, ...patch }
        next.width = clamp(next.width || item.width || 20, MIN_OBJECT_WIDTH, 100)
        next.height = clamp(next.height || item.height || 10, MIN_OBJECT_HEIGHT, 100)
        next.x = clamp(next.x || item.x || 0, 0, 100 - next.width)
        next.y = clamp(next.y || item.y || 0, 0, 100 - next.height)
        return next
      }),
    )
  }

  const startInlineEdit = (item) => {
    if (!item || item.type !== 'text') return
    setSelectedAnnotationId(item.id)
    setEditingAnnotationId(item.id)
  }

  const saveInlineEdit = (annotationId, textValue) => {
    updateAnnotationById(annotationId, { text: (textValue || '').trim() || 'Text' })
    setEditingAnnotationId(null)
  }

  const cancelInlineEdit = () => {
    setEditingAnnotationId(null)
  }

  const removeSelectedAnnotation = () => {
    if (!selectedAnnotationId) return
    setAnnotations((prev) => prev.filter((item) => item.id !== selectedAnnotationId))
    setSelectedAnnotationId(null)
  }

  useEffect(() => {
    if (!isPdfMode) return undefined

    const onKeyDown = (event) => {
      if (!selectedAnnotationId) return
      const target = event.target
      const tagName = target?.tagName?.toLowerCase?.() || ''
      const isTypingTarget =
        tagName === 'input' ||
        tagName === 'textarea' ||
        tagName === 'select' ||
        Boolean(target?.isContentEditable)
      if (isTypingTarget) return

      if (event.key === 'Delete' || event.key === 'Del' || event.key === 'Backspace') {
        event.preventDefault()
        removeSelectedAnnotation()
      }
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [isPdfMode, selectedAnnotationId])

  useEffect(() => {
    if (!editingAnnotationId || !inlineEditorRef.current) return
    const element = inlineEditorRef.current
    element.focus()
    if (document.createRange && window.getSelection) {
      const range = document.createRange()
      range.selectNodeContents(element)
      range.collapse(false)
      const selection = window.getSelection()
      selection.removeAllRanges()
      selection.addRange(range)
    }
  }, [editingAnnotationId])

  const startDraggingAnnotation = (event, item, page) => {
    event.preventDefault()
    setSelectedAnnotationId(item.id)

    const box = pageRefs.current[page]?.getBoundingClientRect()
    if (!box) return

    const pointerX = ((event.clientX - box.left) / box.width) * 100
    const pointerY = ((event.clientY - box.top) / box.height) * 100
    const offsetX = pointerX - item.x
    const offsetY = pointerY - item.y

    const move = (moveEvent) => {
      const x = ((moveEvent.clientX - box.left) / box.width) * 100 - offsetX
      const y = ((moveEvent.clientY - box.top) / box.height) * 100 - offsetY
      setAnnotations((prev) =>
        prev.map((current) =>
          current.id === item.id
            ? {
                ...current,
                x: clamp(x, 0, 100 - current.width),
                y: clamp(y, 0, 100 - current.height),
              }
            : current,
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

  const startResizingAnnotation = (event, item, page) => {
    event.preventDefault()
    event.stopPropagation()
    setSelectedAnnotationId(item.id)

    const box = pageRefs.current[page]?.getBoundingClientRect()
    if (!box) return

    const startX = event.clientX
    const startY = event.clientY
    const startWidth = item.width
    const startHeight = item.height

    const move = (moveEvent) => {
      const deltaXPct = ((moveEvent.clientX - startX) / box.width) * 100
      const deltaYPct = ((moveEvent.clientY - startY) / box.height) * 100
      const nextWidth = clamp(startWidth + deltaXPct, MIN_OBJECT_WIDTH, 100 - item.x)
      const nextHeight = clamp(startHeight + deltaYPct, MIN_OBJECT_HEIGHT, 100 - item.y)

      setAnnotations((prev) =>
        prev.map((current) =>
          current.id === item.id
            ? {
                ...current,
                width: nextWidth,
                height: nextHeight,
              }
            : current,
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

  const renderPdfBlob = async () => {
    const file = files[0]
    if (!file) throw new Error('No PDF source file found')
    return editorAnnotatePdfBlob({
      file,
      annotations,
      filename: documentName,
    })
  }

  const handleDownload = async (format) => {
    if (!hasLoadedDocument) {
      toast.error('Add content before downloading')
      return
    }

    setBusyAction(`download-${format}`)
    try {
      const result = isPdfMode
        ? await renderPdfBlob()
        : await editorRenderBlob({
            text: documentText,
            filename: documentName,
            outputFormat: format,
          })
      downloadBlob(result.blob, result.filename)
    } catch (error) {
      toast.error(error.response?.data?.detail || error.message || 'Download failed')
    } finally {
      setBusyAction('')
    }
  }

  const handleMoveToSigning = async () => {
    if (!hasLoadedDocument) {
      toast.error('Add content before moving to signing')
      return
    }

    setBusyAction('move-signing')
    try {
      const result = isPdfMode
        ? await renderPdfBlob()
        : await editorRenderBlob({
            text: documentText,
            filename: documentName,
            outputFormat: 'pdf',
          })

      const pdfFile = new File([result.blob], `${documentName}.pdf`, { type: 'application/pdf' })
      const formData = new FormData()
      formData.append('file', pdfFile)
      formData.append('name', documentName)
      await dsCreateTemplate(formData)

      if (typeof onNavigate === 'function') onNavigate('signing')
    } catch (error) {
      toast.error(error.response?.data?.detail || 'Could not move document to signing')
    } finally {
      setBusyAction('')
    }
  }

  return (
    <div className="animate-fade-up py-3">
      <div className="mb-3">
        <h1 className="section-title">Edit Document</h1>
        <p className="mt-1 text-sm text-ink-400">PDF: drag text/shapes directly on pages. Word: edit text content and export.</p>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:gap-6 xl:grid-cols-[340px_minmax(0,1fr)]">
        <div className="card p-4 sm:p-5 lg:sticky lg:top-4 lg:max-h-[calc(100vh-170px)] lg:flex lg:flex-col">
          <div className="lg:min-h-0 lg:flex-1 lg:overflow-y-auto lg:pr-1">
            <h2 className="mb-3 font-display text-base font-semibold text-ink-800">Source</h2>
            <DropZone
              files={files}
              onDrop={handleExtract}
              onRemove={() => {
                setFiles([])
                setDocumentText('')
                if (pdfUrl) URL.revokeObjectURL(pdfUrl)
                setPdfUrl('')
                setAnnotations([])
                setSelectedAnnotationId(null)
                setSourceExt('')
              }}
              accept={acceptTypes}
              multiple={false}
              label="Drop PDF or Word file"
              hint="PDF supports direct shape/text editing"
            />

            <div className="mt-4">
              <label className="mb-1 block text-xs font-medium text-ink-400">Document Name</label>
              <input
                className="input"
                value={documentName}
                onChange={(event) => setDocumentName(event.target.value)}
                placeholder="edited-document"
              />
            </div>

            {/* AI Writing Assistant — text mode only */}
            {!isPdfMode && documentText.trim() && (
              <div className="mt-4 rounded-xl border border-border bg-secondary/30 p-3">
                <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  <Sparkles className="h-3.5 w-3.5 text-primary" />
                  AI Writing Assistant
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {AI_ACTIONS.map(({ id, label }) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => handleAiAssist(id)}
                      disabled={Boolean(aiWorking)}
                      className="rounded-lg border border-border bg-card px-2.5 py-1 text-xs font-medium text-foreground transition-smooth hover:border-primary/30 hover:bg-primary/10 hover:text-primary disabled:opacity-50"
                    >
                      {aiWorking === id
                        ? <span className="flex items-center gap-1"><Loader2 className="h-3 w-3 animate-spin" />{label}</span>
                        : label}
                    </button>
                  ))}
                </div>
                {showTranslate && (
                  <div className="mt-2 flex gap-2">
                    <input
                      className="input flex-1 py-1.5 text-sm"
                      placeholder="Target language (e.g. French)"
                      value={translateLang}
                      onChange={(e) => setTranslateLang(e.target.value)}
                      onKeyDown={(e) => e.key === 'Enter' && handleAiAssist('translate')}
                    />
                    <button
                      type="button"
                      onClick={() => handleAiAssist('translate')}
                      disabled={!translateLang.trim() || Boolean(aiWorking)}
                      className="btn-primary px-3 py-1.5 text-xs disabled:opacity-50"
                    >
                      Go
                    </button>
                  </div>
                )}
              </div>
            )}

            {isPdfMode && files.length > 0 && (
              <div className="mt-4 rounded-xl border border-ink-100 bg-ink-50 p-3">
                <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-ink-500">PDF Tools</p>
                <div className="grid grid-cols-1 gap-2">
                  <button type="button" onClick={() => addAnnotation('text')} className="btn-secondary w-full justify-start">
                    <Type className="h-4 w-4" />
                    Add Text
                  </button>
                  <button type="button" onClick={() => addAnnotation('rect')} className="btn-secondary w-full justify-start">
                    <Square className="h-4 w-4" />
                    Add Rectangle
                  </button>
                  <button type="button" onClick={() => addAnnotation('circle')} className="btn-secondary w-full justify-start">
                    <Circle className="h-4 w-4" />
                    Add Circle
                  </button>
                </div>
                <p className="mt-2 text-xs text-ink-400">Active page: {activePage}</p>
              </div>
            )}

            {isPdfMode && selectedAnnotation && (
              <div className="mt-4 rounded-xl border border-ink-100 bg-ink-50 p-3">
              <div className="mb-2 flex items-center justify-between">
                <p className="text-xs font-semibold uppercase tracking-wide text-ink-500">Selected Object</p>
                <button type="button" onClick={removeSelectedAnnotation} className="rounded p-1 text-red-500 hover:bg-red-50">
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>

              {selectedAnnotation.type === 'text' && (
                <div className="mb-2">
                  <label className="mb-1 block text-xs font-medium text-ink-400">Text</label>
                  <input
                    className="input"
                    value={selectedAnnotation.text || ''}
                    onChange={(event) => updateAnnotation({ text: event.target.value })}
                  />
                </div>
              )}

              <div className="grid grid-cols-2 gap-2">
                {selectedAnnotation.type === 'text' && (
                  <>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-ink-400">Font Size</label>
                      <input
                        type="number"
                        min={8}
                        max={72}
                        className="input"
                        value={selectedAnnotation.fontSize || 16}
                        onChange={(event) => updateAnnotation({ fontSize: Number(event.target.value) || 16 })}
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-ink-400">Font Type</label>
                      <select
                        className="input"
                        value={selectedAnnotation.fontFamily || 'Helvetica'}
                        onChange={(event) => updateAnnotation({ fontFamily: event.target.value })}
                      >
                        {FONT_OPTIONS.map((option) => (
                          <option key={option.value} value={option.value}>
                            {option.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="col-span-2 grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => updateAnnotation({ bold: !selectedAnnotation.bold })}
                        className={selectedAnnotation.bold ? 'btn-primary w-full justify-center' : 'btn-secondary w-full justify-center'}
                      >
                        Bold
                      </button>
                      <button
                        type="button"
                        onClick={() => updateAnnotation({ italic: !selectedAnnotation.italic })}
                        className={selectedAnnotation.italic ? 'btn-primary w-full justify-center' : 'btn-secondary w-full justify-center'}
                      >
                        Italic
                      </button>
                    </div>
                  </>
                )}
                <div>
                  <label className="mb-1 block text-xs font-medium text-ink-400">{selectedAnnotation.type === 'text' ? 'Text Color' : 'Stroke Color'}</label>
                  <input
                    type="color"
                    className="h-10 w-full cursor-pointer rounded-xl border border-ink-200 bg-white px-1"
                    value={selectedAnnotation.type === 'text' ? selectedAnnotation.color : selectedAnnotation.strokeColor}
                    onChange={(event) =>
                      selectedAnnotation.type === 'text'
                        ? updateAnnotation({ color: event.target.value })
                        : updateAnnotation({ strokeColor: event.target.value })
                    }
                  />
                </div>
                {selectedAnnotation.type !== 'text' && (
                  <>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-ink-400">Stroke Width</label>
                      <input
                        type="number"
                        min={0.5}
                        max={10}
                        step={0.1}
                        className="input"
                        value={selectedAnnotation.strokeWidth || 1.2}
                        onChange={(event) => updateAnnotation({ strokeWidth: Number(event.target.value) || 1.2 })}
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-ink-400">Fill</label>
                      <input
                        type="color"
                        className="h-10 w-full cursor-pointer rounded-xl border border-ink-200 bg-white px-1"
                        value={selectedAnnotation.fillColor}
                        onChange={(event) => updateAnnotation({ fillColor: event.target.value })}
                      />
                    </div>
                  </>
                )}
                <div>
                  <label className="mb-1 block text-xs font-medium text-ink-400">Width (%)</label>
                  <input
                    type="number"
                    min={MIN_OBJECT_WIDTH}
                    max={100}
                    className="input"
                    value={Math.round(selectedAnnotation.width || 20)}
                    onChange={(event) =>
                      updateAnnotation({
                        width: clamp(Number(event.target.value) || selectedAnnotation.width || 20, MIN_OBJECT_WIDTH, 100),
                      })
                    }
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-ink-400">Height (%)</label>
                  <input
                    type="number"
                    min={MIN_OBJECT_HEIGHT}
                    max={100}
                    className="input"
                    value={Math.round(selectedAnnotation.height || 10)}
                    onChange={(event) =>
                      updateAnnotation({
                        height: clamp(Number(event.target.value) || selectedAnnotation.height || 10, MIN_OBJECT_HEIGHT, 100),
                      })
                    }
                  />
                </div>
              </div>
            </div>
            )}
          </div>

          <div className="mt-4 space-y-2 lg:mt-3 lg:shrink-0">
            <button
              onClick={() => handleDownload('pdf')}
              disabled={!hasLoadedDocument || Boolean(busyAction) || extracting}
              className="btn-primary w-full justify-center disabled:cursor-not-allowed disabled:opacity-50"
            >
              {busyAction === 'download-pdf' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
              Download PDF
            </button>
            {!isPdfMode && (
              <button
                onClick={() => handleDownload('docx')}
                disabled={!hasLoadedDocument || Boolean(busyAction) || extracting}
                className="btn-secondary w-full justify-center disabled:cursor-not-allowed disabled:opacity-50"
              >
                {busyAction === 'download-docx' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
                Download Word
              </button>
            )}
            <button
              onClick={handleMoveToSigning}
              disabled={!hasLoadedDocument || Boolean(busyAction) || extracting}
              className="btn-secondary w-full justify-center disabled:cursor-not-allowed disabled:opacity-50"
            >
              {busyAction === 'move-signing' ? <Loader2 className="h-4 w-4 animate-spin" /> : <SendHorizonal className="h-4 w-4" />}
              Move to Signing
            </button>
          </div>
        </div>

        <div className="card p-4 sm:p-5 lg:max-h-[calc(100vh-170px)] lg:flex lg:flex-col">
          <div className="mb-3 flex items-center gap-2">
            <PenLine className="h-4 w-4 text-sage-600" />
            <h2 className="font-display text-base font-semibold text-ink-800">Editor</h2>
          </div>

          {extracting ? (
            <div className="flex min-h-[320px] items-center justify-center sm:min-h-[520px] lg:min-h-0 lg:flex-1">
              <Loader2 className="h-6 w-6 animate-spin text-ink-400" />
            </div>
          ) : isPdfMode ? (
            <div ref={pdfViewportRef} className="max-h-[70vh] overflow-y-auto overflow-x-hidden rounded-xl border border-ink-100 bg-ink-50 p-2 sm:max-h-[75vh] sm:p-3 lg:min-h-0 lg:flex-1 lg:max-h-none">
              {pdfUrl ? (
                <Document file={pdfUrl} onLoadSuccess={({ numPages: total }) => setNumPages(total)}>
                  <div className="space-y-6">
                    {Array.from({ length: numPages }, (_, index) => index + 1).map((page) => (
                      <div
                        key={page}
                        className="relative mx-auto w-fit"
                        ref={(element) => {
                          if (element) pageRefs.current[page] = element
                        }}
                        onClick={() => setActivePage(page)}
                      >
                        <Page pageNumber={page} width={pdfRenderWidth} renderTextLayer={false} />
                        <div className="pointer-events-none absolute inset-0">
                          {annotationsForPage(page).map((item) => (
                            <div
                              key={item.id}
                              onMouseDown={(event) => {
                                if (editingAnnotationId === item.id && item.type === 'text') return
                                startDraggingAnnotation(event, item, page)
                              }}
                              onDoubleClick={(event) => {
                                event.stopPropagation()
                                startInlineEdit(item)
                              }}
                              onClick={(event) => {
                                event.stopPropagation()
                                setSelectedAnnotationId(item.id)
                              }}
                              className={`pointer-events-auto group absolute ${editingAnnotationId === item.id ? 'cursor-text' : 'cursor-default'} ${selectedAnnotationId === item.id ? 'ring-2 ring-sage-500' : ''}`}
                              style={{
                                left: `${item.x}%`,
                                top: `${item.y}%`,
                                width: `${item.width}%`,
                                height: `${item.height}%`,
                              }}
                              title="Drag object"
                            >
                              {item.type === 'text' ? (
                                <div
                                  ref={editingAnnotationId === item.id ? inlineEditorRef : null}
                                  contentEditable={editingAnnotationId === item.id}
                                  suppressContentEditableWarning
                                  onMouseDown={(event) => event.stopPropagation()}
                                  onClick={(event) => event.stopPropagation()}
                                  onBlur={(event) => {
                                    if (editingAnnotationId === item.id) {
                                      saveInlineEdit(item.id, event.currentTarget.innerText)
                                    }
                                  }}
                                  onKeyDown={(event) => {
                                    if (editingAnnotationId !== item.id) return
                                    if (event.key === 'Enter') {
                                      event.preventDefault()
                                      saveInlineEdit(item.id, event.currentTarget.innerText)
                                    }
                                    if (event.key === 'Escape') {
                                      event.preventDefault()
                                      cancelInlineEdit()
                                    }
                                  }}
                                  className="h-full w-full overflow-hidden rounded border border-dashed border-ink-400 bg-white/85 px-1 py-0.5"
                                  style={{
                                    color: item.color,
                                    fontSize: `${item.fontSize}px`,
                                    fontFamily: getFontPreview(item.fontFamily),
                                    fontWeight: item.bold ? 700 : 400,
                                    fontStyle: item.italic ? 'italic' : 'normal',
                                    lineHeight: 1.2,
                                    cursor: editingAnnotationId === item.id ? 'text' : 'move',
                                  }}
                                >
                                  {item.text}
                                </div>
                              ) : item.type === 'rect' ? (
                                <div
                                  className="h-full w-full rounded"
                                  style={{
                                    backgroundColor: item.fillColor,
                                    border: `${item.strokeWidth || 1.2}px solid ${item.strokeColor}`,
                                  }}
                                />
                              ) : (
                                <div
                                  className="h-full w-full rounded-full"
                                  style={{
                                    backgroundColor: item.fillColor,
                                    border: `${item.strokeWidth || 1.2}px solid ${item.strokeColor}`,
                                  }}
                                />
                              )}
                              <button
                                type="button"
                                onMouseDown={(event) => startResizingAnnotation(event, item, page)}
                                onClick={(event) => event.stopPropagation()}
                                className={`absolute -bottom-2 -right-2 flex h-5 w-5 items-center justify-center rounded-md border border-white bg-sage-600 text-white shadow transition-opacity cursor-nwse-resize ${
                                  selectedAnnotationId === item.id ? 'opacity-100 md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100' : 'opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100'
                                }`}
                                title="Resize object"
                                aria-label="Resize object"
                              >
                                <MoveDiagonal2 className="h-3 w-3" />
                              </button>
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </Document>
              ) : (
                <p className="p-3 text-sm text-ink-500">Upload a PDF to edit directly.</p>
              )}
            </div>
          ) : (
            <textarea
              className="input min-h-[320px] resize-y leading-6 sm:min-h-[520px]"
              value={documentText}
              onChange={(event) => setDocumentText(event.target.value)}
              placeholder="Upload a Word file to start editing text..."
            />
          )}
        </div>
      </div>
    </div>
  )
}
