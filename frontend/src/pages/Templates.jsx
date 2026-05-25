import { useEffect, useRef, useState } from 'react'
import { dsGetTemplates, dsCreateTemplate, dsDeleteTemplate, dsDownloadTemplate } from '../utils/api'
import DropZone from '../components/DropZone'
import TemplateFieldEditor from '../components/TemplateFieldEditor'
import toast from '../utils/toast'
import { confirm } from '../utils/confirm'
import { Plus, Trash2, Search, Download, FileText, Loader2, PenSquare } from 'lucide-react'
import { formatDistanceToNow } from 'date-fns'

export default function Templates({ identity, onRequireAuth }) {
  const isProfile = identity?.mode === 'profile'
  const [templates,     setTemplates]     = useState([])
  const [loading,       setLoading]       = useState(true)
  const [search,        setSearch]        = useState('')
  const [files,         setFiles]         = useState([])
  const [uploading,     setUploading]     = useState(false)
  const [templateName,  setTemplateName]  = useState('')
  const [showUpload,    setShowUpload]    = useState(false)
  const [editingTemplate, setEditingTemplate] = useState(null)
  const isFirstLoadRef = useRef(true)

  const loadTemplates = async ({ silent = false } = {}) => {
    try {
      setLoading(true)
      const res = await dsGetTemplates(search)
      const payload = res.data?.data ?? res.data ?? []
      setTemplates(Array.isArray(payload) ? payload : [])
    } catch {
      if (!silent) toast.error('Failed to load templates')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    const silent = isFirstLoadRef.current
    isFirstLoadRef.current = false
    loadTemplates({ silent })
  }, [search])

  const handleUpload = async () => {
    if (!files.length) return toast.error('Select a file first')
    setUploading(true)
    const fd = new FormData()
    fd.append('file', files[0])
    if (templateName) fd.append('name', templateName)
    try {
      await dsCreateTemplate(fd)
      toast.success('Template created')
      setFiles([]); setTemplateName(''); setShowUpload(false)
      loadTemplates()
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Upload failed')
    } finally {
      setUploading(false)
    }
  }

  const handleDelete = async (id, name) => {
    if (!await confirm(`Delete "${name}"?`)) return
    try {
      await dsDeleteTemplate(id)
      toast.success('Template deleted')
      loadTemplates()
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Delete failed')
    }
  }

  const handleDownload = async (template) => {
    try {
      await dsDownloadTemplate(template.id, template.original_filename || `${template.name}.pdf`)
    } catch {
      toast.error('Download failed')
    }
  }

  return (
    <>
      <div className="animate-fade-up py-6">
        {/* Header */}
        <div className="mb-8 flex items-start justify-between gap-4">
          <div>
            <h1 className="section-title">Templates</h1>
            <p className="mt-1 text-sm text-muted-foreground">Upload PDFs and drag fields onto pages for your signers</p>
          </div>
          <button
            onClick={() => setShowUpload(!showUpload)}
            className="btn-primary shrink-0"
          >
            <Plus className="h-4 w-4" />
            New Template
          </button>
        </div>

        {/* Upload panel */}
        {showUpload && (
          <div className="card mb-6 p-6 animate-fade-up">
            <h2 className="mb-4 font-display text-lg font-semibold">Upload PDF Template</h2>
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <DropZone
                onDrop={setFiles}
                files={files}
                onRemove={() => setFiles([])}
                accept={{ 'application/pdf': ['.pdf'] }}
                label="Drop your PDF here"
                hint="Only PDF files are accepted"
              />
              <div className="space-y-4">
                <div>
                  <label className="mb-1 block text-sm font-medium text-muted-foreground">Template Name (optional)</label>
                  <input
                    className="input"
                    placeholder="e.g. NDA Agreement"
                    value={templateName}
                    onChange={(e) => setTemplateName(e.target.value)}
                  />
                </div>
                <p className="text-xs text-muted-foreground">After upload, click Edit Fields to drag and place signer fields.</p>
                <div className="flex gap-3 pt-1">
                  <button onClick={handleUpload} disabled={uploading} className="btn-primary">
                    {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
                    {uploading ? 'Uploading…' : 'Create Template'}
                  </button>
                  <button onClick={() => setShowUpload(false)} className="btn-secondary">Cancel</button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Search */}
        <div className="relative mb-6">
          <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <input
            className="input pl-10"
            placeholder="Search templates…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>

        {/* List */}
        {loading ? (
          <div className="flex items-center justify-center py-20">
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          </div>
        ) : templates.length === 0 ? (
          <div className="card flex min-h-[300px] flex-col items-center justify-center gap-3 py-16 text-center">
            <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-hero shadow-glow">
              <FileText className="h-8 w-8 text-primary-foreground" />
            </div>
            <p className="font-display font-semibold text-foreground">No templates yet</p>
            <p className="text-sm text-muted-foreground">Upload a PDF to get started</p>
            <button onClick={() => setShowUpload(true)} className="btn-primary mt-2">
              <Plus className="h-4 w-4" />
              Upload Template
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {templates.map((template) => (
              <div key={template.id} className="card group flex flex-col gap-4 p-5 transition-smooth hover:-translate-y-1 hover:shadow-elegant">
                <div className="flex items-start justify-between">
                  <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-hero shadow-soft group-hover:scale-110 transition-smooth">
                    <FileText className="h-5 w-5 text-primary-foreground" />
                  </div>
                  <div className="flex gap-1 opacity-0 transition-smooth group-hover:opacity-100">
                    <button
                      onClick={() => setEditingTemplate(template)}
                      className="rounded-lg p-1.5 text-muted-foreground transition-smooth hover:bg-violet-50 hover:text-violet-600 dark:hover:bg-violet-900/20"
                      title="Edit fields"
                    >
                      <PenSquare className="h-4 w-4" />
                    </button>
                    <button
                      onClick={() => handleDownload(template)}
                      className="rounded-lg p-1.5 text-muted-foreground transition-smooth hover:bg-primary/10 hover:text-primary"
                      title="Download"
                    >
                      <Download className="h-4 w-4" />
                    </button>
                    <button
                      onClick={() => handleDelete(template.id, template.name)}
                      className="rounded-lg p-1.5 text-muted-foreground transition-smooth hover:bg-destructive/10 hover:text-destructive"
                      title="Delete"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                <div>
                  <h3 className="truncate font-display text-sm font-semibold leading-snug text-foreground">
                    {template.name}
                  </h3>
                  <p className="mt-1 font-mono text-xs text-muted-foreground">
                    {template.created_at
                      ? formatDistanceToNow(new Date(template.created_at), { addSuffix: true })
                      : 'Unknown date'}
                  </p>
                  <p className="mt-1.5 text-xs text-muted-foreground">{template.fields?.length || 0} field(s)</p>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {editingTemplate && (
        <TemplateFieldEditor
          template={editingTemplate}
          onClose={() => setEditingTemplate(null)}
          onSaved={loadTemplates}
        />
      )}
    </>
  )
}
