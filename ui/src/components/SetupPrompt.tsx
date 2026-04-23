import { useState } from 'react'
import { FolderOpen, FolderSearch, Loader2 } from 'lucide-react'

import * as api from '../api/workflowApi'

import './SetupPrompt.css'

interface SetupPromptProps {
  onConfigured: () => void
}

export default function SetupPrompt({ onConfigured }: SetupPromptProps) {
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const handlePickFolder = async () => {
    setLoading(true)
    setError(null)
    try {
      const result = await api.pickFolder()
      if (result.path) {
        await api.updateSettings({ publish_workflow_folder: result.path })
        await api.scanFolder()
        onConfigured()
      }
    } catch (err: any) {
      setError(err?.message ?? 'Failed to set folder')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="wb-setup">
      <FolderSearch size={48} strokeWidth={1.5} />
      <h2>Publish Folder Not Configured</h2>
      <p>
        Select a publish folder where workflows will be stored.
      </p>
      {error && <p className="wb-setup-error">{error}</p>}
      <button
        className="wb-btn wb-btn-primary wb-setup-btn"
        onClick={() => void handlePickFolder()}
        disabled={loading}
      >
        {loading ? (
          <Loader2 size={16} className="wb-spin" />
        ) : (
          <FolderOpen size={16} />
        )}
        {loading ? 'Selecting…' : 'Browse Folder'}
      </button>
    </div>
  )
}
