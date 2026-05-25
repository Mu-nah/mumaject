import { useState } from 'react'
import DropZone from '../components/DropZone'
import toast from '../utils/toast'
import { Loader2, Download, Image, FileText, FileSpreadsheet, GitMerge, ScanSearch } from 'lucide-react'
import {
  convertDocxToPdf, convertXlsxToPdf, convertImagesToPdf,
  convertPdfToDocx, convertPdfToXlsx, mergePdfs, convertAnyToOcr,
} from '../utils/api'

const tools = [
  {
    id: 'docx-pdf',
    label: 'Word → PDF',
    icon: FileText,
    gradient: 'from-blue-500 to-blue-600',
    accept: {
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document': ['.docx'],
      'application/msword': ['.doc'],
    },
    multiple: false,
    hint: 'Upload a .docx or .doc file',
    handler: (files) => convertDocxToPdf(files[0]),
    note: 'Requires LibreOffice installed on the server',
  },
  {
    id: 'xlsx-pdf',
    label: 'Excel → PDF',
    icon: FileSpreadsheet,
    gradient: 'from-emerald-500 to-emerald-600',
    accept: {
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['.xlsx'],
      'application/vnd.ms-excel': ['.xls'],
    },
    multiple: false,
    hint: 'Upload a .xlsx or .xls file',
    handler: (files) => convertXlsxToPdf(files[0]),
    note: 'Requires LibreOffice installed on the server',
  },
  {
    id: 'images-pdf',
    label: 'Images → PDF',
    icon: Image,
    gradient: 'from-violet-500 to-violet-600',
    accept: { 'image/*': ['.jpg', '.jpeg', '.png', '.webp', '.bmp'] },
    multiple: true,
    hint: 'Upload one or more images — order matters',
    handler: (files) => convertImagesToPdf(files),
  },
  {
    id: 'pdf-docx',
    label: 'PDF → Word',
    icon: FileText,
    gradient: 'from-amber-500 to-amber-600',
    accept: { 'application/pdf': ['.pdf'] },
    multiple: false,
    hint: 'Upload a PDF to convert to .docx',
    handler: (files) => convertPdfToDocx(files[0]),
  },
  {
    id: 'pdf-xlsx',
    label: 'PDF → Excel',
    icon: FileSpreadsheet,
    gradient: 'from-teal-500 to-teal-600',
    accept: { 'application/pdf': ['.pdf'] },
    multiple: false,
    hint: 'PDF must contain tables to extract',
    handler: (files) => convertPdfToXlsx(files[0]),
    note: 'Best results with PDFs that have clear table structures',
  },
  {
    id: 'merge-pdf',
    label: 'Merge PDFs',
    icon: GitMerge,
    gradient: 'from-rose-500 to-rose-600',
    accept: { 'application/pdf': ['.pdf'] },
    multiple: true,
    hint: 'Upload multiple PDFs to merge into one',
    handler: (files) => mergePdfs(files),
  },
  {
    id: 'any-ocr',
    label: 'Any → OCR Text',
    icon: ScanSearch,
    gradient: 'from-orange-500 to-orange-600',
    accept: {
      'image/*': ['.jpg', '.jpeg', '.png', '.webp', '.bmp', '.tiff'],
      'application/pdf': ['.pdf'],
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document': ['.docx'],
      'text/plain': ['.txt'],
      'video/*': ['.mp4', '.mov', '.avi', '.mkv', '.webm'],
    },
    multiple: true,
    hint: 'Upload files and/or provide a URL link',
    handler: (files, options) => convertAnyToOcr(files, options?.sourceUrl, options?.outputFormat),
    hasUrlInput: true,
    hasOutputFormat: true,
    note: 'Supports image, PDF, DOCX, TXT, URL, and video (frame OCR). Requires Tesseract and ffmpeg on server.',
  },
]

function ConvertCard({ tool }) {
  const [files,        setFiles]        = useState([])
  const [loading,      setLoading]      = useState(false)
  const [sourceUrl,    setSourceUrl]    = useState('')
  const [outputFormat, setOutputFormat] = useState('txt')
  const Icon = tool.icon

  const handleConvert = async () => {
    if (!files.length && !sourceUrl.trim()) return toast.error('Upload a file or provide a link first')
    setLoading(true)
    try {
      await tool.handler(files, { sourceUrl, outputFormat })
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Conversion failed')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="group card flex flex-col gap-4 p-6 transition-smooth hover:-translate-y-1 hover:shadow-elegant">
      <div className="flex items-center gap-4">
        <div className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br ${tool.gradient} shadow-glow group-hover:scale-110 transition-smooth`}>
          <Icon className="h-6 w-6 text-white" />
        </div>
        <h3 className="font-display text-base font-bold text-foreground">{tool.label}</h3>
      </div>

      <DropZone
        onDrop={setFiles}
        files={files}
        onRemove={(i) => setFiles(files.filter((_, idx) => idx !== i))}
        accept={tool.accept}
        multiple={tool.multiple}
        hint={tool.hint}
        label="Drop file here or click to browse"
      />

      {tool.hasUrlInput && (
        <div>
          <label className="mb-1 block text-xs font-medium text-muted-foreground">Link (optional)</label>
          <input
            className="input text-sm"
            placeholder="https://example.com/file-or-page"
            value={sourceUrl}
            onChange={(e) => setSourceUrl(e.target.value)}
          />
        </div>
      )}

      {tool.hasOutputFormat && (
        <div>
          <label className="mb-1 block text-xs font-medium text-muted-foreground">OCR Output</label>
          <select className="input text-sm" value={outputFormat} onChange={(e) => setOutputFormat(e.target.value)}>
            <option value="txt">Text (.txt)</option>
            <option value="pdf">Searchable PDF (.pdf)</option>
          </select>
        </div>
      )}

      {tool.note && (
        <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-700 dark:border-amber-900/40 dark:bg-amber-900/20 dark:text-amber-400">
          {tool.note}
        </p>
      )}

      <button
        onClick={handleConvert}
        disabled={loading || (!files.length && !sourceUrl.trim())}
        className="btn-primary justify-center"
      >
        {loading ? (
          <><Loader2 className="h-4 w-4 animate-spin" />Converting…</>
        ) : (
          <><Download className="h-4 w-4" />Convert &amp; Download</>
        )}
      </button>
    </div>
  )
}

export default function Converter() {
  return (
    <div className="animate-fade-up py-8">
      <div className="mb-8">
        <h1 className="section-title">Document Converter</h1>
        <p className="mt-1 text-sm text-muted-foreground">Convert files between formats — all processed on your server</p>
      </div>
      <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
        {tools.map((tool) => (
          <ConvertCard key={tool.id} tool={tool} />
        ))}
      </div>
    </div>
  )
}
