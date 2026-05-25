import axios from 'axios'
import { getSupabaseUserId } from './supabase'

const RAW_API_BASE = (
  import.meta.env.VITE_API_BASE_URL ||
  import.meta.env.VITE_API_URL ||
  'http://localhost:8000'
).trim()

export const API_BASE = RAW_API_BASE.replace(/\/+$/, '')
const API_ROOT = API_BASE.endsWith('/api') ? API_BASE : `${API_BASE}/api`

const GUEST_ID_STORAGE_KEY      = 'dm_guest_id'
const WORKSPACE_STORAGE_KEY     = 'dm_workspaces'
const ACTIVE_WORKSPACE_STORAGE_KEY = 'dm_active_workspace_id'

const api = axios.create({ baseURL: API_ROOT })

/* ── Stable guest ID (session-scoped) ── */
const getGuestId = () => {
  const existing = sessionStorage.getItem(GUEST_ID_STORAGE_KEY)?.trim()
  if (existing) return existing
  const id = `guest-${window.crypto?.randomUUID?.() || Date.now().toString(36)}`
  sessionStorage.setItem(GUEST_ID_STORAGE_KEY, id)
  return id
}

export const getCurrentGuestId = getGuestId

/* ── Workspace helpers (client-side only) ── */
export const listWorkspaces = () => {
  try {
    const raw = localStorage.getItem(WORKSPACE_STORAGE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed : []
  } catch { return [] }
}

export const saveWorkspaces = (items) =>
  localStorage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify(items))

export const getActiveWorkspaceId = () =>
  (localStorage.getItem(ACTIVE_WORKSPACE_STORAGE_KEY) || '').trim() || null

export const setActiveWorkspaceId = (workspaceId) => {
  if (!workspaceId) { localStorage.removeItem(ACTIVE_WORKSPACE_STORAGE_KEY); return }
  localStorage.setItem(ACTIVE_WORKSPACE_STORAGE_KEY, workspaceId)
}

export const ensureDefaultWorkspace = (identity) => {
  if (identity?.mode !== 'profile') return null
  const existing = listWorkspaces()
  if (existing.length > 0) {
    const active = getActiveWorkspaceId() || existing[0].id
    setActiveWorkspaceId(active)
    return active
  }
  const workspace = {
    id: window.crypto?.randomUUID?.() || Date.now().toString(36),
    name: 'Personal Workspace',
    description: 'Default workspace',
    active: true,
    created_at: new Date().toISOString(),
  }
  saveWorkspaces([workspace])
  setActiveWorkspaceId(workspace.id)
  return workspace.id
}

/* ── Request interceptor: attach user / workspace IDs ── */
api.interceptors.request.use((config) => {
  config.headers = config.headers || {}
  const userId = getSupabaseUserId() || getGuestId()
  config.headers['X-User-Id'] = userId

  if (getSupabaseUserId()) {
    const wsId = getActiveWorkspaceId()
    if (wsId) config.headers['X-Workspace-Id'] = wsId
  }
  return config
})

/* ── Download helpers ── */
const getFilename = (response, fallback = 'download') => {
  const header = response.headers['content-disposition']
  const match  = header?.match(/filename="?([^\"]+)"?/i)
  return match?.[1] || fallback
}

const triggerDownload = (response, fallbackName) => {
  const blob   = new Blob([response.data])
  const url    = window.URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href  = url
  anchor.download = getFilename(response, fallbackName)
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  window.URL.revokeObjectURL(url)
}

const postSingleFileDownload = async (path, file, fallbackName, extra = {}) => {
  const formData = new FormData()
  formData.append('file', file)
  Object.entries(extra).forEach(([k, v]) => {
    if (v !== undefined && v !== null) formData.append(k, v)
  })
  const response = await api.post(path, formData, { responseType: 'blob' })
  triggerDownload(response, fallbackName)
}

const postMultiFileDownload = async (path, files, fallbackName, extra = {}) => {
  const formData = new FormData()
  files.forEach((file) => formData.append('files', file))
  Object.entries(extra).forEach(([k, v]) => {
    if (v !== undefined && v !== null) formData.append(k, v)
  })
  const response = await api.post(path, formData, { responseType: 'blob' })
  triggerDownload(response, fallbackName)
}

/* ── Templates ── */
export const dsGetTemplates = (query) =>
  api.get('/signing/templates', { params: query ? { q: query } : {} })

export const dsCreateTemplate = (formData) =>
  api.post('/signing/templates', formData, { headers: { 'Content-Type': 'multipart/form-data' } })

export const dsDeleteTemplate = (templateId) =>
  api.delete(`/signing/templates/${templateId}`)

export const dsDownloadTemplate = async (templateId, fallback = `template-${templateId}.pdf`) => {
  const response = await api.get(`/signing/templates/${templateId}/download`, { responseType: 'blob' })
  triggerDownload(response, fallback)
}

