import { ComfyApp } from '@comfyorg/comfyui-frontend-types'
import React, { Suspense } from 'react'
import ReactDOM from 'react-dom/client'

import { AppProvider } from './contexts/AppContext'

import './index.css'

declare global {
  interface Window {
    app?: ComfyApp
  }
}

const App = React.lazy(() => import('./App'))

function waitForInit(): Promise<void> {
  return new Promise((resolve) => {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', checkApp)
    } else {
      checkApp()
    }

    function checkApp() {
      if (window.app) {
        resolve()
      } else {
        const interval = setInterval(() => {
          if (window.app) {
            clearInterval(interval)
            resolve()
          }
        }, 50)

        setTimeout(() => {
          clearInterval(interval)
          console.error('[ComfyUI-Flow-Hub] Timeout waiting for app')
          resolve()
        }, 5000)
      }
    }
  })
}

function renderApp(container: HTMLElement) {
  const root = ReactDOM.createRoot(container)
  root.render(
    <React.StrictMode>
      <Suspense fallback={<div className="wb-loading">Loading...</div>}>
        <AppProvider>
          <App />
        </AppProvider>
      </Suspense>
    </React.StrictMode>,
  )
}

function installCanvasDropHandler() {
  const API_BASE = '/flow-hub/api'

  async function loadWorkflowById(id: number) {
    const resp = await fetch(`${API_BASE}/workflows/${id}`)
    if (!resp.ok) return
    const wf = await resp.json()
    let data = wf.workflow_json
    if (typeof data === 'string') data = JSON.parse(data)
    const name = wf.name || wf.filename?.replace(/\.json$/i, '') || ''
    await window.app?.loadGraphData(data, true, true, name || null)
  }

  async function loadPersonalWorkflow(path: string) {
    const qs = new URLSearchParams({ path })
    const resp = await fetch(`${API_BASE}/personal/workflow?${qs}`)
    if (!resp.ok) return
    const wf = await resp.json()
    let data = wf.workflow_json
    if (typeof data === 'string') data = JSON.parse(data)
    const name = wf.name || wf.filename?.replace(/\.json$/i, '') || ''
    await window.app?.loadGraphData(data, true, true, name || null)
  }

  function isInsideSidebarPanel(el: HTMLElement): boolean {
    const root = document.getElementById('comfyui-flow-hub-root')
    if (!root) return false
    if (root.contains(el)) return true
    // Also check if the element is inside the sidebar panel wrapper (parent of our root)
    const panel = root.parentElement
    if (panel && panel.contains(el)) return true
    return false
  }

  document.addEventListener('dragover', (e) => {
    const dt = e.dataTransfer
    if (!dt) return
    if (dt.types.includes('application/wb-workflow-id') || dt.types.includes('application/wb-workflow-load')) {
      const target = e.target as HTMLElement
      if (isInsideSidebarPanel(target)) return
      e.preventDefault()
      dt.dropEffect = 'copy'
    }
  })

  document.addEventListener('drop', (e) => {
    const dt = e.dataTransfer
    if (!dt) return
    const target = e.target as HTMLElement
    if (isInsideSidebarPanel(target)) return

    const workflowId = dt.getData('application/wb-workflow-id')
    const personalPath = dt.getData('application/wb-workflow-load')

    if (workflowId) {
      e.preventDefault()
      e.stopPropagation()
      void loadWorkflowById(Number(workflowId))
    } else if (personalPath) {
      e.preventDefault()
      e.stopPropagation()
      void loadPersonalWorkflow(personalPath)
    }
  })
}

async function initializeExtension(): Promise<void> {
  try {
    await waitForInit()

    if (!window.app) {
      console.error('[ComfyUI-Flow-Hub] ComfyUI app not available')
      return
    }

    // Guard against duplicate registration if this script is loaded more than
    // once (e.g. via both WEB_DIRECTORY and EXTENSION_WEB_DIRS).
    const w = window as unknown as { __flowHubRegistered?: boolean }
    if (w.__flowHubRegistered) {
      console.log('[ComfyUI-Flow-Hub] Already registered, skipping.')
      return
    }
    w.__flowHubRegistered = true

    // --- Sidebar Tab ---
    window.app.extensionManager.registerSidebarTab({
      id: 'flow-hub',
      icon: 'pi pi-folder-open',
      title: 'FlowHub',
      tooltip: 'FlowHub — personal workspace and published workflows',
      type: 'custom' as const,
      render: (element: HTMLElement) => {
        const container = document.createElement('div')
        container.id = 'comfyui-flow-hub-root'
        container.style.height = '100%'
        element.appendChild(container)
        renderApp(container)
      },
    })

    installCanvasDropHandler()
    console.log('[ComfyUI-Flow-Hub] Extension registered.')
  } catch (err) {
    console.error('[ComfyUI-Flow-Hub] Failed to initialize:', err)
  }
}

void initializeExtension()
