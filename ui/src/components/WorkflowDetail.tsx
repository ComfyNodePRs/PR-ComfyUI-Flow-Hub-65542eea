import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeft,
  Loader2,
  Save,
  Trash2,
} from 'lucide-react'

import * as api from '../api/workflowApi'
import { useCategories } from '../hooks/useCategories'
import type { ThumbnailState, Workflow } from '../types'
import { formatDate, parseTags } from '../utils/format'

import AlertDialog from './AlertDialog'
import Autocomplete from './Autocomplete'
import ConfirmDialog from './ConfirmDialog'
import ThumbnailUploader from './ThumbnailUploader'

import './WorkflowDetail.css'

const CATEGORY_RE = /^[^\\/*?"<>|:]+$/

interface WorkflowDetailProps {
  workflowId: number
  onBack: () => void
}

export default function WorkflowDetail({
  workflowId,
  onBack,
}: WorkflowDetailProps) {
  const [wf, setWf] = useState<Workflow | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [alert, setAlert] = useState<string | null>(null)

  // Form fields
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [tagsText, setTagsText] = useState('')
  const [category, setCategory] = useState('')
  const [thumbState, setThumbState] = useState<ThumbnailState>(null)

  // Dirty detection
  const initialRef = useRef({
    name: '',
    description: '',
    tags: '',
    category: '',
    thumb: null as ThumbnailState,
  })

  // Delete dialog
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false)
  const [deleteFile, setDeleteFile] = useState(false)

  // New category confirm
  const [newCategoryConfirm, setNewCategoryConfirm] = useState<string | null>(
    null,
  )

  const { categoryNames, refresh: refreshCategories } =
    useCategories()

  // Fetch workflow
  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError(null)

    Promise.all([api.getWorkflow(workflowId)]).then(
      ([data]) => {
        if (cancelled) return
        setWf(data)
        setName(data.name || '')
        setDescription(data.description || '')
        const t = parseTags(data.tags).join(', ')
        setTagsText(t)
        setCategory(data.category || '')
        const initialThumb: ThumbnailState = data.thumbnail ? 'keep' : null
        setThumbState(initialThumb)
        initialRef.current = {
          name: data.name || '',
          description: data.description || '',
          tags: t,
          category: data.category || '',
          thumb: initialThumb,
        }
        setLoading(false)
      },
      (err) => {
        if (cancelled) return
        setError(err?.message ?? 'Failed to load workflow')
        setLoading(false)
      },
    )

    return () => {
      cancelled = true
    }
  }, [workflowId])

  const isDirty = useMemo(() => {
    const init = initialRef.current
    return (
      name !== init.name ||
      description !== init.description ||
      tagsText !== init.tags ||
      category !== init.category ||
      thumbState !== init.thumb
    )
  }, [name, description, tagsText, category, thumbState])

  const handleCategoryChange = useCallback((val: string) => {
    setCategory(val)
  }, [])

  const handleSave = useCallback(async () => {
    const cat = category.trim()
    if (!cat) {
      setAlert('Category is required.')
      return
    }
    if (!CATEGORY_RE.test(cat)) {
      setAlert('Category: characters \\ / * ? " < > | : are not allowed.')
      return
    }
    if (cat !== initialRef.current.category && !categoryNames.includes(cat)) {
      setNewCategoryConfirm(cat)
      return
    }
    await doSave(cat)
  }, [category, categoryNames])

  const doSave = useCallback(async (cat: string) => {
    try {
      const tags = tagsText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
      await api.updateWorkflow(workflowId, {
        name,
        description,
        tags: JSON.stringify(tags),
        category: cat,
      })
      // Apply thumbnail changes (deferred until save)
      try {
        if (thumbState instanceof File) {
          await api.uploadThumbnail(workflowId, thumbState)
        } else if (thumbState === 'removed') {
          await api.deleteThumbnail(workflowId)
        }
      } catch (e: any) {
        setAlert('Thumbnail update failed: ' + (e?.message ?? 'unknown error'))
        return
      }
      await refreshCategories()
      onBack()
    } catch (e: any) {
      setAlert('Save failed: ' + (e?.message ?? 'unknown error'))
    }
  }, [
    workflowId,
    name,
    description,
    tagsText,
    thumbState,
    refreshCategories,
    onBack,
  ])

  const handleDelete = useCallback(async () => {
    if (!wf) return
    setDeleteDialogOpen(false)
    try {
      await api.deleteWorkflow(wf.id, { deleteFile })
      await refreshCategories()
      onBack()
    } catch (e: any) {
      setAlert('Delete failed: ' + (e?.message ?? 'unknown error'))
    }
  }, [wf, deleteFile, refreshCategories, onBack])

  const handleThumbnailUpload = useCallback((file: File) => {
    setThumbState(file)
  }, [])

  const handleThumbnailRemove = useCallback(() => {
    setThumbState('removed')
  }, [])

  if (loading) {
    return (
      <div className="wb-detail-loading">
        <Loader2 size={20} className="wb-spin" />
        Loading...
      </div>
    )
  }

  if (error || !wf) {
    return <div className="wb-empty wb-error">{error || 'Not found'}</div>
  }

  return (
    <div className="wb-detail">
      <div className="wb-form-row">
        <label className="wb-form-row-item wb-field">
          Name
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
      </div>

      <div className="wb-form-row">
        <label className="wb-form-row-item wb-field">
          Category *
          <Autocomplete
            items={categoryNames}
            value={category}
            onChange={handleCategoryChange}
          />
        </label>
        <label className="wb-form-row-item wb-field">
          Tags (comma-separated)
          <input
            type="text"
            placeholder="tag1, tag2, ..."
            value={tagsText}
            onChange={(e) => setTagsText(e.target.value)}
          />
        </label>
      </div>

      <div className="wb-form-row wb-thumb-desc-row">
        <div className="wb-form-row-item wb-thumb-wrapper">
          <span className="wb-field-label">Thumbnail</span>
          <ThumbnailUploader
            currentUrl={api.thumbnailUrl(wf.thumbnail)}
            onUpload={handleThumbnailUpload}
            onRemove={handleThumbnailRemove}
          />
        </div>
        <label className="wb-form-row-item wb-desc-field wb-field">
          Description
          <textarea
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </label>
      </div>

      <div className="wb-detail-meta">
        File: {wf.filepath}
        &nbsp;·&nbsp; Created by: {wf.created_by || '—'}
        &nbsp;·&nbsp; Updated by: {wf.updated_by || '—'}
        &nbsp;·&nbsp; Created: {formatDate(wf.created_at)}
        &nbsp;·&nbsp; Updated: {formatDate(wf.updated_at)}
      </div>

      <div className="wb-detail-actions">
        <button className="wb-btn" onClick={onBack}>
          <ArrowLeft size={14} />
          Back
        </button>
        <button
          className="wb-btn"
          disabled={!isDirty}
          onClick={() => void handleSave()}
        >
          <Save size={14} />
          Save Changes
        </button>
        <button
          className="wb-btn wb-btn-danger"
          onClick={() => {
            setDeleteFile(false)
            setDeleteDialogOpen(true)
          }}
        >
          <Trash2 size={14} />
          Delete
        </button>
      </div>

      {/* Delete confirm */}
      {deleteDialogOpen && (
        <ConfirmDialog
          title="Delete Workflow"
          message={`"${wf.name || wf.filename}" will be removed from FlowHub.`}
          warn
          onConfirm={() => void handleDelete()}
          onCancel={() => setDeleteDialogOpen(false)}
        >
          <label className="wb-checkbox-label">
            <input
              type="checkbox"
              checked={deleteFile}
              onChange={(e) => setDeleteFile(e.target.checked)}
            />
            Also delete the original .json file from disk
          </label>
        </ConfirmDialog>
      )}

      {/* New category confirm */}
      {newCategoryConfirm && (
        <ConfirmDialog
          title="Create New Category"
          message={`Category "${newCategoryConfirm}" will be newly created. Continue?`}
          onConfirm={() => {
            const cat = newCategoryConfirm
            setNewCategoryConfirm(null)
            void doSave(cat)
          }}
          onCancel={() => setNewCategoryConfirm(null)}
        />
      )}

      {alert && <AlertDialog message={alert} onClose={() => setAlert(null)} />}
    </div>
  )
}