export const dsGetTemplateBinary = (templateId) =>
  api.get(`/signing/templates/${templateId}/download`, { responseType: 'arraybuffer' })

export const dsGetTemplateFields = (templateId) =>
  api.get(`/signing/templates/${templateId}/fields`)

export const dsSaveTemplateFields = (templateId, fields) =>
  api.put(`/signing/templates/${templateId}/fields`, { fields })

/* ── Submissions ── */
export const dsCreateSubmission = (payload) =>
  api.post('/signing/submissions', payload)

export const dsGetSubmissions = (params) =>
  api.get('/signing/submissions', { params })

export const dsUpdateSubmissionStatus = (submissionId, status) =>
  api.patch(`/signing/submissions/${submissionId}/status`, { status })

export const dsArchiveSubmission = (submissionId) =>
  api.post(`/signing/submissions/${submissionId}/archive`)

export const dsGetSigningInvite = (token) =>
  api.get(`/signing/sign/${token}`)

export const dsCompleteSigning = (token, values = {}) =>
  api.post(`/signing/sign/${token}/complete`, { values })

/* ── Converter ── */
export const convertDocxToPdf  = (file)  => postSingleFileDownload('/convert/docx-to-pdf', file, 'converted.pdf')
export const convertXlsxToPdf  = (file)  => postSingleFileDownload('/convert/xlsx-to-pdf', file, 'converted.pdf')
export const convertImagesToPdf = (files) => postMultiFileDownload('/convert/images-to-pdf', files, 'images.pdf')
export const convertPdfToDocx   = (file)  => postSingleFileDownload('/convert/pdf-to-docx', file, 'converted.docx')
export const convertPdfToXlsx   = (file)  => postSingleFileDownload('/convert/pdf-to-xlsx', file, 'tables.xlsx')
export const mergePdfs          = (files) => postMultiFileDownload('/convert/merge-pdfs', files, 'merged.pdf')

export const convertAnyToOcr = async (files, sourceUrl, outputFormat = 'txt') => {
  const formData = new FormData()
  ;(files || []).forEach((file) => formData.append('files', file))
  if ((sourceUrl || '').trim()) formData.append('source_url', sourceUrl.trim())
  formData.append('output_format', outputFormat || 'txt')
  const response = await api.post('/convert/any-to-ocr', formData, { responseType: 'blob' })
  triggerDownload(response, outputFormat === 'pdf' ? 'ocr-output.pdf' : 'ocr-output.txt')
}

/* ── AI ── */
export const aiSummarizeTranscript = (transcript, title) =>
  api.post('/ai/summarize', { transcript, title })

export const aiTranscribeAudio = (blob, filename = 'recording.webm') => {
  const fd = new FormData()
  fd.append('file', blob, filename)
  return api.post('/ai/transcribe', fd)
}

export const aiCreateCheckout = (user_email, user_id, plan = 'pro') =>
  api.post('/ai/stripe/checkout', { user_email, user_id, plan })

export const aiDocumentChat = (document_text, question, history = []) =>
  api.post('/ai/chat', { document_text, question, history })

export const aiContractReview = (document_text, filename = '') =>
  api.post('/ai/contract-review', { document_text, filename })

export const aiExtractInvoice = (formData) =>
  api.post('/ai/extract-invoice', formData, { headers: { 'Content-Type': 'multipart/form-data' } })

export const aiWriteAssist = (text, action, language = 'English') =>
  api.post('/ai/write-assist', { text, action, language })

/* ── Editor ── */
export const editorExtractText = async (file) => {
  const formData = new FormData()
  formData.append('file', file)
  return api.post('/convert/editor/extract', formData, { headers: { 'Content-Type': 'multipart/form-data' } })
}

export const editorRenderBlob = async ({ text, filename, outputFormat }) => {
  const formData = new FormData()
  formData.append('text', text)
  formData.append('filename', filename || 'edited-document')
  formData.append('output_format', outputFormat || 'pdf')
  const response = await api.post('/convert/editor/render', formData, { responseType: 'blob' })
  return {
    blob:     response.data,
    filename: getFilename(response, `edited-document.${outputFormat === 'docx' ? 'docx' : 'pdf'}`),
  }
}

export const editorAnnotatePdfBlob = async ({ file, annotations, filename }) => {
  const formData = new FormData()
  formData.append('file', file)
  formData.append('annotations', JSON.stringify(annotations || []))
  formData.append('filename', filename || 'edited-document')
  const response = await api.post('/convert/editor/annotate-pdf', formData, {
    responseType: 'blob',
    headers: { 'Content-Type': 'multipart/form-data' },
  })
  return {
    blob:     response.data,
    filename: getFilename(response, 'edited-document.pdf'),
  }
}
