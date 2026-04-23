import { createPortal } from 'react-dom'

import { useDialogStack } from '../contexts/DialogStackContext'

import './AlertDialog.css'

interface AlertDialogProps {
  message: string
  onClose: () => void
}

export default function AlertDialog({ message, onClose }: AlertDialogProps) {
  useDialogStack(onClose, true)

  return createPortal(
    <div className="wb-alert-overlay" onClick={onClose}>
      <div className="wb-alert-dialog" onClick={(e) => e.stopPropagation()}>
        <p className="wb-alert-message">{message}</p>
        <div className="wb-alert-actions">
          <button className="wb-btn wb-btn-primary" onClick={onClose}>
            OK
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
