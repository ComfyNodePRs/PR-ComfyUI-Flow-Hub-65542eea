import { createPortal } from 'react-dom'

import { useDialogStack } from '../contexts/DialogStackContext'

import './Lightbox.css'

interface LightboxProps {
  src: string
  onClose: () => void
}

export default function Lightbox({ src, onClose }: LightboxProps) {
  useDialogStack(onClose, true)

  return createPortal(
    <div className="wb-lightbox" onClick={onClose}>
      <img
        className="wb-lightbox-img"
        src={src}
        alt="Preview"
        onClick={(e) => e.stopPropagation()}
      />
    </div>,
    document.body,
  )
}
