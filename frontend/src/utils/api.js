import axios from 'axios'

const RAW_API_BASE = (
  import.meta.env.VITE_API_BASE_URL ||
  import.meta.env.VITE_API_URL ||
  'http://localhost:8000'
).trim()

export const API_BASE = RAW_API_BASE.replace(/\/+$/, '')
const API_ROOT = API_BASE.endsWith('/api') ? API_BASE : `${API_BASE}/api`
const AUTH_STORAGE_KEY = 'dm_auth_user'
const GUEST_ID_STORAGE_KEY = 'dm_guest_id'
const WORKSPACE_STORAGE_KEY = 'dm_workspaces'
const ACTIVE_WORKSPACE_STORAGE_KEY = 'dm_active_workspace_id'

const api = axios.create({
  baseURL: API_ROOT,
})

const readAuthUser = () => {
  try {
    const raw = localStorage.getItem(AUTH_STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    if (parsed?.id && parsed?.email) return parsed
  } catch {
    // Ignore malformed storage and fallback to guest mode.
  }
  return null
}

const writeAuthUser = (user) => {
  localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(user))
}

const getGuestId = () => {
  const existing = sessionStorage.getItem(GUEST_ID_STORAGE_KEY)?.trim()
  if (existing) return existing
  const generated = `guest-${window.crypto?.randomUUID?.() || Date.now().toString(36)}`
  sessionStorage.setItem(GUEST_ID_STORAGE_KEY, generated)
  return generated
}

const getTransientGuestId = () => `guest-ephemeral-${window.crypto?.randomUUID?.() || Date.now().toString(36)}`

export const getCurrentIdentity = () => {
  const authUser = readAuthUser()
  if (authUser) {
    return { mode: 'profile', user: authUser, userId: authUser.id }
  }
  return { mode: 'guest', user: null, userId: getGuestId() }
}

export const clearAuthUser = () => {
  localStorage.removeItem(AUTH_STORAGE_KEY)
}

export const listWorkspaces = () => {
  try {
    const raw = localStorage.getItem(WORKSPACE_STORAGE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

export const saveWorkspaces = (items) => {
  localStorage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify(items))
}

export const getActiveWorkspaceId = () => (localStorage.getItem(ACTIVE_WORKSPACE_STORAGE_KEY) || '').trim() || null

export const setActiveWorkspaceId = (workspaceId) => {
  if (!workspaceId) {
    localStorage.removeItem(ACTIVE_WORKSPACE_STORAGE_KEY)
    return
  }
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

const getStoredUserId = () => {
  const authUser = readAuthUser()
  if (authUser?.id) {
    return authUser.id
  }
  return getTransientGuestId()
}

api.interceptors.request.use((config) => {
  config.headers = config.headers || {}
  config.headers['X-User-Id'] = getStoredUserId()
  const authUser = readAuthUser()
  if (authUser?.id) {
    const workspaceId = getActiveWorkspaceId()
    if (workspaceId) config.headers['X-Workspace-Id'] = workspaceId
  }
  return config
})

const getFilename = (response, fallback = 'download') => {
  const header = response.headers['content-disposition']
  const match = header?.match(/filename="?([^\"]+)"?/i)
  return match?.[1] || fallback
}

const triggerDownload = (response, fallbackName) => {
  const blob = new Blob([response.data])
  const url = window.URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = getFilename(response, fallbackName)
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  window.URL.revokeObjectURL(url)
}

const postSingleFileDownload = async (path, file, fallbackName, extra = {}) => {
  const formData = new FormData()
  formData.append('file', file)

  Object.entries(extra).forEach(([key, value]) => {
    if (value !== undefined && value !== null) formData.append(key, value)
  })

  const response = await api.post(path, formData, { responseType: 'blob' })
  triggerDownload(response, fallbackName)
}

const postMultiFileDownload = async (path, files, fallbackName, extra = {}) => {
  const formData = new FormData()
  files.forEach((file) => formData.append('files', file))

  Object.entries(extra).forEach(([key, value]) => {
    if (value !== undefined && value !== null) formData.append(key, value)
  })

  const response = await api.post(path, formData, { responseType: 'blob' })
  triggerDownload(response, fallbackName)
}

export const dsGetTemplates = (query) =>
  api.get('/signing/templates', { params: query ? { q: query } : {} })

export const dsCreateTemplate = (formData) =>
  api.post('/signing/templates', formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
  })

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

export const convertDocxToPdf = (file) =>
  postSingleFileDownload('/convert/docx-to-pdf', file, 'converted.pdf')

export const convertXlsxToPdf = (file) =>
  postSingleFileDownload('/convert/xlsx-to-pdf', file, 'converted.pdf')

export const convertImagesToPdf = (files) =>
  postMultiFileDownload('/convert/images-to-pdf', files, 'images.pdf')

export const convertPdfToDocx = (file) =>
  postSingleFileDownload('/convert/pdf-to-docx', file, 'converted.docx')

export const convertPdfToXlsx = (file) =>
  postSingleFileDownload('/convert/pdf-to-xlsx', file, 'tables.xlsx')

export const mergePdfs = (files) =>
  postMultiFileDownload('/convert/merge-pdfs', files, 'merged.pdf')

export const convertAnyToOcr = async (files, sourceUrl, outputFormat = 'txt') => {
  const formData = new FormData()
  ;(files || []).forEach((file) => formData.append('files', file))
  if ((sourceUrl || '').trim()) formData.append('source_url', sourceUrl.trim())
  formData.append('output_format', outputFormat || 'txt')
  const response = await api.post('/convert/any-to-ocr', formData, { responseType: 'blob' })
  triggerDownload(response, outputFormat === 'pdf' ? 'ocr-output.pdf' : 'ocr-output.txt')
}

export const editorExtractText = async (file) => {
  const formData = new FormData()
  formData.append('file', file)
  return api.post('/convert/editor/extract', formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
  })
}

export const editorRenderBlob = async ({ text, filename, outputFormat }) => {
  const formData = new FormData()
  formData.append('text', text)
  formData.append('filename', filename || 'edited-document')
  formData.append('output_format', outputFormat || 'pdf')

  const response = await api.post('/convert/editor/render', formData, { responseType: 'blob' })
  return {
    blob: response.data,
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
    blob: response.data,
    filename: getFilename(response, 'edited-document.pdf'),
  }
}

export const dsSignup = async ({ email, password, name, migrateGuestData = true }) => {
  const response = await api.post('/signing/auth/signup', {
    email,
    password,
    name,
    migrate_guest_data: migrateGuestData,
  })
  if (response.data?.user) writeAuthUser(response.data.user)
  return response
}

export const dsLogin = async ({ email, password }) => {
  const response = await api.post('/signing/auth/login', { email, password })
  if (response.data?.user) writeAuthUser(response.data.user)
  return response
}

export const dsGoogleAuth = async (idToken) => {
  const response = await api.post('/signing/auth/google', { id_token: idToken })
  if (response.data?.user) writeAuthUser(response.data.user)
  return response
}

export const dsMe = () => api.get('/signing/auth/me')
