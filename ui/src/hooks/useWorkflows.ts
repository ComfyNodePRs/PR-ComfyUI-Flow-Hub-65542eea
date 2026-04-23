import { useCallback, useEffect, useRef, useState } from 'react'

import * as api from '../api/workflowApi'
import type { ListWorkflowsParams, ListWorkflowsResponse, Workflow } from '../types'

interface UseWorkflowsOptions {
  /** Initial params applied on mount */
  initialParams?: ListWorkflowsParams
}

interface UseWorkflowsReturn {
  workflows: Workflow[]
  total: number
  page: number
  limit: number
  loading: boolean
  error: string | null
  params: ListWorkflowsParams
  setParams: (p: ListWorkflowsParams | ((prev: ListWorkflowsParams) => ListWorkflowsParams)) => void
  refresh: () => void
}

const DEFAULT_LIMIT = 20

export function useWorkflows(opts?: UseWorkflowsOptions): UseWorkflowsReturn {
  const [params, setParams] = useState<ListWorkflowsParams>(
    opts?.initialParams ?? { page: 1, limit: DEFAULT_LIMIT, sort_by: 'updated_at', sort_order: 'desc' },
  )
  const [data, setData] = useState<ListWorkflowsResponse>({
    workflows: [],
    total: 0,
    page: 1,
    limit: DEFAULT_LIMIT,
  })
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Abort controller for cancelling in-flight requests
  const abortRef = useRef<AbortController | null>(null)
  // Request ID for additional stale-response guard
  const requestIdRef = useRef(0)

  const fetchWorkflows = useCallback(async (p: ListWorkflowsParams) => {
    // Cancel any previous request
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller

    const id = ++requestIdRef.current
    setLoading(true)
    setError(null)

    try {
      const result = await api.listWorkflows(p, controller.signal)
      // Discard if a newer request has been issued
      if (id !== requestIdRef.current) return
      setData(result)
    } catch (err: any) {
      if (err?.name === 'AbortError') return
      if (id !== requestIdRef.current) return
      setError(err?.message ?? 'Failed to load workflows')
    } finally {
      if (id === requestIdRef.current) {
        setLoading(false)
      }
    }
  }, [])

  // Fetch whenever params change
  useEffect(() => {
    void fetchWorkflows(params)
    return () => {
      abortRef.current?.abort()
    }
  }, [params, fetchWorkflows])

  const refresh = useCallback(() => {
    void fetchWorkflows(params)
  }, [params, fetchWorkflows])

  // Refetch when the workflow folder/settings change
  useEffect(() => {
    const onChanged = () => void fetchWorkflows(params)
    window.addEventListener('flow-hub:settings-changed', onChanged)
    return () =>
      window.removeEventListener('flow-hub:settings-changed', onChanged)
  }, [params, fetchWorkflows])

  return {
    workflows: data.workflows,
    total: data.total,
    page: data.page,
    limit: data.limit,
    loading,
    error,
    params,
    setParams,
    refresh,
  }
}
