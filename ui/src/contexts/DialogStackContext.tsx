import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'

type CloseHandler = () => void

interface DialogStackContextType {
  push: (handler: CloseHandler) => void
  pop: (handler: CloseHandler) => void
}

const DialogStackContext = createContext<DialogStackContextType>({
  push: () => {},
  pop: () => {},
})

export function DialogStackProvider({ children }: { children: React.ReactNode }) {
  const stackRef = useRef<CloseHandler[]>([])

  const push = useCallback((handler: CloseHandler) => {
    stackRef.current.push(handler)
  }, [])

  const pop = useCallback((handler: CloseHandler) => {
    stackRef.current = stackRef.current.filter((h) => h !== handler)
  }, [])

  // Single ESC listener — closes topmost dialog
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && stackRef.current.length > 0) {
        e.stopPropagation()
        e.preventDefault()
        const top = stackRef.current[stackRef.current.length - 1]
        top()
      }
    }
    document.addEventListener('keydown', onKeyDown, true)
    return () => document.removeEventListener('keydown', onKeyDown, true)
  }, [])

  return (
    <DialogStackContext.Provider value={{ push, pop }}>
      {children}
    </DialogStackContext.Provider>
  )
}

/**
 * Register a close handler with the dialog stack.
 * When ESC is pressed, only the most recently registered handler fires.
 */
export function useDialogStack(onClose: CloseHandler, active: boolean) {
  const { push, pop } = useContext(DialogStackContext)
  const handlerRef = useRef(onClose)
  handlerRef.current = onClose

  const [stableHandler] = useState(() => () => handlerRef.current())

  useEffect(() => {
    if (active) {
      push(stableHandler)
      return () => pop(stableHandler)
    }
  }, [active, push, pop, stableHandler])
}

export { DialogStackContext }
