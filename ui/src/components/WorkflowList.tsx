import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ArrowDown, ArrowUp, Download, FolderDown, SlidersHorizontal } from 'lucide-react'

import { thumbnailUrl } from '../api/workflowApi'
import type { SortField, SortOrder, Workflow } from '../types'
import { formatDate, parseTags } from '../utils/format'

import './WorkflowList.css'

interface WorkflowListProps {
  workflows: Workflow[]
  onSelect: (id: number) => void
  onLoad: (wf: Workflow) => void
  onImport: (wf: Workflow) => void
  onThumbnailClick: (src: string) => void
  sortBy: SortField
  sortOrder: SortOrder
  onSortByChange: (field: SortField) => void
  onSortOrderChange: (order: SortOrder) => void
}

type ToggleableColumn =
  | 'thumb'
  | 'category'
  | 'desc'
  | 'tags'
  | 'updatedBy'
  | 'updated'
  | 'createdBy'
  | 'created'

type ResizableColumnKey =
  | 'thumb'
  | 'name'
  | 'category'
  | 'desc'
  | 'tags'
  | 'updatedBy'
  | 'updated'
  | 'createdBy'
  | 'created'

const COLUMN_VIS_STORAGE_KEY = 'flow-hub:list-col-vis:v1'
const COLUMN_WIDTH_STORAGE_KEY = 'flow-hub:list-column-widths:v1'
const COLUMN_ORDER_STORAGE_KEY = 'flow-hub:list-column-order:v1'

const TOGGLEABLE_COLUMNS: { key: ToggleableColumn; label: string; hideClass: string }[] = [
  { key: 'thumb', label: 'Thumbnail', hideClass: 'wb-col-hide-thumb' },
  { key: 'category', label: 'Category', hideClass: 'wb-col-hide-category' },
  { key: 'desc', label: 'Description', hideClass: 'wb-col-hide-desc' },
  { key: 'tags', label: 'Tags', hideClass: 'wb-col-hide-tags' },
  { key: 'updatedBy', label: 'Updated By', hideClass: 'wb-col-hide-updated-by' },
  { key: 'updated', label: 'Updated At', hideClass: 'wb-col-hide-updated' },
  { key: 'createdBy', label: 'Created By', hideClass: 'wb-col-hide-created-by' },
  { key: 'created', label: 'Created At', hideClass: 'wb-col-hide-created' },
]

const DEFAULT_COLUMN_ORDER: ResizableColumnKey[] = [
  'thumb',
  'name',
  'category',
  'desc',
  'tags',
  'updatedBy',
  'updated',
  'createdBy',
  'created',
]

const DEFAULT_COLUMN_WIDTHS: Record<ResizableColumnKey, number> = {
  thumb: 96,
  name: 220,
  category: 140,
  desc: 320,
  tags: 180,
  updatedBy: 150,
  updated: 130,
  createdBy: 150,
  created: 130,
}

const MIN_COLUMN_WIDTHS: Record<ResizableColumnKey, number> = {
  thumb: 72,
  name: 120,
  category: 90,
  desc: 140,
  tags: 100,
  updatedBy: 100,
  updated: 90,
  createdBy: 100,
  created: 90,
}

const COLUMN_VAR_BY_KEY: Record<ResizableColumnKey, string> = {
  thumb: '--wb-col-thumb',
  name: '--wb-col-name',
  category: '--wb-col-category',
  desc: '--wb-col-desc',
  tags: '--wb-col-tags',
  updatedBy: '--wb-col-updated-by',
  updated: '--wb-col-updated',
  createdBy: '--wb-col-created-by',
  created: '--wb-col-created',
}

const LABEL_BY_COLUMN: Record<ResizableColumnKey, string> = {
  thumb: 'Thumbnail',
  name: 'Name',
  category: 'Category',
  desc: 'Description',
  tags: 'Tags',
  updatedBy: 'Updated By',
  updated: 'Updated At',
  createdBy: 'Created By',
  created: 'Created At',
}

const CLASS_BY_COLUMN: Record<ResizableColumnKey, string> = {
  thumb: 'wb-col-thumb',
  name: 'wb-col-name',
  category: 'wb-col-category',
  desc: 'wb-col-desc',
  tags: 'wb-col-tags',
  updatedBy: 'wb-col-updated-by',
  updated: 'wb-col-updated',
  createdBy: 'wb-col-created-by',
  created: 'wb-col-created',
}

