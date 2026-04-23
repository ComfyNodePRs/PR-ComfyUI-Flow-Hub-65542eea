import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import {
  Bookmark,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Download,
  FolderOpen,
  FolderPlus,
  Loader2,
  Save,
  Search,
  Trash2,
  Upload,
  Workflow as WorkflowIcon,
} from 'lucide-react'


import * as api from '../api/workflowApi'
import { useAppContext } from '../contexts/AppContext'
import type { PersonalTreeNode, Workflow } from '../types'
import AlertDialog from './AlertDialog'
import ConfirmDialog from './ConfirmDialog'

import './PersonalWorkspaceView.css'

interface PersonalWorkspaceViewProps {
  onLoadWorkflow: (wf: Workflow) => void
  onPublish: (sourcePath?: string | null) => void
}

/* ── Helpers ────────────────────────────────────────── */

function collectAllFolderPaths(nodes: PersonalTreeNode[]): string[] {
  const result: string[] = []
  for (const n of nodes) {
    if (n.type === 'folder') {
      result.push(n.path)
      if (n.children) result.push(...collectAllFolderPaths(n.children))
    }
  }
  return result
}

function filterTree(
  nodes: PersonalTreeNode[],
  query: string,
): PersonalTreeNode[] {
  const q = query.toLowerCase()
  const out: PersonalTreeNode[] = []
  for (const node of nodes) {
    if (node.type === 'workflow') {
      if (node.name.toLowerCase().includes(q)) out.push(node)
    } else {
      const filteredChildren = filterTree(node.children ?? [], query)
      if (
        node.name.toLowerCase().includes(q) ||
        filteredChildren.length > 0
      ) {
        out.push({ ...node, children: filteredChildren })
      }
    }
  }
  return out
}

function countWorkflows(nodes: PersonalTreeNode[]): number {
  let n = 0
  for (const node of nodes) {
    if (node.type === 'workflow') n += 1
    else if (node.children) n += countWorkflows(node.children)
  }
  return n
}

function filterBookmarked(
  nodes: PersonalTreeNode[],
  bookmarks: Set<string>,
): PersonalTreeNode[] {
  const out: PersonalTreeNode[] = []
  for (const node of nodes) {
    if (node.type === 'workflow') {
      if (bookmarks.has(node.path)) out.push(node)
    } else {
      const filteredChildren = filterBookmarked(node.children ?? [], bookmarks)
      if (filteredChildren.length > 0) {
        out.push({ ...node, children: filteredChildren })
      }
    }
  }
  return out
}

/**
 * Walk the tree and return a Set of folder paths that contain at least one
 * bookmarked workflow anywhere in their subtree. Used to visually highlight
 * folders even when the bookmark itself lives on a nested workflow.
 */
function collectFoldersWithBookmarkedDescendants(
  nodes: PersonalTreeNode[],
  bookmarks: Set<string>,
  out: Set<string> = new Set(),
): Set<string> {
  for (const node of nodes) {
    if (node.type !== 'folder') continue
    if (subtreeHasBookmark(node, bookmarks)) {
      out.add(node.path)
    }
    if (node.children) {
      collectFoldersWithBookmarkedDescendants(node.children, bookmarks, out)
    }
  }
  return out
}

function subtreeHasBookmark(
  node: PersonalTreeNode,
  bookmarks: Set<string>,
): boolean {
  if (node.type === 'workflow') return bookmarks.has(node.path)
  for (const child of node.children ?? []) {
    if (subtreeHasBookmark(child, bookmarks)) return true
  }
  return false
}

function getParentPath(path: string): string {
  const normalized = path.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '')
  if (!normalized) return ''
  const idx = normalized.lastIndexOf('/')
  return idx >= 0 ? normalized.slice(0, idx) : ''
}

function remapPathPrefix(path: string, fromPrefix: string, toPrefix: string): string {
  if (path === fromPrefix) return toPrefix
  if (path.startsWith(`${fromPrefix}/`)) {
    return `${toPrefix}${path.slice(fromPrefix.length)}`
  }
  return path
}

