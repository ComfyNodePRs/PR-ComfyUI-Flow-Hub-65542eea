import { useState } from 'react'
import { ChevronDown, ChevronRight, X } from 'lucide-react'

import './FilterPanel.css'

export interface FilterItem {
  value: string
  count: number
}

export interface FilterSectionData {
  key: string
  label: string
  items: FilterItem[]
  selected: string[]
  onChange: (selected: string[]) => void
}

interface FilterPanelProps {
  sections: FilterSectionData[]
  onClearAll: () => void
}

const INITIAL_SHOW = 4

function FilterSection({ section }: { section: FilterSectionData }) {
  const [collapsed, setCollapsed] = useState(false)
  const [showAll, setShowAll] = useState(false)

  const visibleItems = showAll
    ? section.items
    : section.items.slice(0, INITIAL_SHOW)
  const hasMore = section.items.length > INITIAL_SHOW
  const maxCount = section.items.length > 0
    ? section.items[0].count
    : 1

  const toggle = (value: string) => {
    const next = section.selected.includes(value)
      ? section.selected.filter((v) => v !== value)
      : [...section.selected, value]
    section.onChange(next)
  }

  if (section.items.length === 0) return null

  return (
    <div className="wb-filter-section">
      <button
        className="wb-filter-section-header"
        onClick={() => setCollapsed((c) => !c)}
      >
        {collapsed ? (
          <ChevronRight size={14} />
        ) : (
          <ChevronDown size={14} />
        )}
        <span>{section.label}</span>
      </button>
      {!collapsed && (
        <div className="wb-filter-section-body">
          {visibleItems.map((item) => (
            <label key={item.value} className="wb-filter-item">
              <span
                className="wb-filter-bar"
                style={{ width: `calc((100% - 28px) * ${item.count / maxCount})` }}
              />
              <input
                type="checkbox"
                checked={section.selected.includes(item.value)}
                onChange={() => toggle(item.value)}
              />
              <span className="wb-filter-item-label">
                {item.value || '(blank)'}
              </span>
              <span className="wb-filter-item-count">{item.count}</span>
            </label>
          ))}
          {hasMore && !showAll && (
            <button
              className="wb-filter-show-more"
              onClick={() => setShowAll(true)}
            >
              Show more...
            </button>
          )}
          {hasMore && showAll && (
            <button
              className="wb-filter-show-more"
              onClick={() => setShowAll(false)}
            >
              Show less
            </button>
          )}
        </div>
      )}
    </div>
  )
}

export default function FilterPanel({ sections, onClearAll }: FilterPanelProps) {
  const hasAny = sections.some((s) => s.selected.length > 0)
  return (
    <>
      <button
        className="wb-filter-clear-all"
        onClick={onClearAll}
        disabled={!hasAny}
      >
        <X size={13} />
        Clear All Filters
      </button>
      {sections.map((section) => (
        <FilterSection key={section.key} section={section} />
      ))}
    </>
  )
}
