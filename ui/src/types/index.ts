/* ── Workflow ─────────────────────────────────────────── */

export interface Workflow {
  id: number
  filename: string
  filepath: string
  category: string
  name: string
  description: string
  created_by: string
  updated_by: string
  /** JSON-encoded string — use `parseTags()` to convert to `string[]` */
  tags: string
  created_at: string
  updated_at: string
  is_active: number
  thumbnail: string
  /** Present only in single-workflow detail responses */
  workflow_json?: string | Record<string, unknown>
  scope?: 'published' | 'personal'
  source_path?: string
}

/* ── List Workflows ──────────────────────────────────── */

export interface ListWorkflowsParams {
  query?: string
  updated_by?: string
  tags?: string
  category?: string
  page?: number
  limit?: number
  sort_by?: SortField
  sort_order?: SortOrder
}

export interface ListWorkflowsResponse {
  workflows: Workflow[]
  total: number
  page: number
  limit: number
}

/* ── Settings ────────────────────────────────────────── */

export interface Settings {
  publish_workflow_folder: string
  personal_workflow_folder?: string
  personal_bookmarks?: string[]
  default_author: string
  publish_folder_locked?: boolean
  personal_folder_locked?: boolean
  author_locked: boolean
  configured: boolean
  publish_configured?: boolean
  personal_configured?: boolean
  has_flow_hub?: boolean
  has_workflows: boolean
}

export interface PersonalTreeNode {
  type: 'folder' | 'workflow'
  name: string
  path: string
  children?: PersonalTreeNode[]
}

/* ── Polling ─────────────────────────────────────────── */

export interface PollInfo {
  change_counter: number
  last_change_at: string | null
}

/* ── Category ────────────────────────────────────────── */

/** Map of category name → subcategory name array (legacy, subcategories unused) */
export type CategoryMap = Record<string, string[]>

export interface CategoryCreateData {
  type: 'main' | 'sub'
  name: string
  parent_id?: number
  created_by?: string
}

export interface Category {
  id: number
  type: 'main' | 'sub'
  name: string
  parent_id: number | null
  created_by: string
  created_at: string
}

/* ── Workflow Mutation ───────────────────────────────── */

export interface CreateWorkflowData {
  name: string
  category?: string
  description?: string
  created_by?: string
  updated_by?: string
  tags?: string
  workflow_json: string | Record<string, unknown>
}

export interface UpdateWorkflowData {
  name?: string
  category?: string
  description?: string
  updated_by?: string
  tags?: string
  workflow_json?: string | Record<string, unknown>
}

export interface PublishWorkflowData {
  name: string
  category?: string
  description?: string
  created_by?: string
  updated_by?: string
  tags?: string
  workflow_json: string | Record<string, unknown>
}

/* ── Check Nodes ─────────────────────────────────────── */

export interface CheckNodesResult {
  missing: string[]
}

/* ── Folder ───────────────────────────────────────────── */

export interface FolderInfo {
  exists: boolean
  has_flow_hub: boolean
  has_workflows: boolean
}

export interface FolderPickerResult {
  path: string
}

export interface ScanResult {
  added: number
  total: number
}

/* ── Thumbnail ───────────────────────────────────────── */

export interface ThumbnailUploadResult {
  thumbnail: string
}

/* ── Sort ─────────────────────────────────────────────── */

export type SortField =
  | 'updated_at'
  | 'created_at'
  | 'name'
  | 'category'
  | 'description'
  | 'tags'
  | 'updated_by'
  | 'created_by'
export type SortOrder = 'asc' | 'desc'

/* ── View ─────────────────────────────────────────────── */

export type ViewMode = 'list' | 'grid'
/** Main routes: Personal tab, Published list, workflow detail, publish form, settings */
export type AppView =
  | 'personal'
  | 'published'
  | 'detail'
  | 'publish'
  | 'settings'

/**
 * Thumbnail state in the Publish workflow form:
 * - `null`      — no thumbnail
 * - `"keep"`    — keep the existing thumbnail unchanged
 * - `"removed"` — user explicitly removed the thumbnail
 * - `File`      — user selected a new file to upload
 */
export type ThumbnailState = null | 'keep' | 'removed' | File
