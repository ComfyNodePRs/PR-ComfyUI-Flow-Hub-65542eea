import { useCallback, useEffect, useRef, useState } from 'react'

import './Autocomplete.css'

interface AutocompleteProps {
  placeholder?: string
  items: string[]
  value: string
  onChange: (value: string) => void
  className?: string
}

export default function Autocomplete({
  placeholder,
  items,
  value,
  onChange,
  className,
}: AutocompleteProps) {
  const [open, setOpen] = useState(false)
  const [filter, setFilter] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)
  const containerRef = useRef<HTMLDivElement>(null)

  const filtered = items.filter((v) =>
    v.toLowerCase().includes(filter.toLowerCase()),
  )

  const handleInput = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const v = e.target.value
      setFilter(v)
      onChange(v)
      setOpen(true)
    },
    [onChange],
  )

  const handleSelect = useCallback(
    (item: string) => {
      onChange(item)
      setFilter('')
      setOpen(false)
    },
    [onChange],
  )

  const handleFocus = useCallback(() => {
    setFilter('')
    setOpen(true)
  }, [])

  const handleBlur = useCallback((e: React.FocusEvent) => {
    // Delay so mousedown on option fires first
    if (!containerRef.current?.contains(e.relatedTarget as Node)) {
      setTimeout(() => setOpen(false), 150)
    }
  }, [])

  // Close on outside click
  useEffect(() => {
    if (!open) return
    const onClick = (e: MouseEvent) => {
      if (!containerRef.current?.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    document.addEventListener('mousedown', onClick)
    return () => document.removeEventListener('mousedown', onClick)
  }, [open])

  return (
    <div
      ref={containerRef}
      className={`wb-ac-wrap${className ? ' ' + className : ''}`}
    >
      <input
        ref={inputRef}
        type="text"
        className="wb-ac-input"
        placeholder={placeholder}
        value={value}
        onChange={handleInput}
        onFocus={handleFocus}
        onBlur={handleBlur}
        autoComplete="off"
      />
      {open && filtered.length > 0 && (
        <div className="wb-ac-dropdown">
          {filtered.map((item) => (
            <div
              key={item}
              className="wb-ac-option"
              onMouseDown={(e) => {
                e.preventDefault()
                handleSelect(item)
              }}
            >
              {item}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
