import { useEffect, useRef, useState } from 'react'
import { CalendarDays, Check, FolderOpen, Loader2 } from 'lucide-react'

import * as api from '../api/workflowApi'

import './SettingsView.css'

type FieldStatus = 'idle' | 'loading' | 'saved'

function StatusSlot({ status }: { status: FieldStatus }) {
  // Keep the last non-idle icon so it stays visible during the fade-out
  // transition instead of disappearing immediately.
  const lastVisibleRef = useRef<FieldStatus>(status)
  if (status !== 'idle') lastVisibleRef.current = status
  const displayStatus = status !== 'idle' ? status : lastVisibleRef.current

  return (
    <span
      className={`wb-settings-status${status !== 'idle' ? ' visible' : ''}`}
      aria-hidden={status === 'idle'}
    >
      {displayStatus === 'loading' ? (
        <Loader2 size={14} className="wb-spin" />
      ) : (
        <Check size={14} />
      )}
    </span>
  )
}

export default function SettingsView() {
  const currentYear = new Date().getFullYear()
  const [publishFolderPath, setPublishFolderPath] = useState<string>('')
  const [personalFolderPath, setPersonalFolderPath] = useState<string>('')
  const [defaultAuthor, setDefaultAuthor] = useState<string>('')
  const [publishFolderLocked, setPublishFolderLocked] = useState(false)
  const [personalFolderLocked, setPersonalFolderLocked] = useState(false)
  const [authorLocked, setAuthorLocked] = useState(false)
  const [publishFolderStatus, setPublishFolderStatus] = useState<FieldStatus>('idle')
  const [personalFolderStatus, setPersonalFolderStatus] = useState<FieldStatus>('idle')
  const [authorStatus, setAuthorStatus] = useState<FieldStatus>('idle')
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    api
      .getSettings()
      .then((s) => {
        setPublishFolderPath(s.publish_workflow_folder || '')
        setPersonalFolderPath(s.personal_workflow_folder || 'ComfyUI/user/default/workflows')
        setDefaultAuthor(s.default_author || '')
        setPublishFolderLocked(!!s.publish_folder_locked)
        setPersonalFolderLocked(!!s.personal_folder_locked)
        setAuthorLocked(!!s.author_locked)
      })
      .catch((e) => setError(e?.message ?? 'Failed to load settings'))
  }, [])

  const flashSaved = (setter: (s: FieldStatus) => void) => {
    setter('saved')
    setTimeout(() => setter('idle'), 1200)
  }

  const persistPublishFolder = async (path: string) => {
    if (!path.trim() || publishFolderLocked) return
    setPublishFolderStatus('loading')
    setError(null)
    try {
      await api.updateSettings({ publish_workflow_folder: path.trim() })
      window.dispatchEvent(new CustomEvent('flow-hub:settings-changed'))
      flashSaved(setPublishFolderStatus)
    } catch (e: any) {
      setError(e?.message ?? 'Failed to save publish folder')
      setPublishFolderStatus('idle')
    }
  }

  const persistPersonalFolder = async (path: string) => {
    if (!path.trim() || personalFolderLocked) return
    setPersonalFolderStatus('loading')
    setError(null)
    try {
      await api.updateSettings({ personal_workflow_folder: path.trim() })
      window.dispatchEvent(new CustomEvent('flow-hub:settings-changed'))
      flashSaved(setPersonalFolderStatus)
    } catch (e: any) {
      setError(e?.message ?? 'Failed to save personal folder')
      setPersonalFolderStatus('idle')
    }
  }

  const handlePickPublishFolder = async () => {
    if (publishFolderLocked) return
    setPublishFolderStatus('loading')
    setError(null)
    try {
      const res = await api.pickFolder()
      if (res.path) {
        setPublishFolderPath(res.path)
        await api.updateSettings({ publish_workflow_folder: res.path })
        window.dispatchEvent(new CustomEvent('flow-hub:settings-changed'))
        flashSaved(setPublishFolderStatus)
      } else {
        setPublishFolderStatus('idle')
      }
    } catch (e: any) {
      setError(e?.message ?? 'Folder picker failed')
      setPublishFolderStatus('idle')
    }
  }

  const handlePickPersonalFolder = async () => {
    if (personalFolderLocked) return
    setPersonalFolderStatus('loading')
    setError(null)
    try {
      const res = await api.pickFolder()
      if (res.path) {
        setPersonalFolderPath(res.path)
        await api.updateSettings({ personal_workflow_folder: res.path })
        window.dispatchEvent(new CustomEvent('flow-hub:settings-changed'))
        flashSaved(setPersonalFolderStatus)
      } else {
        setPersonalFolderStatus('idle')
      }
    } catch (e: any) {
      setError(e?.message ?? 'Folder picker failed')
      setPersonalFolderStatus('idle')
    }
  }

  const handleAuthorBlur = async () => {
    if (authorLocked) return
    setAuthorStatus('loading')
    setError(null)
    try {
      await api.updateSettings({ default_author: defaultAuthor })
      flashSaved(setAuthorStatus)
    } catch (e: any) {
      setError(e?.message ?? 'Failed to save author')
      setAuthorStatus('idle')
    }
  }

  return (
    <div className="wb-settings">
      <div className="wb-settings-content">
        {error && <div className="wb-settings-error">{error}</div>}

        {/* Personal workspace folder */}
        <div className="wb-settings-row">
          <label className="wb-settings-label" htmlFor="wb-setting-personal-folder">
            Personal Workspace Folder
          </label>
          <div className={`wb-settings-help${personalFolderLocked ? ' wb-settings-help-locked' : ''}`}>
            {personalFolderLocked
              ? 'Set by FLOW_HUB_PERSONAL_PATH environment variable.'
              : 'Your private workflow folder. Defaults to ComfyUI/user/default/workflows.'}
          </div>
          <div className="wb-settings-input-row">
            <div className={`wb-settings-folder-field${personalFolderLocked ? ' wb-readonly' : ''}`}>
              <input
                id="wb-setting-personal-folder"
                type="text"
                className={personalFolderLocked ? 'wb-readonly' : undefined}
                value={personalFolderPath}
                placeholder="ComfyUI/user/default/workflows"
                disabled={personalFolderLocked}
                onChange={(e) => setPersonalFolderPath(e.target.value)}
                onBlur={() => void persistPersonalFolder(personalFolderPath)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') e.currentTarget.blur()
                }}
              />
              <button
                type="button"
                className="wb-settings-folder-pick"
                title={personalFolderLocked ? 'Locked by FLOW_HUB_PERSONAL_PATH' : 'Choose folder'}
                onClick={() => void handlePickPersonalFolder()}
                disabled={personalFolderLocked || personalFolderStatus === 'loading'}
              >
                <FolderOpen size={14} />
              </button>
            </div>
            <StatusSlot status={personalFolderStatus} />
          </div>
        </div>

        {/* Publish workspace folder */}
        <div className="wb-settings-row">
          <label className="wb-settings-label" htmlFor="wb-setting-publish-folder">
            Publish Workspace Folder
          </label>
          <div className={`wb-settings-help${publishFolderLocked ? ' wb-settings-help-locked' : ''}`}>
            {publishFolderLocked
              ? 'Set by FLOW_HUB_PUBLISH_PATH environment variable.'
              : 'Folder where published workflows are stored.'}
          </div>
          <div className="wb-settings-input-row">
            <div className={`wb-settings-folder-field${publishFolderLocked ? ' wb-readonly' : ''}`}>
              <input
                id="wb-setting-publish-folder"
                type="text"
                className={publishFolderLocked ? 'wb-readonly' : undefined}
                value={publishFolderPath}
                placeholder="C:\\path\\to\\publish-workflows"
                disabled={publishFolderLocked}
                onChange={(e) => setPublishFolderPath(e.target.value)}
                onBlur={() => void persistPublishFolder(publishFolderPath)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') e.currentTarget.blur()
                }}
              />
              <button
                type="button"
                className="wb-settings-folder-pick"
                title={publishFolderLocked ? 'Locked by FLOW_HUB_PUBLISH_PATH' : 'Choose folder'}
                onClick={() => void handlePickPublishFolder()}
                disabled={publishFolderLocked || publishFolderStatus === 'loading'}
              >
                <FolderOpen size={14} />
              </button>
            </div>
            <StatusSlot status={publishFolderStatus} />
          </div>
        </div>

        <div className="wb-settings-row">
          <label className="wb-settings-label" htmlFor="wb-setting-author">
            Default Author
          </label>
          <div className={`wb-settings-help${authorLocked ? ' wb-settings-help-locked' : ''}`}>
            {authorLocked
              ? 'Set by FLOW_HUB_AUTHOR environment variable.'
              : 'Default author name pre-filled when publishing to the hub.'}
          </div>
          <div className="wb-settings-input-row">
            <input
              id="wb-setting-author"
              type="text"
              className={authorLocked ? 'wb-readonly' : undefined}
              value={defaultAuthor}
              placeholder="Your name"
              disabled={authorLocked}
              onChange={(e) => setDefaultAuthor(e.target.value)}
              onBlur={() => void handleAuthorBlur()}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.currentTarget.blur()
                }
              }}
            />
            <StatusSlot status={authorStatus} />
          </div>
        </div>
      </div>

      <div className="wb-settings-footer">
        <a
          className="wb-settings-footer-link"
          href={__APP_AUTHOR_URL__}
          target="_blank"
          rel="noopener noreferrer"
          title="Open GitHub repository"
        >
          ComfyUI-Flow-Hub v{__APP_VERSION__}
        </a>
        <span className="wb-settings-footer-meta">
          <CalendarDays size={12} />
          <span>
            {currentYear} {__APP_AUTHOR_NAME__}
          </span>
        </span>
      </div>
    </div>
  )
}
