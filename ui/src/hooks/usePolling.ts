import { useCallback, useEffect, useRef, useState } from 'react'

import * as api from '../api/workflowApi'

const POLL_INTERVAL = 5000

interface UsePollingReturn {
  hasChanges: boolean
  acknowledge: () => void
}

/**
 * Poll the server for change_counter updates every 5 seconds.
 * Pauses when the tab is hidden (document.visibilityState).
 */
export function usePolling(enabled: boolean): UsePollingReturn {
  const [hasChanges, setHasChanges] = useState(false)
  const lastCounterRef = useRef(-1)
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null)

  const doPoll = useCallback(async () => {
    try {
      const info = await api.poll()
      if (lastCounterRef.current === -1) {
        lastCounterRef.current = info.change_counter
      } else if (info.change_counter > lastCounterRef.current) {
        setHasChanges(true)
      }
    } catch {
      /* ignore polling errors */
    }
  }, [])

  const startPolling = useCallback(() => {
    if (intervalRef.current) return
    void doPoll()
    intervalRef.current = setInterval(() => void doPoll(), POLL_INTERVAL)
  }, [doPoll])

  const stopPolling = useCallback(() => {
    if (intervalRef.current) {
      clearInterval(intervalRef.current)
      intervalRef.current = null
    }
  }, [])

  // Visibility-based pause/resume
  useEffect(() => {
    if (!enabled) {
      stopPolling()
      return
    }

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void doPoll() // immediate poll on re-focus
        startPolling()
      } else {
        stopPolling()
      }
    }

    if (document.visibilityState === 'visible') {
      startPolling()
    }

    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      stopPolling()
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [enabled, startPolling, stopPolling, doPoll])

  const acknowledge = useCallback(() => {
    setHasChanges(false)
    lastCounterRef.current = -1
  }, [])

  return { hasChanges, acknowledge }
}
