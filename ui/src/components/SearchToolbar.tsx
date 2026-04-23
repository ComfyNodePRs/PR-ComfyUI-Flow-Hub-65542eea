import { useCallback, useEffect, useRef, useState } from 'react'
import {
  ArrowDownAZ,
  ArrowUpAZ,
  Filter,
  LayoutGrid,
  LayoutList,
  Search,
} from 'lucide-react'

import type { SortField, SortOrder, ViewMode } from '../types'

import './SearchToolbar.css'

interface SearchToolbarProps {
  searchQuery: string
  onSearchChange: (query: string) => void
  sortBy: SortField
  onSortByChange: (field: SortField) => void
  sortOrder: SortOrder
  onSortOrderChange: (order: SortOrder) => void
  viewMode: ViewMode
  onViewModeChange: (mode: ViewMode) => void
  filterOpen: boolean
  onFilterToggle: () => void
  filterButtonRef: React.RefObject<HTMLButtonElement>
  hasActiveFilter: boolean
  activeFilterCount: number
  total: number
}

const SORT_OPTIONS: { value: SortField; label: string }[] = [
  { value: 'updated_at', label: 'Updated At' },
  { value: 'created_at', label: 'Created At' },
  { value: 'name', label: 'Name' },
  { value: 'category', label: 'Category' },
  { value: 'description', label: 'Description' },
  { value: 'tags', label: 'Tags' },
  { value: 'updated_by', label: 'Updated By' },
  { value: 'created_by', label: 'Created By' },
]

export default function SearchToolbar({
  searchQuery,
  onSearchChange,
  sortBy,
  onSortByChange,
  sortOrder,
  onSortOrderChange,
  viewMode,
  onViewModeChange,
  filterOpen,
  onFilterToggle,
  filterButtonRef,
  hasActiveFilter,
  activeFilterCount,
  total,
}: SearchToolbarProps) {
  const [localQuery, setLocalQuery] = useState(searchQuery)
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  // Debounced search
  const handleSearchInput = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const v = e.target.value
      setLocalQuery(v)
      if (debounceRef.current) clearTimeout(debounceRef.current)
      debounceRef.current = setTimeout(() => onSearchChange(v), 100)
    },
    [onSearchChange],
  )

  // Sync external query changes
  useEffect(() => {
    setLocalQuery(searchQuery)
  }, [searchQuery])

  return (
    <div className="wb-toolbar-wrap">
      <div className="wb-search-row">
        <div className="wb-search-input-wrap">
          <Search size={14} className="wb-search-icon" />
          <input
            className="wb-search-input"
            type="text"
            placeholder="Search workflows..."
            value={localQuery}
            onChange={handleSearchInput}
          />
        </div>

        <button
          ref={filterButtonRef}
          className={`wb-btn wb-filter-btn${hasActiveFilter ? ' wb-filter-active' : ''}${filterOpen ? ' wb-filter-open' : ''}`}
          title="Filter"
          onClick={onFilterToggle}
        >
          <Filter size={14} />
          <span>Filter</span>
          {activeFilterCount > 0 && (
            <span className="wb-filter-badge">{activeFilterCount}</span>
          )}
        </button>

        {viewMode === 'grid' && (
          <div className="wb-sort-group">
            <select
              className="wb-sort-select"
              value={sortBy}
              onChange={(e) => onSortByChange(e.target.value as SortField)}
            >
              {SORT_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>

            <button
              className="wb-sort-order-btn"
              title={sortOrder === 'asc' ? 'Ascending' : 'Descending'}
              onClick={() => onSortOrderChange(sortOrder === 'asc' ? 'desc' : 'asc')}
            >
              {sortOrder === 'asc' ? (
                <ArrowUpAZ size={16} />
              ) : (
                <ArrowDownAZ size={16} />
              )}
            </button>
          </div>
        )}

        <div className="wb-view-toggles">
          <div
            className="wb-view-indicator"
            style={{ transform: viewMode === 'grid' ? 'translateX(100%)' : 'translateX(0)' }}
          />
          <button
            className={`wb-btn wb-icon-btn wb-view-toggle${viewMode === 'list' ? ' active' : ''}`}
            title="List view"
            onClick={() => onViewModeChange('list')}
          >
            <LayoutList size={16} />
          </button>
          <button
            className={`wb-btn wb-icon-btn wb-view-toggle${viewMode === 'grid' ? ' active' : ''}`}
            title="Grid view"
            onClick={() => onViewModeChange('grid')}
          >
            <LayoutGrid size={16} />
          </button>
        </div>
      </div>

      {(localQuery || hasActiveFilter) && (
        <div className="wb-result-count">
          {total} result{total !== 1 ? 's' : ''} found
        </div>
      )}
    </div>
  )
}
