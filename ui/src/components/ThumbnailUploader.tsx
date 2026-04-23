import { useCallback, useRef, useState } from 'react'
import { Camera, ImagePlus, Trash2 } from 'lucide-react'

import Lightbox from './Lightbox'

import './ThumbnailUploader.css'

const ACCEPT = 'image/png,image/jpeg,image/gif,image/webp'
const MAX_SIZE_MB = 5

interface ThumbnailUploaderProps {
  /** Current thumbnail URL to preview (if any) */
  currentUrl: string | null
  /** Called when the user selects a new file */
  onUpload: (file: File) => void
  /** Called when the user removes the thumbnail */
  onRemove: () => void
}

export default function ThumbnailUploader({
  currentUrl,
  onUpload,
  onRemove,
}: ThumbnailUploaderProps) {
  const [previewUrl, setPreviewUrl] = useState<string | null>(currentUrl)
  const [lightboxSrc, setLightboxSrc] = useState<string | null>(null)
  const [isDragOver, setIsDragOver] = useState(false)
  const [dropError, setDropError] = useState<string | null>(null)
  const [capturing, setCapturing] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const handleFile = useCallback(
    (file: File) => {
      setDropError(null)
      if (!file.type.startsWith('image/')) {
        setDropError('Only image files are supported (PNG, JPEG, GIF, WebP).')
        return
      }
      if (file.size > MAX_SIZE_MB * 1024 * 1024) {
        setDropError(`File is too large. Maximum size is ${MAX_SIZE_MB} MB.`)
        return
      }
      const localUrl = URL.createObjectURL(file)
      setPreviewUrl(localUrl)
      onUpload(file)
    },
    [onUpload],
  )

  const handleFileInput = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0]
      if (file) handleFile(file)
      e.target.value = ''
    },
    [handleFile],
  )

  const handleRemove = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation()
      setPreviewUrl(null)
      setDropError(null)
      onRemove()
    },
    [onRemove],
  )

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault()
      setIsDragOver(false)
      const file = e.dataTransfer.files?.[0]
      if (file) {
        handleFile(file)
      }
    },
    [handleFile],
  )

  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault()
    setIsDragOver(true)
    setDropError(null)
  }, [])

  const handleDragLeave = useCallback(() => {
    setIsDragOver(false)
  }, [])

  const handleCapture = useCallback(
    async (e: React.MouseEvent) => {
      e.stopPropagation()
      setDropError(null)
      setCapturing(true)
      try {
        const app = (window as any).app
        if (!app?.canvas) {
          setDropError('Graph canvas not available for capture.')
          return
        }
        const canvas: HTMLCanvasElement = app.canvas.canvas ?? app.canvas
        if (!canvas || !(canvas instanceof HTMLCanvasElement)) {
          setDropError('Could not access the graph canvas.')
          return
        }
        await new Promise<void>((resolve) => {
          canvas.toBlob(
            (blob) => {
              if (!blob) {
                setDropError('Failed to capture canvas image.')
                resolve()
                return
              }
              const file = new File([blob], 'thumbnail.png', { type: 'image/png' })
              const localUrl = URL.createObjectURL(blob)
              setPreviewUrl(localUrl)
              onUpload(file)
              resolve()
            },
            'image/png',
          )
        })
      } catch (err: any) {
        setDropError('Capture failed: ' + (err?.message ?? 'unknown error'))
      } finally {
        setCapturing(false)
      }
    },
    [onUpload],
  )

  return (
    <div className="wb-thumb-section">
      <div
        className={`wb-thumb-preview${previewUrl ? '' : ' wb-thumb-empty'}${isDragOver ? ' wb-thumb-dragover' : ''}`}
        onClick={() => previewUrl && setLightboxSrc(previewUrl)}
        onDrop={handleDrop}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
      >
        {previewUrl ? (
          <img
            className="wb-thumb-img"
            src={previewUrl}
            alt="Thumbnail"
          />
        ) : (
          <span className="wb-thumb-placeholder">
            {isDragOver ? 'Drop image here' : 'No thumbnail'}
          </span>
        )}

        <div className="wb-thumb-actions">
          <button
            className="wb-btn wb-thumb-btn"
            onClick={(e) => {
              e.stopPropagation()
              fileInputRef.current?.click()
            }}
            title="Upload thumbnail image"
          >
            <ImagePlus size={14} />
            Upload
          </button>
          <button
            className="wb-btn wb-thumb-btn"
            onClick={(e) => void handleCapture(e)}
            title="Capture current graph as thumbnail"
            disabled={capturing}
          >
            <Camera size={14} />
            {capturing ? 'Capturing…' : 'Capture'}
          </button>
          {previewUrl && (
            <button
              className="wb-btn wb-btn-danger wb-thumb-btn"
              onClick={handleRemove}
              title="Remove thumbnail"
            >
              <Trash2 size={14} />
              Remove
            </button>
          )}
        </div>
      </div>

      {dropError && (
        <div className="wb-thumb-error">{dropError}</div>
      )}

      <input
        ref={fileInputRef}
        type="file"
        accept={ACCEPT}
        style={{ display: 'none' }}
        onChange={handleFileInput}
      />

      {lightboxSrc && (
        <Lightbox src={lightboxSrc} onClose={() => setLightboxSrc(null)} />
      )}
    </div>
  )
}
