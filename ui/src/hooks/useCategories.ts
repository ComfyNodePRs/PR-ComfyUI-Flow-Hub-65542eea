import { useCallback, useEffect, useRef, useState } from 'react'

import * as api from '../api/workflowApi'
import type { CategoryMap } from '../types'

interface UseCategoriesReturn {
  categories: CategoryMap
  tags: string[]
  categoryNames: string[]
  refresh: () => Promise<void>
}

/**
 * Fetch and cache categories + tags from the server.
 * Provides sorted category names and subcategory lookup.
 */
export function useCategories(): UseCategoriesReturn {
  const [categories, setCategories] = useState<CategoryMap>({})
  const [tags, setTags] = useState<string[]>([])
  const fetchedRef = useRef(false)

  const refresh = useCallback(async () => {
    try {
      const [cats, t] = await Promise.all([
        api.listCategories(),
        api.listTags(),
      ])
      setCategories(cats)
      setTags(t)
    } catch {
      /* ignore */
    }
  }, [])

  // Initial fetch — stale-while-revalidate pattern
  useEffect(() => {
    if (!fetchedRef.current) {
      fetchedRef.current = true
      void refresh()
    }
  }, [refresh])

  // Refetch when the workflow folder/settings change
  useEffect(() => {
    const onChanged = () => void refresh()
    window.addEventListener('flow-hub:settings-changed', onChanged)
    return () =>
      window.removeEventListener('flow-hub:settings-changed', onChanged)
  }, [refresh])

  const categoryNames = Object.keys(categories).sort()

  return { categories, tags, categoryNames, refresh }
}