const SORT_FIELD_BY_COLUMN: Partial<Record<ResizableColumnKey, SortField>> = {
  name: 'name',
  category: 'category',
  desc: 'description',
  tags: 'tags',
  updatedBy: 'updated_by',
  updated: 'updated_at',
  createdBy: 'created_by',
  created: 'created_at',
}

function buildGridTemplate(
  hidden: Set<ToggleableColumn>,
  order: ResizableColumnKey[],
): string {
  const toggleableKeys = new Set<ToggleableColumn>(TOGGLEABLE_COLUMNS.map((c) => c.key))
  const parts: string[] = []
  for (const key of order) {
    if (toggleableKeys.has(key as ToggleableColumn) && hidden.has(key as ToggleableColumn)) {
      continue
    }
    parts.push(`var(${COLUMN_VAR_BY_KEY[key]})`)
  }
  parts.push('32px')
  return parts.join(' ')
}

export default function WorkflowList({
  workflows,
  onSelect,
  onLoad,
  onImport,
  onThumbnailClick,
  sortBy,
  sortOrder,
  onSortByChange,
  onSortOrderChange,
}: WorkflowListProps) {
  const listRef = useRef<HTMLDivElement>(null)
  const widthsRef = useRef<Record<ResizableColumnKey, number>>(DEFAULT_COLUMN_WIDTHS)
  const colBtnRef = useRef<HTMLButtonElement>(null)
  const colPopupRef = useRef<HTMLDivElement>(null)
  const ctxRef = useRef<HTMLDivElement>(null)

  const [hiddenCols, setHiddenCols] = useState<Set<ToggleableColumn>>(() => {
    try {
      const raw = localStorage.getItem(COLUMN_VIS_STORAGE_KEY)
      if (raw) return new Set(JSON.parse(raw) as ToggleableColumn[])
    } catch {
      /* ignore */
    }
    return new Set()
  })
  const [columnOrder, setColumnOrder] = useState<ResizableColumnKey[]>(() => {
    try {
      const raw = localStorage.getItem(COLUMN_ORDER_STORAGE_KEY)
      if (raw) {
        const parsed = JSON.parse(raw) as ResizableColumnKey[]
        const validSet = new Set(DEFAULT_COLUMN_ORDER)
        const dedupedInSavedOrder: ResizableColumnKey[] = []
        for (const key of parsed) {
          if (!validSet.has(key) || dedupedInSavedOrder.includes(key)) continue
          dedupedInSavedOrder.push(key)
        }
        const missing = DEFAULT_COLUMN_ORDER.filter((key) => !dedupedInSavedOrder.includes(key))
        const restored = [...dedupedInSavedOrder, ...missing]
        if (restored.length === DEFAULT_COLUMN_ORDER.length) return restored
      }
    } catch {
      /* ignore */
    }
    return DEFAULT_COLUMN_ORDER
  })
  const [colMenuOpen, setColMenuOpen] = useState(false)
  const [colPopupStyle, setColPopupStyle] = useState<React.CSSProperties | null>(null)
  const [ctxMenu, setCtxMenu] = useState<{ wf: Workflow; x: number; y: number } | null>(null)
  const [draggingColumn, setDraggingColumn] = useState<ResizableColumnKey | null>(null)
  const [dropIndicator, setDropIndicator] = useState<{
    target: ResizableColumnKey
    position: 'before' | 'after'
  } | null>(null)

  const visibleColumns = useMemo(
    () => columnOrder.filter((key) => key === 'name' || !hiddenCols.has(key as ToggleableColumn)),
    [columnOrder, hiddenCols],
  )

  useEffect(() => {
    localStorage.setItem(COLUMN_VIS_STORAGE_KEY, JSON.stringify([...hiddenCols]))
  }, [hiddenCols])

  useEffect(() => {
    localStorage.setItem(COLUMN_ORDER_STORAGE_KEY, JSON.stringify(columnOrder))
  }, [columnOrder])

  useEffect(() => {
    if (!colMenuOpen) return
    const onClick = (e: MouseEvent) => {
      const target = e.target as Node
      if (!colBtnRef.current?.contains(target) && !colPopupRef.current?.contains(target)) {
        setColMenuOpen(false)
      }
    }
    document.addEventListener('mousedown', onClick)
    return () => document.removeEventListener('mousedown', onClick)
  }, [colMenuOpen])

  useEffect(() => {
    if (!ctxMenu) return
    const close = (e: MouseEvent) => {
      if (!ctxRef.current?.contains(e.target as Node)) setCtxMenu(null)
    }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [ctxMenu])

  const toggleColumn = useCallback((key: ToggleableColumn) => {
    setHiddenCols((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }, [])

  const applyColumnWidths = useCallback(() => {
    const listEl = listRef.current
    if (!listEl) return
    const widths = widthsRef.current
    ;(Object.keys(COLUMN_VAR_BY_KEY) as ResizableColumnKey[]).forEach((key) => {
      listEl.style.setProperty(COLUMN_VAR_BY_KEY[key], `${widths[key]}px`)
    })
  }, [])

  const applyColumnPolicy = useCallback(() => {
    const listEl = listRef.current
    if (!listEl) return

    TOGGLEABLE_COLUMNS.forEach(({ key, hideClass }) => {
      listEl.classList.toggle(hideClass, hiddenCols.has(key))
    })
    listEl.style.gridTemplateColumns = buildGridTemplate(hiddenCols, columnOrder)
  }, [hiddenCols, columnOrder])

  useEffect(() => {
    try {
      const raw = localStorage.getItem(COLUMN_WIDTH_STORAGE_KEY)
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<Record<ResizableColumnKey, number>>
        const next: Record<ResizableColumnKey, number> = { ...DEFAULT_COLUMN_WIDTHS }
        ;(Object.keys(DEFAULT_COLUMN_WIDTHS) as ResizableColumnKey[]).forEach((key) => {
          const val = parsed[key]
          if (typeof val === 'number' && Number.isFinite(val)) {
            next[key] = Math.max(MIN_COLUMN_WIDTHS[key], Math.round(val))
          }
        })
        widthsRef.current = next
      }
    } catch {
      /* ignore malformed localStorage */
    }
    applyColumnWidths()
  }, [applyColumnWidths])

  useEffect(() => {
    applyColumnPolicy()
  }, [applyColumnPolicy])

  const computeColPopupStyle = useCallback((): React.CSSProperties => {
    const anchor = colBtnRef.current
    if (!anchor) return {}
    const rect = anchor.getBoundingClientRect()
    const sidebar = anchor.closest('.comfy-ui-sidebar-tab-content, [id*="sidebar"]') as HTMLElement | null
    const rightEdge = sidebar ? sidebar.getBoundingClientRect().right : rect.right
    return {
      position: 'fixed',
      top: rect.bottom + 4,
      left: rightEdge,
    }
  }, [])

  const toggleColMenu = useCallback(() => {
    setColMenuOpen((open) => {
      if (open) {
        setColPopupStyle(null)
        return false
      }
      setColPopupStyle(computeColPopupStyle())
      return true
    })
  }, [computeColPopupStyle])

  const handleHeaderClick = useCallback(
    (field: SortField) => {
      if (sortBy === field) onSortOrderChange(sortOrder === 'asc' ? 'desc' : 'asc')
      else {
        onSortByChange(field)
        onSortOrderChange('asc')
      }
    },
    [sortBy, sortOrder, onSortByChange, onSortOrderChange],
  )

  const renderSortIcon = (field: SortField) => {
    if (sortBy !== field) return null
    return sortOrder === 'asc' ? (
      <ArrowUp size={10} className="wb-sort-arrow" />
    ) : (
      <ArrowDown size={10} className="wb-sort-arrow" />
    )
  }

  const startResize = useCallback(
    (e: React.MouseEvent, key: ResizableColumnKey) => {
      e.preventDefault()
      e.stopPropagation()

      const startX = e.clientX
      const startWidth = widthsRef.current[key]

      const onMouseMove = (ev: MouseEvent) => {
        const delta = ev.clientX - startX
        const next = Math.max(MIN_COLUMN_WIDTHS[key], Math.round(startWidth + delta))
        widthsRef.current = { ...widthsRef.current, [key]: next }
        applyColumnWidths()
      }

      const onMouseUp = () => {
        window.removeEventListener('mousemove', onMouseMove)
        window.removeEventListener('mouseup', onMouseUp)
        localStorage.setItem(COLUMN_WIDTH_STORAGE_KEY, JSON.stringify(widthsRef.current))
      }

      window.addEventListener('mousemove', onMouseMove)
      window.addEventListener('mouseup', onMouseUp)
    },
    [applyColumnWidths],
  )

  const reorderColumns = useCallback(
    (dragKey: ResizableColumnKey, targetKey: ResizableColumnKey, position: 'before' | 'after') => {
      setColumnOrder((prev) => {
        const dragIndex = prev.indexOf(dragKey)
        const targetIndex = prev.indexOf(targetKey)
        if (dragIndex < 0 || targetIndex < 0 || dragKey === targetKey) return prev
        const next = [...prev]
        next.splice(dragIndex, 1)
        const adjustedTarget = targetIndex > dragIndex ? targetIndex - 1 : targetIndex
        const insertIndex = position === 'before' ? adjustedTarget : adjustedTarget + 1
        next.splice(insertIndex, 0, dragKey)
        return next
      })
    },
    [],
  )

  const onHeaderDragStart = useCallback((e: React.DragEvent, key: ResizableColumnKey) => {
    setDraggingColumn(key)
    setDropIndicator(null)
    e.dataTransfer.effectAllowed = 'move'
    e.dataTransfer.setData('text/plain', key)
  }, [])

  const onHeaderDragOver = useCallback(
    (e: React.DragEvent, targetKey: ResizableColumnKey) => {
      if (!draggingColumn || draggingColumn === targetKey) return
      e.preventDefault()
      const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
      const position: 'before' | 'after' =
        e.clientX < rect.left + rect.width / 2 ? 'before' : 'after'
      setDropIndicator({ target: targetKey, position })
    },
    [draggingColumn],
  )

  const onHeaderDrop = useCallback(
    (e: React.DragEvent, targetKey: ResizableColumnKey) => {
      e.preventDefault()
      if (!draggingColumn || !dropIndicator || draggingColumn === targetKey) return
      reorderColumns(draggingColumn, targetKey, dropIndicator.position)
      setDropIndicator(null)
    },
    [draggingColumn, dropIndicator, reorderColumns],
  )

  const onHeaderDragEnd = useCallback(() => {
    setDraggingColumn(null)
    setDropIndicator(null)
  }, [])

  return (
    <div className="wb-list" ref={listRef}>
      <div className="wb-list-header">
        {visibleColumns.map((key) => {
          const sortField = SORT_FIELD_BY_COLUMN[key]
          const isSorted = !!sortField && sortBy === sortField
          const isDropBefore = dropIndicator?.target === key && dropIndicator.position === 'before'
          const isDropAfter = dropIndicator?.target === key && dropIndicator.position === 'after'
          const className = [
            CLASS_BY_COLUMN[key],
            'wb-col-header-cell',
            sortField ? 'wb-sortable-header' : '',
            isSorted ? 'wb-sorted' : '',
            draggingColumn === key ? 'wb-col-dragging' : '',
            isDropBefore ? 'wb-col-drop-before' : '',
            isDropAfter ? 'wb-col-drop-after' : '',
          ]
            .filter(Boolean)
            .join(' ')

          return (
            <div
              key={key}
              className={className}
              draggable
              onClick={() => {
                if (sortField) handleHeaderClick(sortField)
              }}
              onDragStart={(e) => onHeaderDragStart(e, key)}
              onDragOver={(e) => onHeaderDragOver(e, key)}
              onDrop={(e) => onHeaderDrop(e, key)}
              onDragEnd={onHeaderDragEnd}
            >
              {LABEL_BY_COLUMN[key]} {sortField ? renderSortIcon(sortField) : null}
              <span className="wb-col-resizer" onMouseDown={(e) => startResize(e, key)} />
            </div>
          )
        })}
        <div className="wb-col-load wb-col-actions-header">
          <button
            ref={colBtnRef}
            className="wb-col-toggle-btn"
            title="Toggle columns"
            onClick={toggleColMenu}
          >
            <SlidersHorizontal size={14} />
          </button>
        </div>
      </div>

      {colMenuOpen &&
        createPortal(
          <div ref={colPopupRef} className="wb-col-toggle-popup" style={colPopupStyle ?? {}}>
            <div className="wb-col-toggle-title">Columns</div>
            {TOGGLEABLE_COLUMNS.map(({ key, label }) => (
              <label key={key} className="wb-col-toggle-item">
                <input
                  type="checkbox"
                  checked={!hiddenCols.has(key)}
                  onChange={() => toggleColumn(key)}
                />
                <span>{label}</span>
              </label>
            ))}
          </div>,
          document.body,
        )}

      {workflows.map((wf) => {
        const tags = parseTags(wf.tags)
        const thumbSrc = thumbnailUrl(wf.thumbnail)

        return (
          <div
            key={wf.id}
            className="wb-list-row"
            draggable
            onClick={() => onSelect(wf.id)}
            onContextMenu={(e) => {
              e.preventDefault()
              setCtxMenu({ wf, x: e.clientX, y: e.clientY })
            }}
            onDragStart={(e) => {
              e.dataTransfer.effectAllowed = 'copy'
              e.dataTransfer.setData('application/wb-workflow-id', String(wf.id))
              e.dataTransfer.setData('text/plain', wf.name || wf.filename)
            }}
          >
            {visibleColumns.map((key) => {
              if (key === 'thumb') {
                return thumbSrc ? (
                  <img
                    key={key}
                    className="wb-list-thumb wb-col-thumb"
                    src={thumbSrc}
                    alt=""
                    onClick={(e) => {
                      e.stopPropagation()
                      onThumbnailClick(thumbSrc)
                    }}
                  />
                ) : (
                  <div
                    key={key}
                    className="wb-list-thumb wb-list-thumb-placeholder wb-col-thumb"
                  />
                )
              }
              if (key === 'name') {
                return (
                  <div key={key} className="wb-list-name wb-col-name">
                    {wf.name || wf.filename}
                  </div>
                )
              }
              if (key === 'category') {
                return (
                  <span key={key} className="wb-col-category">
                    {wf.category ? <span className="wb-cat-label">{wf.category}</span> : '\u00A0'}
                  </span>
                )
              }
              if (key === 'desc') {
                return (
                  <span key={key} className="wb-list-desc wb-col-desc">
                    {wf.description || ''}
                  </span>
                )
              }
              if (key === 'tags') {
                return tags.length > 0 ? (
                  <div key={key} className="wb-card-tags wb-col-tags">
                    {tags.map((t) => (
                      <span key={t} className="wb-tag">
                        {t}
                      </span>
                    ))}
                  </div>
                ) : (
                  <div key={key} className="wb-col-tags" />
                )
              }
              if (key === 'updatedBy') {
                return (
                  <span key={key} className="wb-list-author wb-col-updated-by">
                    {wf.updated_by || ''}
                  </span>
                )
              }
              if (key === 'updated') {
                return (
                  <span key={key} className="wb-list-date wb-col-updated">
                    {formatDate(wf.updated_at)}
                  </span>
                )
              }
              if (key === 'createdBy') {
                return (
                  <span key={key} className="wb-list-author wb-col-created-by">
                    {wf.created_by || ''}
                  </span>
                )
              }
              return (
                <span key={key} className="wb-list-date wb-col-created">
                  {formatDate(wf.created_at)}
                </span>
              )
            })}
          </div>
        )
      })}

      {ctxMenu &&
        createPortal(
          <div
            ref={ctxRef}
            className="wb-list-ctx-menu"
            style={{ position: 'fixed', top: ctxMenu.y, left: ctxMenu.x }}
          >
            <button
              className="wb-list-ctx-item"
              onClick={() => {
                onLoad(ctxMenu.wf)
                setCtxMenu(null)
              }}
            >
              <Download size={14} />
              Load into graph
            </button>
            <button
              className="wb-list-ctx-item"
              onClick={() => {
                onImport(ctxMenu.wf)
                setCtxMenu(null)
              }}
            >
              <FolderDown size={14} />
              Import to Personal
            </button>
          </div>,
          document.body,
        )}
    </div>
  )
}
