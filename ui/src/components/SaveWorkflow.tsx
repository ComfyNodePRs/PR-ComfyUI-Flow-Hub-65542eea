import { useCallback, useEffect, useState } from 'react'
import { ArrowLeft, Loader2, Upload as PublishIcon } from 'lucide-react'

import * as api from '../api/workflowApi'
import { useAppContext } from '../contexts/AppContext'
import { useCategories } from '../hooks/useCategories'
import type { ThumbnailState, Workflow } from '../types'
import { parseTags } from '../utils/format'

import AlertDialog from './AlertDialog'
import Autocomplete from './Autocomplete'
import ConfirmDialog from './ConfirmDialog'
import ThumbnailUploader from './ThumbnailUploader'

import './SaveWorkflow.css'

const CATEGORY_RE = /^[^\\/*?"<>|:]+$/

interface PublishWorkflowProps {
  onPublished: () => void
  onBack: () => void
}

export default function PublishWorkflow({ onPublished, onBack }: PublishWorkflowProps) {
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [tagsText, setTagsText] = useState('')
  const [category, setCategory] = useState('')
  const [thumbState, setThumbState] = useState<ThumbnailState>(null)
  const [existingWf, setExistingWf] = useState<Workflow | null>(null)
  const [saving, setSaving] = useState(false)
  const [alert, setAlert] = useState<string | null>(null)
  const [overwriteConfirm, setOverwriteConfirm] = useState<{
    dup: Workflow
    workflowData: Record<string, unknown>
  } | null>(null)
  const [newCategoryConfirm, setNewCategoryConfirm] = useState<{
    message: string
    workflowData: Record<string, unknown>
  } | null>(null)

  const { categoryNames, refresh: refreshCategories } =
    useCategories()
  const { registerRefresh, publishSourcePath } = useAppContext()

  // Cached JSON of the personal source workflow (when launched from Personal).
  // When null and no source path is set, publish falls back to the current
  // ComfyUI canvas via app.graphToPrompt().
  const [sourceWorkflowJson, setSourceWorkflowJson] = useState<
    Record<string, unknown> | null
  >(null)

  // Initialize/reset form. When a personal source path is provided we use the
  // selected file's name and JSON; otherwise we fall back to the current
  // ComfyUI canvas (document.title + app.graphToPrompt()).
  const initFromCurrentWorkflow = useCallback(() => {
    setDescription('')
    setTagsText('')
    setCategory('')
    setThumbState(null)
    setExistingWf(null)
    setSourceWorkflowJson(null)

    const lookupExisting = (suggestedName: string) => {
      if (!suggestedName) return
      api
        .listWorkflows({ query: suggestedName })
        .then((result) => {
          const existing = result.workflows?.find(
            (w) =>
              (w.name || '').toLowerCase() === suggestedName.toLowerCase(),
          )
          if (existing) {
            setExistingWf(existing)
            setDescription(existing.description || '')
            setTagsText(parseTags(existing.tags).join(', '))
            setCategory(existing.category || '')
            if (existing.thumbnail) setThumbState('keep')
          }
        })
        .catch(() => {
          /* ignore */
        })
    }

    if (publishSourcePath) {
      // Loaded from Personal: use the selected file's name and JSON.
      api
        .getPersonalWorkflow(publishSourcePath)
        .then((wf) => {
          const suggestedName =
            wf.name ||
            (wf.filename || '').replace(/\.json$/i, '') ||
            ''
          setName(suggestedName)
          // workflow_json may already be parsed by the server; normalize.
          let json: Record<string, unknown> | null = null
          const raw = wf.workflow_json as unknown
          if (raw && typeof raw === 'object') {
            json = raw as Record<string, unknown>
          } else if (typeof raw === 'string') {
            try {
              json = JSON.parse(raw)
            } catch {
              json = null
            }
          }
          setSourceWorkflowJson(json)
          lookupExisting(suggestedName)
        })
        .catch((e: any) => {
          setAlert(
            'Failed to read selected workflow: ' +
              (e?.message ?? 'unknown error'),
          )
        })
      return
    }

    // Fallback: current ComfyUI canvas.
    let suggestedName = ''
    try {
      const title = document.title || ''
      const match = title
        .replace(/^\*\s*/, '')
        .replace(/\s*[-–—]\s*ComfyUI.*$/i, '')
        .trim()
      if (match && match !== 'ComfyUI') suggestedName = match
    } catch {
      /* ignore */
    }
    setName(suggestedName)
    lookupExisting(suggestedName)
  }, [publishSourcePath])

  useEffect(() => {
    initFromCurrentWorkflow()
  }, [initFromCurrentWorkflow])

  // Register reset action for the toolbar refresh button
  useEffect(() => {
    registerRefresh(initFromCurrentWorkflow, false)
    return () => registerRefresh(null, false)
  }, [registerRefresh, initFromCurrentWorkflow])

  const handleCategoryChange = useCallback((val: string) => {
    setCategory(val)
  }, [])

  const handleThumbUpload = useCallback((file: File) => {
    setThumbState(file)
  }, [])

  const handleThumbRemove = useCallback(() => {
    setThumbState('removed')
  }, [])

  const handleSave = useCallback(async () => {
    const trimmedName = name.trim()
    if (!trimmedName) {
      setAlert('Please enter a workflow name.')
      return
    }

    const cat = category.trim()
    if (!cat) {
      setAlert('Category is required.')
      return
    }
    if (!CATEGORY_RE.test(cat)) {
      setAlert('Category: characters \\ / * ? " < > | : are not allowed.')
      return
    }

    // Determine workflow data: prefer the selected personal file, fall back
    // to the currently open ComfyUI canvas.
    let workflowData: Record<string, unknown>
    if (publishSourcePath) {
      if (!sourceWorkflowJson) {
        setAlert('Selected workflow is not loaded yet. Please try again.')
        return
      }
      workflowData = sourceWorkflowJson
    } else {
      try {
        const app = (window as any).app
        const prompt = await app.graphToPrompt()
        workflowData = prompt.workflow
      } catch (e: any) {
        setAlert(
          'Failed to extract current workflow: ' +
            (e?.message ?? 'unknown error'),
        )
        return
      }
    }

    // Check for duplicate
    const filename = trimmedName.replace(/ /g, '_') + '.json'
    try {
      const dup = await api.checkDuplicate(cat, filename)
      if (dup) {
        setOverwriteConfirm({ dup, workflowData })
        return
      }
    } catch {
      /* duplicate check failed, proceed */
    }

    // Check for new category
    const isNewCat = cat && !categoryNames.includes(cat)
    if (isNewCat) {
      setNewCategoryConfirm({
        message: `Category "${cat}" will be newly created. Continue?`,
        workflowData,
      })
      return
    }

    await doSave(workflowData)
  }, [name, category, description, tagsText, thumbState, existingWf, categoryNames, publishSourcePath, sourceWorkflowJson])

  const doSave = useCallback(
    async (
      workflowData: Record<string, unknown>,
      overwriteId?: number,
    ) => {
      setSaving(true)
      const tags = tagsText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)

      try {
        let savedId: number

        if (overwriteId) {
          // Update existing — server fills in updated_by automatically.
          const updated = await api.updateWorkflow(overwriteId, {
            name: name.trim(),
            description,
            tags: JSON.stringify(tags),
            category: category.trim(),
            workflow_json: workflowData,
          })
          savedId = updated.id
        } else {
          // New publish entry — server fills in created_by/updated_by.
          const saved = await api.publishCurrentWorkflow({
            name: name.trim(),
            category: category.trim(),
            description,
            tags: JSON.stringify(tags),
            workflow_json: workflowData,
          })
          savedId = saved.id
        }

        // Handle thumbnail
        await handleThumbnailForSave(savedId, Boolean(overwriteId))

        await refreshCategories()
        onPublished()
      } catch (e: any) {
        setAlert('Save failed: ' + (e?.message ?? 'unknown error'))
      } finally {
        setSaving(false)
      }
    },
    [
      name,
      description,
      tagsText,
      category,
      thumbState,
      existingWf,
      refreshCategories,
      onPublished,
    ],
  )

  const handleThumbnailForSave = useCallback(
    async (workflowId: number, isOverwrite: boolean) => {
      if (thumbState instanceof File) {
        try {
          await api.uploadThumbnail(workflowId, thumbState)
        } catch {
          /* ignore */
        }
        return
      }

      if (isOverwrite) {
        // For overwrite, the form is the source of truth. Anything other
        // than a newly uploaded file means the user did not provide a
        // thumbnail this time — clear the existing one.
        try {
          await api.deleteThumbnail(workflowId)
        } catch {
          /* ignore */
        }
        return
      }

      if (thumbState === 'keep' && existingWf?.thumbnail) {
        // New entry created from a workflow whose name matched an existing
        // published one: copy that thumbnail across.
        try {
          const thumbUrl = api.thumbnailUrl(existingWf.thumbnail)
          if (thumbUrl) {
            const resp = await fetch(thumbUrl)
            const blob = await resp.blob()
            const ext = existingWf.thumbnail.split('.').pop() || 'png'
            const file = new File([blob], 'thumbnail.' + ext, {
              type: blob.type,
            })
            await api.uploadThumbnail(workflowId, file)
          }
        } catch {
          /* ignore */
        }
      } else if (thumbState === 'removed') {
        try {
          await api.deleteThumbnail(workflowId)
        } catch {
          /* ignore */
        }
      }
    },
    [thumbState, existingWf],
  )

  return (
    <div className="wb-save-form">
      <div className="wb-form-row">
        <label className="wb-form-row-item wb-field">
          Name *
          <input
            type="text"
            placeholder="Workflow name"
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
        <div className="wb-form-row-item">
          <span className="wb-field-label">Thumbnail</span>
          <ThumbnailUploader
            currentUrl={
              existingWf ? api.thumbnailUrl(existingWf.thumbnail) : null
            }
            onUpload={handleThumbUpload}
            onRemove={handleThumbRemove}
          />
        </div>
        <label className="wb-form-row-item wb-desc-field wb-field">
          Description
          <textarea
            rows={3}
            placeholder="Description (optional)"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </label>
      </div>

      <div className="wb-save-hint">
        Publishes the current workflow to FlowHub under &#123;Category&#125;/ folder.
      </div>

      <div className="wb-detail-actions">
        <button className="wb-btn" onClick={onBack}>
          <ArrowLeft size={14} />
          Back
        </button>
        <button
          className="wb-btn wb-btn-primary"
          disabled={saving}
          onClick={() => void handleSave()}
        >
          {saving ? (
            <Loader2 size={14} className="wb-spin" />
          ) : (
            <PublishIcon size={14} />
          )}
          {saving ? 'Publishing…' : 'Publish'}
        </button>
      </div>

      {/* Overwrite confirm */}
      {overwriteConfirm && (
        <ConfirmDialog
          title="Overwrite Published Workflow?"
          message={`A workflow named "${overwriteConfirm.dup.name}" already exists in FlowHub at: ${overwriteConfirm.dup.filepath}. Overwrite it?`}
          warn
          onConfirm={() => {
            const { dup, workflowData } = overwriteConfirm
            setOverwriteConfirm(null)
            void doSave(workflowData, dup.id)
          }}
          onCancel={() => setOverwriteConfirm(null)}
        />
      )}

      {/* New category confirm */}
      {newCategoryConfirm && (
        <ConfirmDialog
          title="Create New Category"
          message={newCategoryConfirm.message}
          onConfirm={() => {
            const { workflowData } = newCategoryConfirm
            setNewCategoryConfirm(null)
            void doSave(workflowData)
          }}
          onCancel={() => setNewCategoryConfirm(null)}
        />
      )}

      {alert && <AlertDialog message={alert} onClose={() => setAlert(null)} />}
    </div>
  )
}
