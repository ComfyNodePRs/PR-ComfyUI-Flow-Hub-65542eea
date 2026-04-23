import type {
  FolderPickerResult,
  CategoryCreateData,
  CategoryMap,
  Category,
  CheckNodesResult,
  CreateWorkflowData,
  FolderInfo,
  ListWorkflowsParams,
  ListWorkflowsResponse,
  PollInfo,
  PersonalTreeNode,
  PublishWorkflowData,
  ScanResult,
  Settings,
  ThumbnailUploadResult,
  UpdateWorkflowData,
  Workflow,
} from '../types'

const API_BASE = '/flow-hub/api'

/* ── Generic request helper ──────────────────────────── */

async function request<T>(
  method: string,
  path: string,
  body?: unknown,
  signal?: AbortSignal,
): Promise<T> {
  const opts: RequestInit = {
    method,
    headers: { 'Content-Type': 'application/json' },
    signal,
  }
  if (body !== undefined) {
    opts.body = JSON.stringify(body)
  }
  const resp = await fetch(`${API_BASE}${path}`, opts)
  let data: any
  try {
    data = await resp.json()
  } catch {
    throw new Error(`Server error (${resp.status}): non-JSON response`)
  }
  if (!resp.ok) {
    throw new Error(data.error || `Request failed (${resp.status})`)
  }
  return data as T
}

/* ── Workflows ───────────────────────────────────────── */

export async function listWorkflows(
  params?: ListWorkflowsParams,
  signal?: AbortSignal,
): Promise<ListWorkflowsResponse> {
  const qs = new URLSearchParams()
  if (params?.query) qs.set('query', params.query)
  if (params?.updated_by) qs.set('updated_by', params.updated_by)
  if (params?.tags) qs.set('tags', params.tags)
  if (params?.category) qs.set('category', params.category)
  if (params?.page) qs.set('page', String(params.page))
  if (params?.limit) qs.set('limit', String(params.limit))
  if (params?.sort_by) qs.set('sort_by', params.sort_by)
  if (params?.sort_order) qs.set('sort_order', params.sort_order)
  const q = qs.toString()
  return request<ListWorkflowsResponse>(
    'GET',
    `/workflows${q ? '?' + q : ''}`,
    undefined,
    signal,
  )
}

export async function getWorkflow(
  id: number,
  signal?: AbortSignal,
): Promise<Workflow> {
  return request<Workflow>('GET', `/workflows/${id}`, undefined, signal)
}

export async function createWorkflow(
  data: CreateWorkflowData,
): Promise<Workflow> {
  return request<Workflow>('POST', '/workflows', data)
}

export async function updateWorkflow(
  id: number,
  data: UpdateWorkflowData,
): Promise<Workflow> {
  return request<Workflow>('PUT', `/workflows/${id}`, data)
}

export async function deleteWorkflow(
  id: number,
  opts?: { deleteFile?: boolean },
): Promise<void> {
  await request<void>('DELETE', `/workflows/${id}`, {
    delete_file: opts?.deleteFile ?? false,
  })
}

/* ── Thumbnails ──────────────────────────────────────── */

export async function uploadThumbnail(
  workflowId: number,
  file: File,
): Promise<ThumbnailUploadResult> {
  const form = new FormData()
  form.append('thumbnail', file)
  const resp = await fetch(
    `${API_BASE}/workflows/${workflowId}/thumbnail`,
    { method: 'POST', body: form },
  )
  const data = await resp.json()
  if (!resp.ok)
    throw new Error(data.error || `Upload failed (${resp.status})`)
  return data as ThumbnailUploadResult
}

export async function deleteThumbnail(workflowId: number): Promise<void> {
  await request<void>('DELETE', `/workflows/${workflowId}/thumbnail`)
}

export function thumbnailUrl(filename?: string | null): string | null {
  if (!filename) return null
  return `${API_BASE}/thumbnails/${encodeURIComponent(filename)}`
}

/* ── Settings ────────────────────────────────────────── */

export async function getSettings(
  signal?: AbortSignal,
): Promise<Settings> {
  return request<Settings>('GET', '/settings', undefined, signal)
}

export async function updateSettings(data: {
  publish_workflow_folder?: string
  personal_workflow_folder?: string
  personal_bookmarks?: string[]
  default_author?: string
}): Promise<void> {
  await request<void>('PUT', '/settings', data)
}

