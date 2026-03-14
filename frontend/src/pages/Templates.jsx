import { useEffect, useRef, useState } from 'react'
import { dsGetTemplates, dsCreateTemplate, dsDeleteTemplate, dsDownloadTemplate } from '../utils/api'
import DropZone from '../components/DropZone'
import TemplateFieldEditor from '../components/TemplateFieldEditor'
import toast from 'react-hot-toast'
import { Plus, Trash2, Search, Download, FileText, Loader2, PenSquare } from 'lucide-react'
import { formatDistanceToNow } from 'date-fns'

export default function Templates({ identity, onRequireAuth }) {
  const isProfile = identity?.mode === 'profile'
  const [templates, setTemplates] = useState([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [files, setFiles] = useState([])
  const [uploading, setUploading] = useState(false)
  const [templateName, setTemplateName] = useState('')
  const [showUpload, setShowUpload] = useState(false)
  const [editingTemplate, setEditingTemplate] = useState(null)
  const isFirstLoadRef = useRef(true)

  const loadTemplates = async ({ silent = false } = {}) => {
    try {
      setLoading(true)
      const response = await dsGetTemplates(search)
      const payload = response.data?.data ?? response.data ?? []
      setTemplates(Array.isArray(payload) ? payload : [])
    } catch {
      if (!silent) toast.error('Failed to load templates')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (!isProfile) {
      setTemplates([])
      setLoading(false)
      return
    }
    const silent = isFirstLoadRef.current
    isFirstLoadRef.current = false
    loadTemplates({ silent })
  }, [search, isProfile])

  const handleUpload = async () => {
    if (!isProfile) {
      toast.error('Sign in to save templates')
      onRequireAuth?.('signup')
      return
    }
    if (!files.length) return toast.error('Select a file first')

    setUploading(true)
    const formData = new FormData()
    formData.append('file', files[0])
    if (templateName) formData.append('name', templateName)

    try {
      await dsCreateTemplate(formData)
      toast.success('Template created')
      setFiles([])
      setTemplateName('')
      setShowUpload(false)
      loadTemplates()
    } catch (error) {
      toast.error(error.response?.data?.detail || 'Upload failed')
    } finally {
      setUploading(false)
    }
  }

  const handleDelete = async (id, name) => {
    if (!isProfile) {
      toast.error('Sign in to manage templates')
      onRequireAuth?.('login')
      return
    }
    if (!window.confirm(`Delete "${name}"?`)) return

    try {
      await dsDeleteTemplate(id)
      toast.success('Template deleted')
      loadTemplates()
    } catch (error) {
      toast.error(error.response?.data?.detail || 'Delete failed')
    }
  }

  const handleDownload = async (template) => {
    if (!isProfile) {
      toast.error('Guest mode does not save templates')
      return
    }
    try {
      await dsDownloadTemplate(template.id, template.original_filename || `${template.name}.pdf`)
    } catch {
      toast.error('Download failed')
    }
  }

  return (
    <>
      <div className="animate-fade-up py-6">
        <div className="mb-8 flex items-center justify-between">
          <div>
            <h1 className="section-title">Templates</h1>
            <p className="mt-1 text-sm text-ink-400">Upload PDFs and drag fields onto pages for your signers</p>
          </div>
          <button onClick={() => (isProfile ? setShowUpload(!showUpload) : onRequireAuth?.('signup'))} className="btn-primary">
            <Plus className="h-4 w-4" />
            New Template
          </button>
        </div>

        {!isProfile && (
          <div className="card mb-6 p-4">
            <p className="text-sm text-ink-500">Guest mode is active. Templates are not saved unless you sign in.</p>
          </div>
        )}

        {showUpload && isProfile && (
          <div className="card mb-6 p-6 animate-fade-up">
            <h2 className="mb-4 font-display text-lg font-semibold text-ink-800">Upload PDF Template</h2>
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
                <label className="block text-sm font-display font-medium text-ink-600">Template Name (optional)</label>
                <input
                  className="input"
                  placeholder="e.g. NDA Agreement"
                  value={templateName}
                  onChange={(event) => setTemplateName(event.target.value)}
                />
                <p className="text-xs text-ink-400">After upload, click Edit Fields to drag and place signer fields.</p>
                <div className="flex gap-3 pt-2">
                  <button onClick={handleUpload} disabled={uploading} className="btn-primary">
                    {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
                    {uploading ? 'Uploading...' : 'Create Template'}
                  </button>
                  <button onClick={() => setShowUpload(false)} className="btn-secondary">
                    Cancel
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        <div className="relative mb-6">
          <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-300" />
          <input
            className="input pl-10"
            placeholder="Search templates..."
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </div>

        {loading ? (
          <div className="flex items-center justify-center py-20">
            <Loader2 className="h-6 w-6 animate-spin text-ink-400" />
          </div>
        ) : templates.length === 0 ? (
          <div className="card flex min-h-[320px] items-center justify-center py-16 text-center">
            <div>
              <FileText className="mx-auto mb-3 h-10 w-10 text-ink-200" />
              <p className="font-display text-ink-400">No templates yet</p>
              <p className="mt-1 text-sm text-ink-300">Upload a PDF to get started</p>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {templates.map((template) => (
              <div key={template.id} className="card group p-5 transition-shadow hover:shadow-md">
                <div className="mb-3 flex items-start justify-between">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-ink-50">
                    <FileText className="h-5 w-5 text-sage-600" />
                  </div>
                  <div className="flex gap-1 opacity-0 transition-opacity group-hover:opacity-100">
                    <button
                      onClick={() => setEditingTemplate(template)}
                      className="rounded-lg p-1.5 text-ink-400 transition-colors hover:bg-indigo-50 hover:text-indigo-600"
                      title="Edit fields"
                    >
                      <PenSquare className="h-4 w-4" />
                    </button>
                    <button
                      onClick={() => handleDownload(template)}
                      className="rounded-lg p-1.5 text-ink-400 transition-colors hover:bg-sage-50 hover:text-sage-600"
                      title="Download template"
                    >
                      <Download className="h-4 w-4" />
                    </button>
                    <button
                      onClick={() => handleDelete(template.id, template.name)}
                      className="rounded-lg p-1.5 text-ink-400 transition-colors hover:bg-red-50 hover:text-red-600"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
                <h3 className="mb-1 truncate font-display text-sm font-semibold leading-snug text-ink-800">{template.name}</h3>
                <p className="font-mono text-xs text-ink-400">
                  {template.created_at
                    ? formatDistanceToNow(new Date(template.created_at), { addSuffix: true })
                    : 'Unknown date'}
                </p>
                <p className="mt-2 text-xs text-ink-500">{template.fields?.length || 0} field(s)</p>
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
