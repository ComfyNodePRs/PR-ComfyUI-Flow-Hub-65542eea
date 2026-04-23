import { Download, FolderDown, ImageOff } from 'lucide-react'

import { thumbnailUrl } from '../api/workflowApi'
import type { Workflow } from '../types'
import { formatDate, parseTags } from '../utils/format'

import './WorkflowGrid.css'

interface WorkflowGridProps {
  workflows: Workflow[]
  onSelect: (id: number) => void
  onLoad: (wf: Workflow) => void
  onImport: (wf: Workflow) => void
  onThumbnailClick: (src: string) => void
}

export default function WorkflowGrid({
  workflows,
  onSelect,
  onLoad,
  onImport,
  onThumbnailClick,
}: WorkflowGridProps) {
  return (
    <div className="wb-grid">
      {workflows.map((wf) => {
        const tags = parseTags(wf.tags)
        const catLabel = wf.category || ''
        const thumbSrc = thumbnailUrl(wf.thumbnail)
        const metaParts = [
          wf.updated_by,
          formatDate(wf.updated_at),
        ]
          .filter(Boolean)
          .join(' \u00B7 ')

        return (
          <div
            key={wf.id}
            className="wb-card"
            draggable
            onClick={() => onSelect(wf.id)}
            onDragStart={(e) => {
              e.dataTransfer.effectAllowed = 'copy'
              e.dataTransfer.setData('application/wb-workflow-id', String(wf.id))
              e.dataTransfer.setData('text/plain', wf.name || wf.filename)
            }}
          >
            {thumbSrc ? (
              <img
                className="wb-card-thumb"
                src={thumbSrc}
                alt=""
                onClick={(e) => {
                  e.stopPropagation()
                  onThumbnailClick(thumbSrc)
                }}
              />
            ) : (
              <div className="wb-card-thumb wb-card-thumb-placeholder">
                <ImageOff size={32} />
              </div>
            )}

            <div className="wb-card-header">
              <div className="wb-card-name">
                {wf.name || wf.filename}
              </div>
              {catLabel && (
                <span className="wb-category-badge">{catLabel}</span>
              )}
            </div>

            {metaParts && (
              <div className="wb-card-meta">{metaParts}</div>
            )}

            <div className={`wb-card-desc${!wf.description ? ' wb-card-desc-empty' : ''}`}>
              {wf.description || 'No Description'}
            </div>

            {tags.length > 0 && (
              <div className="wb-card-tags">
                {tags.map((t) => (
                  <span key={t} className="wb-tag">
                    {t}
                  </span>
                ))}
              </div>
            )}

            <div className="wb-card-actions">
              <button
                className="wb-btn wb-card-load"
                title="Load into graph"
                onClick={(e) => {
                  e.stopPropagation()
                  onLoad(wf)
                }}
              >
                <Download size={18} />
              </button>
              <button
                className="wb-btn wb-card-import"
                title="Import to Personal workspace"
                onClick={(e) => {
                  e.stopPropagation()
                  onImport(wf)
                }}
              >
                <FolderDown size={18} />
              </button>
            </div>
          </div>
        )
      })}
    </div>
  )
}