function formatRootPathForDisplay(path: string): string {
  if (!path) return path
  const normalized = path.replace(/\\/g, '/')
  const defaultSuffix = '/user/default/workflows'
  const lower = normalized.toLowerCase()
  const idx = lower.lastIndexOf(defaultSuffix)
  if (idx > 0 && idx + defaultSuffix.length === normalized.length) {
    return `{ComfyUI}${normalized.slice(idx)}`
  }
  return path
}

function displayWorkflowName(node: PersonalTreeNode): string {
  if (node.type !== 'workflow') return node.name
  return node.name.replace(/\.json$/i, '')
}

function deriveCurrentWorkflowFilename(app: any): string {
  const fromGraph = String(app?.graph?.title ?? app?.graph?.name ?? '').trim()
  const fromDocument = (() => {
    try {
      return (document.title || '')
        .replace(/^\*\s*/, '')
        .replace(/\s*[-–—]\s*ComfyUI.*$/i, '')
        .trim()
    } catch {
      return ''
    }
  })()

  const base = (fromGraph || fromDocument || 'workflow')
    .replace(/\.json$/i, '')
    .trim()

  return base || 'workflow'
}

/* ── Component ──────────────────────────────────────── */

export default function PersonalWorkspaceView({
  onLoadWorkflow,
  onPublish,
}: PersonalWorkspaceViewProps) {
  const { registerRefresh } = useAppContext()

  const [tree, setTree] = useState<PersonalTreeNode[]>([])
  const [rootPath, setRootPath] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [bookmarks, setBookmarks] = useState<string[]>([])
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  // Track whether expanded state has been hydrated from localStorage so the
  // initial empty Set isn't persisted back over saved data on first render.
  const expandedHydrated = useRef(false)

  const [searchQuery, setSearchQuery] = useState('')
  const [bookmarkFilterOn, setBookmarkFilterOn] = useState(false)

  const [newFolderParent, setNewFolderParent] = useState<string | null>(null)
  const [newFolderName, setNewFolderName] = useState('')
  const newFolderInputRef = useRef<HTMLInputElement>(null)
  const [renaming, setRenaming] = useState<{ path: string; name: string } | null>(null)
  const renameInputRef = useRef<HTMLInputElement>(null)

  const [saving, setSaving] = useState(false)
  const [alertMessage, setAlertMessage] = useState<string | null>(null)
  const [saveDialog, setSaveDialog] = useState<{
    workflowData: Record<string, unknown>
    name: string
  } | null>(null)
  const [overwriteDialog, setOverwriteDialog] = useState<{
    workflowData: Record<string, unknown>
    name: string
  } | null>(null)
  const [deleteDialog, setDeleteDialog] = useState<{
    path: string
    name: string
    isFolder: boolean
  } | null>(null)

  const dragSrcRef = useRef<string | null>(null)
  const [dropTarget, setDropTarget] = useState<string | null>(null)

  const bookmarkSet = useMemo(() => new Set(bookmarks), [bookmarks])
  const foldersWithBookmark = useMemo(
    () => collectFoldersWithBookmarkedDescendants(tree, bookmarkSet),
    [tree, bookmarkSet],
  )

  // ── Data loading ──────────────────────────────────────

  const fetchTree = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const result = await api.getPersonalTree()
      setTree(result.tree)
      setRootPath(result.root)
    } catch (e: any) {
      setError(e?.message ?? 'Failed to load personal workspace')
    } finally {
      setLoading(false)
    }
  }, [])

  const fetchBookmarks = useCallback(async () => {
    try {
      const s = await api.getSettings()
      setBookmarks(s.personal_bookmarks ?? [])
    } catch {
      /* ignore */
    }
  }, [])

  useEffect(() => {
    void fetchTree()
    void fetchBookmarks()
  }, [fetchTree, fetchBookmarks])

  useEffect(() => {
    registerRefresh(() => void fetchTree(), false)
    return () => registerRefresh(null, false)
  }, [registerRefresh, fetchTree])

  // ── Bookmarks ─────────────────────────────────────────

  const toggleBookmark = useCallback(
    async (path: string) => {
      const next = bookmarkSet.has(path)
        ? bookmarks.filter((b) => b !== path)
        : [...bookmarks, path]
      setBookmarks(next)
      try {
        await api.updateSettings({ personal_bookmarks: next })
      } catch {
        /* ignore */
      }
    },
    [bookmarks, bookmarkSet],
  )

  // ── Tree interaction ──────────────────────────────────

  // Persist expanded folder state per personal workspace root in localStorage.
  const expandedStorageKey = useMemo(
    () => (rootPath ? `flow-hub:personal-expanded:${rootPath}` : null),
    [rootPath],
  )

  // Load persisted expanded set once we know the root path.
  useEffect(() => {
    if (!expandedStorageKey) return
    expandedHydrated.current = false
    try {
      const raw = window.localStorage.getItem(expandedStorageKey)
      if (raw) {
        const parsed = JSON.parse(raw)
        if (Array.isArray(parsed)) {
          setExpanded(new Set(parsed.filter((s) => typeof s === 'string')))
        }
      }
    } catch {
      /* ignore corrupt entry */
    }
    expandedHydrated.current = true
  }, [expandedStorageKey])

  // Save expanded set whenever it changes (after hydration).
  useEffect(() => {
    if (!expandedStorageKey || !expandedHydrated.current) return
    try {
      window.localStorage.setItem(
        expandedStorageKey,
        JSON.stringify(Array.from(expanded)),
      )
    } catch {
      /* storage full / disabled — non-fatal */
    }
  }, [expanded, expandedStorageKey])

  const toggleExpand = useCallback((path: string) => {
    setExpanded((prev) => {
      const next = new Set(prev)
      if (next.has(path)) next.delete(path)
      else next.add(path)
      return next
    })
  }, [])

  const expandAll = useCallback(() => {
    setExpanded(new Set(collectAllFolderPaths(tree)))
  }, [tree])

  const collapseAll = useCallback(() => {
    setExpanded(new Set())
  }, [])

  const handleLoad = useCallback(
    async (path: string) => {
      try {
        const wf = await api.getPersonalWorkflow(path)
        onLoadWorkflow(wf)
      } catch (e: any) {
        setAlertMessage(
          'Failed to load workflow: ' + (e?.message ?? 'unknown error'),
        )
      }
    },
    [onLoadWorkflow],
  )

  // ── Save current workflow ─────────────────────────────

  const saveCurrentWorkflow = useCallback(
    async (
      workflowData: Record<string, unknown>,
      name: string,
      overwrite = false,
    ) => {
      if (!name.trim()) {
        setAlertMessage('Please enter a file name.')
        return
      }
      setSaving(true)
      try {
        await api.saveCurrentToPersonal(name.trim(), workflowData, '', overwrite)
        await fetchTree()
        setSaveDialog(null)
        setOverwriteDialog(null)
      } catch (e: any) {
        if (!overwrite && e?.message?.includes('already exists')) {
          setOverwriteDialog({ workflowData, name: name.trim() })
          return
        }
        setAlertMessage('Save failed: ' + (e?.message ?? 'unknown error'))
      } finally {
        setSaving(false)
      }
    },
    [fetchTree],
  )

  const handleSaveCurrent = useCallback(async () => {
    try {
      const app = (window as any).app
      if (!app?.graph) {
        setAlertMessage('No active workflow to save.')
        return
      }
      const graphData = app.graph.serialize()
      setSaveDialog({
        workflowData: graphData,
        name: deriveCurrentWorkflowFilename(app),
      })
    } catch (e: any) {
      setAlertMessage(
        'Failed to get current workflow: ' + (e?.message ?? 'unknown error'),
      )
    }
  }, [])

  // ── Folder creation ───────────────────────────────────

  const startNewFolder = useCallback((parentPath: string) => {
    setNewFolderParent(parentPath)
    setNewFolderName('')
    if (parentPath !== '') {
      setExpanded((prev) => new Set([...prev, parentPath]))
    }
    setTimeout(() => newFolderInputRef.current?.focus(), 60)
  }, [])

  const commitNewFolder = useCallback(async () => {
    const name = newFolderName
    if (!name) {
      setNewFolderParent(null)
      return
    }
    try {
      await api.createPersonalFolder(newFolderParent ?? '', name)
      await fetchTree()
    } catch (e: any) {
      setAlertMessage(
        'Failed to create folder: ' + (e?.message ?? 'unknown error'),
      )
    } finally {
      setNewFolderParent(null)
      setNewFolderName('')
    }
  }, [newFolderName, newFolderParent, fetchTree])

  const startRename = useCallback((node: PersonalTreeNode) => {
    setRenaming({ path: node.path, name: displayWorkflowName(node) })
    setTimeout(() => renameInputRef.current?.focus(), 0)
  }, [])

  const commitRename = useCallback(
    async (sourcePath: string, originalName: string, nextName: string) => {
      const candidate = nextName
      if (!candidate) {
        setRenaming(null)
        return
      }
      if (candidate === originalName) {
        setRenaming(null)
        return
      }
      try {
        const result = await api.renamePersonalPath(sourcePath, candidate)
        const oldPath = sourcePath
        const newPath = result.path

        setExpanded((prev) => {
          const next = new Set<string>()
          for (const p of prev) {
            next.add(remapPathPrefix(p, oldPath, newPath))
          }
          return next
        })

        const nextBookmarks = Array.from(
          new Set(bookmarks.map((p) => remapPathPrefix(p, oldPath, newPath))),
        )
        if (nextBookmarks.join('\n') !== bookmarks.join('\n')) {
          setBookmarks(nextBookmarks)
          try {
            await api.updateSettings({ personal_bookmarks: nextBookmarks })
          } catch {
            /* ignore */
          }
        }

        setRenaming(null)
        await fetchTree()
      } catch (e: any) {
        setAlertMessage('Rename failed: ' + (e?.message ?? 'unknown error'))
        setRenaming(null)
      }
    },
    [bookmarks, fetchTree],
  )

  // ── DnD ──────────────────────────────────────────────

  const handleDragStart = useCallback(
    (e: React.DragEvent, node: PersonalTreeNode) => {
      dragSrcRef.current = node.path
      e.dataTransfer.effectAllowed = 'copyMove'
      e.dataTransfer.setData('text/plain', node.path)
      e.dataTransfer.setData('application/wb-personal-path', node.path)
      if (node.type === 'workflow') {
        e.dataTransfer.setData('application/wb-workflow-load', node.path)
      }
    },
    [],
  )

  const handleDragOver = useCallback(
    (e: React.DragEvent, node: PersonalTreeNode) => {
      if (node.type !== 'folder') return
      if (dragSrcRef.current === node.path) return
      e.preventDefault()
      e.dataTransfer.dropEffect = 'move'
      setDropTarget(node.path)
    },
    [],
  )

  const handleDragLeave = useCallback(() => {
    // Keep the current highlight until another target is entered or drag ends.
  }, [])

  const handleDrop = useCallback(
    async (e: React.DragEvent, targetPath: string) => {
      e.preventDefault()
      setDropTarget(null)
      const src = dragSrcRef.current
      dragSrcRef.current = null
      if (!src) return
      if (src === targetPath) return
      if (getParentPath(src) === targetPath) return
      try {
        await api.movePersonalPath(src, targetPath)
        await fetchTree()
      } catch (err: any) {
        setAlertMessage('Move failed: ' + (err?.message ?? 'unknown error'))
      }
    },
    [fetchTree],
  )

  const handleRootDragOver = useCallback(
    (e: React.DragEvent) => {
      if (!dragSrcRef.current) return

      // Only treat empty tree area as root-drop target.
      const target = e.target as HTMLElement
      if (target.closest('.wb-tree-node')) return

      e.preventDefault()
      e.dataTransfer.dropEffect = 'move'
      setDropTarget('__root__')
    },
    [],
  )

  const handleRootDragLeave = useCallback(() => {
    // Keep root highlight stable while dragging across child elements.
  }, [])

  const handleRootDrop = useCallback(
    async (e: React.DragEvent) => {
      e.preventDefault()
      setDropTarget(null)
      const src = dragSrcRef.current
      dragSrcRef.current = null
      if (!src) return
      if (getParentPath(src) === '') return
      try {
        await api.movePersonalPath(src, '')
        await fetchTree()
      } catch (err: any) {
        setAlertMessage('Move failed: ' + (err?.message ?? 'unknown error'))
      }
    },
    [fetchTree],
  )

  const handleDragEnd = useCallback(() => {
    dragSrcRef.current = null
    setDropTarget(null)
  }, [])

  const handleDelete = useCallback(async () => {
    if (!deleteDialog) return
    const targetPath = deleteDialog.path
    try {
      await api.deletePersonalPath(targetPath)

      setExpanded((prev) => {
        const next = new Set<string>()
        for (const p of prev) {
          if (p === targetPath || p.startsWith(`${targetPath}/`)) continue
          next.add(p)
        }
        return next
      })

      const nextBookmarks = bookmarks.filter(
        (p) => !(p === targetPath || p.startsWith(`${targetPath}/`)),
      )
      if (nextBookmarks.length !== bookmarks.length) {
        setBookmarks(nextBookmarks)
        try {
          await api.updateSettings({ personal_bookmarks: nextBookmarks })
        } catch {
          /* ignore */
        }
      }

      setDeleteDialog(null)
      await fetchTree()
    } catch (e: any) {
      setDeleteDialog(null)
      setAlertMessage('Delete failed: ' + (e?.message ?? 'unknown error'))
    }
  }, [deleteDialog, bookmarks, fetchTree])

  // ── Filtered tree ─────────────────────────────────────

  const displayTree = useMemo(() => {
    let result = tree
    if (bookmarkFilterOn) result = filterBookmarked(result, bookmarkSet)
    if (searchQuery.trim()) result = filterTree(result, searchQuery.trim())
    return result
  }, [tree, searchQuery, bookmarkFilterOn, bookmarkSet])

  const displayWorkflowCount = useMemo(
    () => countWorkflows(displayTree),
    [displayTree],
  )

  const displayRootPath = useMemo(
    () => formatRootPathForDisplay(rootPath),
    [rootPath],
  )

  // ── Render helpers ────────────────────────────────────

  const renderNewFolderInput = (parentPath: string, indent: number) => {
    if (newFolderParent !== parentPath) return null
    return (
      <div
        className="wb-tree-new-folder"
        style={{ paddingLeft: 12 + indent * 18 }}
      >
        <FolderOpen size={15} />
        <input
          ref={newFolderInputRef}
          value={newFolderName}
          onChange={(e) => setNewFolderName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void commitNewFolder()
            if (e.key === 'Escape') setNewFolderParent(null)
          }}
          onBlur={() => void commitNewFolder()}
          placeholder="Folder name…"
        />
      </div>
    )
  }

  const renderNodes = (
    nodes: PersonalTreeNode[],
    indent = 0,
  ): React.ReactNode[] => {
    const items: React.ReactNode[] = []
    for (const node of nodes) {
      const isFolder = node.type === 'folder'
      const isOpen = expanded.has(node.path)
      const bookmarked = !isFolder && bookmarkSet.has(node.path)
      const folderHighlight = isFolder && foldersWithBookmark.has(node.path)
      const isDropTgt = dropTarget === node.path
      const isRenaming = renaming?.path === node.path
      const nodeLabel = displayWorkflowName(node)

      items.push(
        <div
          key={node.path}
          className={
            `wb-tree-node` +
            (isDropTgt ? ' wb-tree-drop-target' : '')
          }
          style={{ paddingLeft: 12 + indent * 18 }}
          draggable={!isRenaming}
          onClick={() => {
            if (isRenaming) return
            if (isFolder) toggleExpand(node.path)
          }}
          onDragStart={(e) => handleDragStart(e, node)}
          onDragOver={(e) => handleDragOver(e, node)}
          onDragLeave={handleDragLeave}
          onDrop={(e) => void handleDrop(e, node.type === 'folder' ? node.path : '')}
          onDragEnd={handleDragEnd}
        >
          {isFolder ? (
            isOpen ? (
              <ChevronDown size={16} className="wb-tree-node-icon" />
            ) : (
              <ChevronRight size={16} className="wb-tree-node-icon" />
            )
          ) : (
            <WorkflowIcon size={15} className="wb-tree-node-icon" />
          )}

          {isRenaming ? (
            <input
              ref={renameInputRef}
              className="wb-tree-node-rename-input"
              value={renaming?.name ?? ''}
              onChange={(e) =>
                setRenaming((prev) =>
                  prev && prev.path === node.path
                    ? { ...prev, name: e.target.value }
                    : prev,
                )
              }
              onClick={(e) => e.stopPropagation()}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  void commitRename(node.path, nodeLabel, renaming?.name ?? '')
                }
                if (e.key === 'Escape') {
                  e.preventDefault()
                  setRenaming(null)
                }
              }}
              onBlur={() => void commitRename(node.path, nodeLabel, renaming?.name ?? '')}
            />
          ) : (
            <span
              className="wb-tree-node-name"
              title={nodeLabel}
              onDoubleClick={(e) => {
                e.stopPropagation()
                startRename(node)
              }}
            >
              {nodeLabel}
            </span>
          )}

          <div className="wb-tree-node-actions">
            {/* Slot 1: Bookmark — only on workflow nodes; folders show a
                visual highlight when any descendant is bookmarked. */}
            {!isFolder ? (
              <button
                className={`wb-tree-action-btn${bookmarked ? ' wb-tree-action-bookmarked' : ''}`}
                title={bookmarked ? 'Remove bookmark' : 'Bookmark'}
                onClick={(e) => {
                  e.stopPropagation()
                  void toggleBookmark(node.path)
                }}
              >
                <Bookmark size={13} fill={bookmarked ? 'currentColor' : 'none'} />
              </button>
            ) : folderHighlight ? (
              <span
                className="wb-tree-action-btn wb-tree-action-bookmarked wb-tree-action-indicator"
                title="Contains bookmarked workflows"
                aria-hidden="true"
              >
                <Bookmark size={13} fill="currentColor" />
              </span>
            ) : (
              <span className="wb-tree-action-btn wb-tree-action-placeholder" />
            )}

            {/* Slot 2 */}
            {isFolder ? (
              <button
                className="wb-tree-action-btn"
                title="New subfolder"
                onClick={(e) => {
                  e.stopPropagation()
                  startNewFolder(node.path)
                }}
              >
                <FolderPlus size={13} />
              </button>
            ) : (
              <button
                className="wb-tree-action-btn"
                title="Load workflow"
                onClick={(e) => {
                  e.stopPropagation()
                  void handleLoad(node.path)
                }}
              >
                <Download size={13} />
              </button>
            )}

            {/* Slot 3: Publish (workflow) / Delete (folder) */}
            {!isFolder ? (
              <button
                className="wb-tree-action-btn"
                title="Publish workflow"
                onClick={(e) => {
                  e.stopPropagation()
                  onPublish(node.path)
                }}
              >
                <Upload size={13} />
              </button>
            ) : (
              <button
                className="wb-tree-action-btn"
                title="Delete folder"
                onClick={(e) => {
                  e.stopPropagation()
                  setDeleteDialog({
                    path: node.path,
                    name: node.name,
                    isFolder: true,
                  })
                }}
              >
                <Trash2 size={13} />
              </button>
            )}

            {/* Slot 4: Delete (workflow) / empty (folder) */}
            {!isFolder ? (
              <button
                className="wb-tree-action-btn"
                title="Delete workflow"
                onClick={(e) => {
                  e.stopPropagation()
                  setDeleteDialog({
                    path: node.path,
                    name: node.name,
                    isFolder: false,
                  })
                }}
              >
                <Trash2 size={13} />
              </button>
            ) : (
              <span className="wb-tree-action-empty" />
            )}
          </div>
        </div>,
      )

      if (isFolder && isOpen) {
        if (newFolderParent === node.path) {
          items.push(
            <div key={`${node.path}__new-folder`}>
              {renderNewFolderInput(node.path, indent + 1)}
            </div>,
          )
        }
        if (node.children && node.children.length > 0) {
          items.push(...renderNodes(node.children, indent + 1))
        }
      }
    }
    return items
  }

  // ── JSX ───────────────────────────────────────────────

  if (loading) {
    return (
      <div className="wb-personal-loading">
        <Loader2 size={18} className="wb-spin" />
        Loading personal workspace…
      </div>
    )
  }

  if (error) {
    return <div className="wb-personal-error">{error}</div>
  }

  return (
    <div className="wb-personal">
      {/* Toolbar: search + actions */}
      <div className="wb-personal-toolbar-wrap">
        <div className="wb-personal-toolbar">
          <div className="wb-personal-search-wrap">
            <Search size={14} className="wb-personal-search-icon" />
            <input
              className="wb-personal-search"
              type="text"
              placeholder="Search workflows…"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
            <button
              className={`wb-personal-bookmark-toggle${bookmarkFilterOn ? ' active' : ''}`}
              title={bookmarkFilterOn ? 'Show all' : 'Show bookmarked only'}
              onClick={() => setBookmarkFilterOn((v) => !v)}
            >
              <Bookmark size={14} fill={bookmarkFilterOn ? 'currentColor' : 'none'} />
            </button>
          </div>
          <div className="wb-personal-toolbar-actions">
            <button
              className="wb-btn wb-icon-btn"
              title="Save current workflow here"
              onClick={handleSaveCurrent}
              disabled={saving}
            >
              {saving ? <Loader2 size={16} className="wb-spin" /> : <Save size={16} />}
            </button>
            <button
              className="wb-btn wb-icon-btn"
              title="New folder at root"
              onClick={() => startNewFolder('')}
            >
              <FolderPlus size={16} />
            </button>
          </div>
        </div>

        {(searchQuery.trim() || bookmarkFilterOn) && (
          <div className="wb-result-count">
            {displayWorkflowCount} result{displayWorkflowCount !== 1 ? 's' : ''} found
          </div>
        )}
      </div>

      {/* Tree header: folder path + expand/collapse */}
      <div className="wb-tree-header">
        <span className="wb-tree-header-path" title={displayRootPath}>
          <FolderOpen size={13} className="wb-tree-header-path-icon" />
          {displayRootPath}
        </span>
        <div className="wb-tree-header-actions">
          <button
            className="wb-tree-header-btn"
            title="Expand all"
            onClick={expandAll}
          >
            <ChevronsUpDown size={14} />
          </button>
          <button
            className="wb-tree-header-btn"
            title="Collapse all"
            onClick={collapseAll}
          >
            <ChevronsDownUp size={14} />
          </button>
        </div>
      </div>

      {/* Root new-folder input */}
      {newFolderParent === '' && renderNewFolderInput('', 0)}

      {/* Tree */}
      <div
        className={`wb-personal-tree${dropTarget === '__root__' ? ' wb-tree-root-drop' : ''}`}
        onDragOver={handleRootDragOver}
        onDragLeave={handleRootDragLeave}
        onDrop={handleRootDrop}
      >
        {displayTree.length === 0 && newFolderParent !== '' ? (
          <div className="wb-personal-empty">
            {searchQuery || bookmarkFilterOn
              ? 'No matching workflows.'
              : 'No workflows found.'}
          </div>
        ) : (
          renderNodes(displayTree)
        )}
      </div>

      {saveDialog && (
        <ConfirmDialog
          title="Save Current Workflow"
          message="Enter file name for personal workspace."
          onConfirm={() => void saveCurrentWorkflow(saveDialog.workflowData, saveDialog.name)}
          onCancel={() => setSaveDialog(null)}
        >
          <input
            className="wb-save-current-input"
            value={saveDialog.name}
            onChange={(e) =>
              setSaveDialog((prev) =>
                prev ? { ...prev, name: e.target.value } : prev,
              )
            }
            placeholder="workflow"
          />
        </ConfirmDialog>
      )}

      {overwriteDialog && (
        <ConfirmDialog
          title="File Already Exists"
          message={`"${overwriteDialog.name}" already exists. Overwrite it?`}
          warn
          onConfirm={() =>
            void saveCurrentWorkflow(
              overwriteDialog.workflowData,
              overwriteDialog.name,
              true,
            )
          }
          onCancel={() => setOverwriteDialog(null)}
        />
      )}

      {deleteDialog && (
        <ConfirmDialog
          title={deleteDialog.isFolder ? 'Delete Folder' : 'Delete Workflow'}
          message={
            deleteDialog.isFolder
              ? `Folder "${deleteDialog.name}" and all workflows and subfolders inside it will be permanently deleted. This action cannot be undone.`
              : `Workflow "${deleteDialog.name}" will be permanently deleted. This action cannot be undone.`
          }
          warn
          onConfirm={() => void handleDelete()}
          onCancel={() => setDeleteDialog(null)}
        />
      )}

      {alertMessage && (
        <AlertDialog message={alertMessage} onClose={() => setAlertMessage(null)} />
      )}
    </div>
  )
}