/* ── Folder Operations ───────────────────────────────── */

export async function scanFolder(): Promise<ScanResult> {
  return request<ScanResult>('POST', '/scan')
}

export async function pickFolder(): Promise<FolderPickerResult> {
  return request<FolderPickerResult>('POST', '/pick-folder')
}

export async function checkFolder(
  path: string,
  signal?: AbortSignal,
): Promise<FolderInfo> {
  const qs = new URLSearchParams({ path })
  return request<FolderInfo>(
    'GET',
    `/check-folder?${qs}`,
    undefined,
    signal,
  )
}

/* ── Publish Current Workflow ────────────────────────── */

export async function publishCurrentWorkflow(
  data: PublishWorkflowData,
): Promise<Workflow> {
  return request<Workflow>('POST', '/workflows/publish-current', data)
}

export async function importPublishedToPersonal(
  workflowId: number,
  targetDir = '',
  overwrite = false,
): Promise<{ success: boolean; path: string }> {
  return request('POST', `/workflows/${workflowId}/import-personal`, {
    target_dir: targetDir,
    overwrite,
  })
}

export async function getPersonalTree(): Promise<{
  root: string
  tree: PersonalTreeNode[]
}> {
  return request('GET', '/personal/tree')
}

export async function getPersonalWorkflow(
  path: string,
): Promise<Workflow> {
  const qs = new URLSearchParams({ path })
  return request('GET', `/personal/workflow?${qs}`)
}

export async function createPersonalFolder(
  parentPath: string,
  name: string,
): Promise<{ success: boolean; path: string }> {
  return request('POST', '/personal/mkdir', {
    parent_path: parentPath,
    name,
  })
}

export async function saveCurrentToPersonal(
  name: string,
  workflowJson: Record<string, unknown>,
  targetDir = '',
  overwrite = false,
): Promise<{ success: boolean; path: string; exists?: boolean }> {
  return request('POST', '/personal/save-current', {
    name,
    workflow_json: workflowJson,
    target_dir: targetDir,
    overwrite,
  })
}

export async function movePersonalPath(
  sourcePath: string,
  targetDir: string,
): Promise<{ success: boolean; path: string }> {
  return request('POST', '/personal/move', {
    source_path: sourcePath,
    target_dir: targetDir,
  })
}

export async function renamePersonalPath(
  sourcePath: string,
  newName: string,
): Promise<{ success: boolean; path: string }> {
  return request('POST', '/personal/rename', {
    source_path: sourcePath,
    new_name: newName,
  })
}

export async function deletePersonalPath(
  path: string,
): Promise<{ success: boolean; path: string }> {
  return request('POST', '/personal/remove', { path })
}

/* ── Polling ─────────────────────────────────────────── */

export async function poll(signal?: AbortSignal): Promise<PollInfo> {
  return request<PollInfo>('GET', '/poll', undefined, signal)
}

/* ── Categories ──────────────────────────────────────── */

export async function listCategories(
  signal?: AbortSignal,
): Promise<CategoryMap> {
  return request<CategoryMap>('GET', '/categories', undefined, signal)
}

export async function createCategory(
  data: CategoryCreateData,
): Promise<Category> {
  return request<Category>('POST', '/categories', data)
}

export async function deleteCategory(id: number): Promise<void> {
  await request<void>('DELETE', `/categories/${id}`)
}

/* ── Tags ────────────────────────────────────────────── */

export async function listTags(signal?: AbortSignal): Promise<string[]> {
  return request<string[]>('GET', '/tags', undefined, signal)
}

/* ── Node Check ──────────────────────────────────────── */

export async function checkNodes(
  nodeTypes: string[],
): Promise<CheckNodesResult> {
  return request<CheckNodesResult>('POST', '/check-nodes', {
    node_types: nodeTypes,
  })
}

/* ── Duplicate Check ─────────────────────────────────── */

export async function checkDuplicate(
  category: string,
  filename: string,
): Promise<Workflow | null> {
  const qs = new URLSearchParams({
    category: category || '',
    filename,
  })
  const result = await request<any>(
    'GET',
    `/check-duplicate?${qs}`,
  )
  return result.duplicate === false ? null : (result as Workflow)
}
