import { useMemo, useRef, useState } from 'react'
import { Upload, X } from 'lucide-react'

function toAcceptString(accept) {
  if (!accept) return ''

  return Object.entries(accept)
    .flatMap(([mimeType, extensions]) => {
      if (!Array.isArray(extensions) || extensions.length === 0) return mimeType
      return [mimeType, ...extensions]
    })
    .join(',')
}

export default function DropZone({
  onDrop,
  files = [],
  onRemove,
  accept,
  multiple = false,
  label = 'Drop files here or click to upload',
  hint,
}) {
  const inputRef = useRef(null)
  const [isDragging, setIsDragging] = useState(false)
  const acceptString = useMemo(() => toAcceptString(accept), [accept])

  const handleFiles = (fileList) => {
    if (!fileList?.length) return
    onDrop(Array.from(fileList))
  }

  return (
    <div>
      <input
        ref={inputRef}
        type="file"
        className="hidden"
        accept={acceptString}
        multiple={multiple}
        onChange={(event) => {
          handleFiles(event.target.files)
          event.target.value = ''
        }}
      />

      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        onDragOver={(event) => {
          event.preventDefault()
          setIsDragging(true)
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={(event) => {
          event.preventDefault()
          setIsDragging(false)
          handleFiles(event.dataTransfer.files)
        }}
        className={`w-full rounded-xl border-2 border-dashed p-5 text-left transition-colors ${
          isDragging ? 'border-sage-400 bg-sage-50' : 'border-ink-200 bg-white hover:border-sage-300'
        }`}
      >
        <div className="flex items-center gap-3">
          <div className="rounded-lg bg-ink-100 p-2 text-ink-500">
            <Upload className="h-4 w-4" />
          </div>
          <div>
            <p className="font-display text-sm font-semibold text-ink-700">{label}</p>
            {hint && <p className="text-xs text-ink-400">{hint}</p>}
          </div>
        </div>
      </button>

      {files.length > 0 && (
        <div className="mt-3 space-y-2">
          {files.map((file, index) => (
            <div key={`${file.name}-${index}`} className="flex items-center justify-between rounded-lg bg-ink-50 px-3 py-2">
              <p className="truncate pr-3 text-xs text-ink-600">{file.name}</p>
              <button
                type="button"
                onClick={() => onRemove(index)}
                className="rounded p-1 text-ink-400 transition-colors hover:bg-ink-100 hover:text-ink-600"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
