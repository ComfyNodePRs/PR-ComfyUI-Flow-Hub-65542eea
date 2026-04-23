import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react'

import type { AppView, ViewMode, Workflow } from '../types'

const LAST_MAIN_TAB_KEY = 'flow-hub:last-main-tab:v1'

function readInitialMainView(): AppView {
  try {
    const raw = localStorage.getItem(LAST_MAIN_TAB_KEY)
    if (raw === 'published') return 'published'
  } catch {
    /* ignore */
  }
  return 'personal'
}

interface AppContextType {
  /* View routing */
  currentView: AppView
  selectedWorkflowId: number | null
  publishSourcePath: string | null
  showPublished: () => void
  showDetail: (id: number) => void
  showPublish: (sourcePath?: string | null) => void
  showSettings: () => void
  showPersonal: () => void

  /* View mode */
  viewMode: ViewMode
  setViewMode: (mode: ViewMode) => void

  /* Workflow loading */
  loadWorkflow: (wf: Workflow) => void

  /* Refresh */
  registerRefresh: (fn: (() => void) | null, hasChanges: boolean) => void
  triggerRefresh: () => void
  hasChanges: boolean

  /* Filters (persisted across tab switches) */
  categoryFilters: string[]
  setCategoryFilters: (f: string[]) => void
  updatedByFilters: string[]
  setUpdatedByFilters: (f: string[]) => void
  tagFilters: string[]
  setTagFilters: (f: string[]) => void
  activeFilterCount: number
  clearAllFilters: () => void
}

const AppContext = createContext<AppContextType>(null!)

export function useAppContext() {
  return useContext(AppContext)
}

interface AppProviderProps {
  children: React.ReactNode
}

export function AppProvider({ children }: AppProviderProps) {
  const [currentView, setCurrentView] = useState<AppView>(readInitialMainView)
  const [selectedWorkflowId, setSelectedWorkflowId] = useState<number | null>(
    null,
  )
  const [publishSourcePath, setPublishSourcePath] = useState<string | null>(
    null,
  )
  const [viewMode, setViewMode] = useState<ViewMode>('list')
  const [hasChanges, setHasChanges] = useState(false)
  const refreshRef = useRef<(() => void) | null>(null)
  const [categoryFilters, setCategoryFilters] = useState<string[]>([])
  const [updatedByFilters, setUpdatedByFilters] = useState<string[]>([])
  const [tagFilters, setTagFilters] = useState<string[]>([])

  const activeFilterCount =
    (categoryFilters.length > 0 ? 1 : 0) +
    (updatedByFilters.length > 0 ? 1 : 0) +
    (tagFilters.length > 0 ? 1 : 0)

  const clearAllFilters = useCallback(() => {
    setCategoryFilters([])
    setUpdatedByFilters([])
    setTagFilters([])
  }, [])

  useEffect(() => {
    try {
      if (currentView === 'published' || currentView === 'detail') {
        localStorage.setItem(LAST_MAIN_TAB_KEY, 'published')
      } else if (currentView === 'personal' || currentView === 'publish') {
        localStorage.setItem(LAST_MAIN_TAB_KEY, 'personal')
      }
    } catch {
      /* ignore */
    }
  }, [currentView])

  const registerRefresh = useCallback(
    (fn: (() => void) | null, changes: boolean) => {
      refreshRef.current = fn
      setHasChanges(changes)
    },
    [],
  )

  const triggerRefresh = useCallback(() => {
    refreshRef.current?.()
  }, [])

  const showPublished = useCallback(() => {
    setCurrentView('published')
    setSelectedWorkflowId(null)
  }, [])

  const showDetail = useCallback((id: number) => {
    setSelectedWorkflowId(id)
    setCurrentView('detail')
  }, [])

  const showPublish = useCallback((sourcePath?: string | null) => {
    setPublishSourcePath(sourcePath ?? null)
    setCurrentView('publish')
  }, [])

  const showSettings = useCallback(() => {
    setCurrentView('settings')
  }, [])

  const showPersonal = useCallback(() => {
    setCurrentView('personal')
    setSelectedWorkflowId(null)
    setPublishSourcePath(null)
  }, [])

  const loadWorkflow = useCallback(
    async (wf: Workflow) => {
      try {
        let data = wf.workflow_json
        if (typeof data === 'string') data = JSON.parse(data)
        const app = (window as any).app
        const wfName =
          wf.name || wf.filename?.replace(/\.json$/i, '') || ''
        await app.loadGraphData(data, true, true, wfName || null)
        // Return to the tab the user was on (personal or published)
        if (currentView === 'personal' || currentView === 'publish') {
          showPersonal()
        } else {
          showPublished()
        }
      } catch (e: any) {
        console.error('[ComfyUI-Flow-Hub] Failed to load workflow:', e)
      }
    },
    [currentView, showPublished, showPersonal],
  )

  return (
    <AppContext.Provider
      value={{
        currentView,
        selectedWorkflowId,
        publishSourcePath,
        showPublished,
        showDetail,
        showPublish,
        showSettings,
        showPersonal,
        viewMode,
        setViewMode,
        loadWorkflow,
        registerRefresh,
        triggerRefresh,
        hasChanges,
        categoryFilters,
        setCategoryFilters,
        updatedByFilters,
        setUpdatedByFilters,
        tagFilters,
        setTagFilters,
        activeFilterCount,
        clearAllFilters,
      }}
    >
      {children}
    </AppContext.Provider>
  )
}

export { AppContext }
