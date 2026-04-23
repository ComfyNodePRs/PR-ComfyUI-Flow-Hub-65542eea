import { createPortal } from 'react-dom'

import { useDialogStack } from '../contexts/DialogStackContext'

import './ConfirmDialog.css'

interface ConfirmDialogProps {
  title: string
  message: string
  warn?: boolean
  onConfirm: () => void
  onCancel: () => void
  children?: React.ReactNode
}

export default function ConfirmDialog({
  title,
  message,
  warn,
  onConfirm,
  onCancel,
  children,
}: ConfirmDialogProps) {
  useDialogStack(onCancel, true)

  return createPortal(
    <div className="wb-confirm-overlay" onClick={onCancel}>
      <div
        className={`wb-confirm-dialog${warn ? ' wb-confirm-warn' : ''}`}
        onClick={(e) => e.stopPropagation()}
      >
        <h3 className="wb-confirm-title">{title}</h3>
        <p className="wb-confirm-message">{message}</p>
        {children ? <div className="wb-confirm-content">{children}</div> : null}
        <div className="wb-confirm-actions">
          <button className="wb-btn" onClick={onCancel}>
            Cancel
          </button>
          <button
            className={`wb-btn ${warn ? 'wb-btn-danger' : 'wb-btn-primary'}`}
            onClick={onConfirm}
          >
            OK
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
