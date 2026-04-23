import { ChevronLeft, ChevronRight } from 'lucide-react'

import './Pagination.css'

interface PaginationProps {
  page: number
  totalPages: number
  total: number
  onPageChange: (page: number) => void
}

export default function Pagination({
  page,
  totalPages,
  total,
  onPageChange,
}: PaginationProps) {
  if (totalPages <= 1) return null

  return (
    <div className="wb-pagination">
      <button
        className="wb-btn wb-pagination-btn"
        disabled={page <= 1}
        onClick={() => onPageChange(page - 1)}
        title="Previous page"
      >
        <ChevronLeft size={16} />
      </button>
      <span className="wb-pagination-info">
        Page {page} / {totalPages}{' '}
        <span className="wb-pagination-total">({total} workflows)</span>
      </span>
      <button
        className="wb-btn wb-pagination-btn"
        disabled={page >= totalPages}
        onClick={() => onPageChange(page + 1)}
        title="Next page"
      >
        <ChevronRight size={16} />
      </button>
    </div>
  )
}
