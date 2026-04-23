import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Loader2 } from 'lucide-react'

import * as api from '../api/workflowApi'
import { useAppContext } from '../contexts/AppContext'
import { usePolling } from '../hooks/usePolling'
import { useWorkflows } from '../hooks/useWorkflows'
import type { SortField, SortOrder, Workflow } from '../types'
import { parseTags } from '../utils/format'

import ConfirmDialog from './ConfirmDialog'
import FilterPanel from './FilterPanel'
import Lightbox from './Lightbox'
import Pagination from './Pagination'
import SearchToolbar from './SearchToolbar'
import WorkflowGrid from './WorkflowGrid'
import WorkflowList from './WorkflowList'

import './PublishedView.css'

interface PublishedViewProps {
  onSelectWorkflow: (id: number) => void
  onLoadWorkflow: (wf: Workflow) => void
}

type ImportState = { wf: Workflow; overwrite: boolean } | null

const ITEMS_PER_PAGE = 20

export default function PublishedView({
  onSelectWorkflow,
  onLoadWorkflow,
}: PublishedViewProps) {
  const {
    viewMode,
    setViewMode,
    registerRefresh,
    categoryFilters,
    setCategoryFilters,
    updatedByFilters,
    setUpdatedByFilters,
    tagFilters,
    setTagFilters,
    activeFilterCount,
    clearAllFilters,
  } = useAppContext()
  const [searchQuery, setSearchQuery] = useState('')
  const [sortBy, setSortBy] = useState<SortField>('updated_at')
  const [sortOrder, setSortOrder] = useState<SortOrder>('desc')
  const [filterOpen, setFilterOpen] = useState(false)
  const [page, setPage] = useState(1)
  const [lightboxSrc, setLightboxSrc] = useState<string | null>(null)
  const [importState, setImportState] = useState<ImportState>(null)
  const [importError, setImportError] = useState<string | null>(null)
  const wrapRef = useRef<HTMLDivElement>(null)
  const filterButtonRef = useRef<HTMLButtonElement>(null)
  const popupRef = useRef<HTMLDivElement>(null)

  // Close filter popup on outside click
  useEffect(() => {
    if (!filterOpen) return
    const onClick = (e: MouseEvent) => {
      const target = e.target as Node
      if (
        !filterButtonRef.current?.contains(target) &&
        !popupRef.current?.contains(target)
      ) {
        setFilterOpen(false)
      }
    }
    document.addEventListener('mousedown', onClick)
    return () => document.removeEventListener('mousedown', onClick)
  }, [filterOpen])

  const {
    workflows: allWorkflows,
    loading,
    error,
    setParams,
    refresh,
  } = useWorkflows({
    initialParams: {
      limit: 10000,
      page: 1,
      sort_by: 'updated_at',
      sort_order: 'desc',
    },
  })

  const { hasChanges, acknowledge } = usePolling(true)

  // Compute filter options with counts from all workflows
  const filterSections = useMemo(() => {
    const catMap = new Map<string, number>()
    const updMap = new Map<string, number>()
    const tagMap = new Map<string, number>()

    for (const wf of allWorkflows) {
      if (wf.category)
        catMap.set(wf.category, (catMap.get(wf.category) || 0) + 1)
      if (wf.updated_by)
        updMap.set(wf.updated_by, (updMap.get(wf.updated_by) || 0) + 1)
      for (const t of parseTags(wf.tags)) {
        tagMap.set(t, (tagMap.get(t) || 0) + 1)
      }
    }

    const toSorted = (m: Map<string, number>) =>
      Array.from(m.entries())
        .map(([value, count]) => ({ value, count }))
        .sort((a, b) => b.count - a.count)

    return {
      categories: toSorted(catMap),
      updatedBy: toSorted(updMap),
      tags: toSorted(tagMap),
    }
  }, [allWorkflows])

  // Client-side filtering
  const filtered = useMemo(() => {
    return allWorkflows.filter((wf) => {
      if (
        categoryFilters.length > 0 &&
        !categoryFilters.includes(wf.category)
      )
        return false
      if (updatedByFilters.length > 0 && !updatedByFilters.includes(wf.updated_by))
        return false
      if (tagFilters.length > 0) {
        const wfTags = parseTags(wf.tags)
        if (!tagFilters.some((t) => wfTags.includes(t))) return false
      }
      return true
    })
  }, [allWorkflows, categoryFilters, updatedByFilters, tagFilters])

  // Client-side sorting
  const sorted = useMemo(() => {
    const arr = [...filtered]
    arr.sort((a, b) => {
      let va: string | number
      let vb: string | number
      switch (sortBy) {
        case 'name':
          va = (a.name || a.filename).toLowerCase()
          vb = (b.name || b.filename).toLowerCase()
          break
        case 'updated_by':
          va = a.updated_by.toLowerCase()
          vb = b.updated_by.toLowerCase()
          break
        case 'created_by':
          va = a.created_by.toLowerCase()
          vb = b.created_by.toLowerCase()
          break
        case 'category':
          va = a.category.toLowerCase()
          vb = b.category.toLowerCase()
          break
        case 'description':
          va = (a.description || '').toLowerCase()
          vb = (b.description || '').toLowerCase()
          break
        case 'tags':
          va = a.tags.toLowerCase()
          vb = b.tags.toLowerCase()
          break
        case 'created_at':
          va = a.created_at || ''
          vb = b.created_at || ''
          break
        case 'updated_at':
        default:
          va = a.updated_at || ''
          vb = b.updated_at || ''
          break
      }
      const cmp = String(va).localeCompare(String(vb))
      return sortOrder === 'asc' ? cmp : -cmp
    })
    return arr
  }, [filtered, sortBy, sortOrder])

  // Client-side pagination
  const totalFiltered = sorted.length
  const totalPages = Math.max(1, Math.ceil(totalFiltered / ITEMS_PER_PAGE))
  const paged = useMemo(() => {
    const start = (page - 1) * ITEMS_PER_PAGE
    return sorted.slice(start, start + ITEMS_PER_PAGE)
  }, [sorted, page])

  // Reset page when filters/sort change
  useEffect(() => {
    setPage(1)
  }, [categoryFilters, updatedByFilters, tagFilters, sortBy, sortOrder])

  const handleSearchChange = useCallback(
    (q: string) => {
      setSearchQuery(q)
      setParams((prev) => ({
        ...prev,
        query: q || undefined,
      }))
      setPage(1)
    },
    [setParams],
  )

  const handleSortByChange = useCallback((field: SortField) => {
    setSortBy(field)
  }, [])

  const handleSortOrderChange = useCallback((order: SortOrder) => {
    setSortOrder(order)
  }, [])

  const handleRefresh = useCallback(async () => {
    acknowledge()
    refresh()
  }, [acknowledge, refresh])

  // Register refresh for header button
  useEffect(() => {
    registerRefresh(() => void handleRefresh(), hasChanges)
    return () => registerRefresh(null, false)
  }, [registerRefresh, handleRefresh, hasChanges])

  const handleLoadWorkflow = useCallback(
    async (wf: Workflow) => {
      try {
        const full = await api.getWorkflow(wf.id)
        onLoadWorkflow(full)
      } catch (err: any) {
        console.error('Failed to load workflow:', err)
      }
    },
    [onLoadWorkflow],
  )

  const handleImportWorkflow = useCallback(async (wf: Workflow) => {
    setImportError(null)
    try {
      await api.importPublishedToPersonal(wf.id, '', false)
    } catch (err: any) {
      const msg: string = err?.message ?? ''
      if (msg.includes('already exists')) {
        setImportState({ wf, overwrite: false })
        return
      }
      setImportError('Import failed: ' + msg)
    }
  }, [])

  const confirmImportOverwrite = useCallback(async () => {
    if (!importState) return
    try {
      await api.importPublishedToPersonal(importState.wf.id, '', true)
    } catch (err: any) {
      setImportError('Import failed: ' + (err?.message ?? 'unknown error'))
    } finally {
      setImportState(null)
    }
  }, [importState])

  const hasActiveFilter = activeFilterCount > 0

  // Compute popup position anchored to filter button bottom-right edge
  const getPopupStyle = (): React.CSSProperties => {
    const anchor = filterButtonRef.current || wrapRef.current
    if (!anchor) return {}
    const rect = anchor.getBoundingClientRect()
    return {
      position: 'fixed',
      top: rect.bottom + 2,
      right: window.innerWidth - rect.right,
    }
  }

  return (
    <div className="wb-published">
      <div className="wb-toolbar-filter-wrap" ref={wrapRef}>
        <SearchToolbar
          searchQuery={searchQuery}
          onSearchChange={handleSearchChange}
          sortBy={sortBy}
          onSortByChange={handleSortByChange}
          sortOrder={sortOrder}
          onSortOrderChange={handleSortOrderChange}
          viewMode={viewMode}
          onViewModeChange={setViewMode}
          filterOpen={filterOpen}
          onFilterToggle={() => setFilterOpen((o) => !o)}
          filterButtonRef={filterButtonRef}
          hasActiveFilter={hasActiveFilter}
          activeFilterCount={activeFilterCount}
          total={totalFiltered}
        />
      </div>

      {filterOpen &&
        createPortal(
          <div
            ref={popupRef}
            className="wb-filter-panel"
            style={getPopupStyle()}
          >
            <FilterPanel
              sections={[
                {
                  key: 'category',
                  label: 'Category',
                  items: filterSections.categories,
                  selected: categoryFilters,
                  onChange: setCategoryFilters,
                },
                {
                  key: 'updated_by',
                  label: 'Updated By',
                  items: filterSections.updatedBy,
                  selected: updatedByFilters,
                  onChange: setUpdatedByFilters,
                },
                {
                  key: 'tags',
                  label: 'Tags',
                  items: filterSections.tags,
                  selected: tagFilters,
                  onChange: setTagFilters,
                },
              ]}
              onClearAll={clearAllFilters}
            />
          </div>,
          document.body,
        )}

      <div className="wb-results">
        {loading && allWorkflows.length === 0 ? (
          <div className="wb-loading">
            <Loader2 size={20} className="wb-spin" />
            Loading...
          </div>
        ) : error ? (
          <div className="wb-empty wb-error">{error}</div>
        ) : paged.length === 0 ? (
          <div className="wb-empty">No workflows found.</div>
        ) : viewMode === 'grid' ? (
          <WorkflowGrid
            workflows={paged}
            onSelect={onSelectWorkflow}
            onLoad={(wf) => void handleLoadWorkflow(wf)}
            onImport={(wf) => void handleImportWorkflow(wf)}
            onThumbnailClick={setLightboxSrc}
          />
        ) : (
          <WorkflowList
            workflows={paged}
            onSelect={onSelectWorkflow}
            onLoad={(wf) => void handleLoadWorkflow(wf)}
            onImport={(wf) => void handleImportWorkflow(wf)}
            onThumbnailClick={setLightboxSrc}
            sortBy={sortBy}
            sortOrder={sortOrder}
            onSortByChange={handleSortByChange}
            onSortOrderChange={handleSortOrderChange}
          />
        )}
      </div>

      <Pagination
        page={page}
        totalPages={totalPages}
        total={totalFiltered}
        onPageChange={setPage}
      />

      {lightboxSrc && (
        <Lightbox src={lightboxSrc} onClose={() => setLightboxSrc(null)} />
      )}

      {importState && (
        <ConfirmDialog
          title="File Already Exists"
          message={`"${importState.wf.name || importState.wf.filename}" already exists in your personal workspace. Overwrite it?`}
          warn
          onConfirm={() => void confirmImportOverwrite()}
          onCancel={() => setImportState(null)}
        />
      )}

      {importError && (
        <ConfirmDialog
          title="Import Error"
          message={importError}
          onConfirm={() => setImportError(null)}
          onCancel={() => setImportError(null)}
        />
      )}
    </div>
  )
}
