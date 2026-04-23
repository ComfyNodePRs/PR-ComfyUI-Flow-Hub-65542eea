import { useCallback, useEffect, useRef, useState } from 'react'
import { RefreshCw, Settings as SettingsIcon } from 'lucide-react'
import pkg from '../package.json'

import PublishedView from './components/PublishedView'
import PersonalWorkspaceView from './components/PersonalWorkspaceView'
import PublishWorkflow from './components/SaveWorkflow'
import SettingsView from './components/SettingsView'
import SetupPrompt from './components/SetupPrompt'
import WorkflowDetail from './components/WorkflowDetail'
import { useAppContext } from './contexts/AppContext'
import { DialogStackProvider } from './contexts/DialogStackContext'
import * as api from './api/workflowApi'

import './App.css'

export default function App() {
  const {
    currentView,
    selectedWorkflowId,
    showPublished,
    showDetail,
    showPublish,
    showSettings,
    showPersonal,
    loadWorkflow,
    triggerRefresh,
    hasChanges,
  } = useAppContext()

  const [personalConfigured, setPersonalConfigured] = useState(true)
  const [publishConfigured, setPublishConfigured] = useState(false)
  const [refreshSpinning, setRefreshSpinning] = useState(false)

  // Tabs: Personal (incl. publish form) vs Published (list + detail)
  const isPersonalTab = currentView === 'personal' || currentView === 'publish'
  const isPublishedTab =
    currentView === 'published' || currentView === 'detail'

  const lastTabRef = useRef<'personal' | 'published'>(
    isPublishedTab ? 'published' : 'personal',
  )
  if (isPersonalTab) lastTabRef.current = 'personal'
  else if (isPublishedTab) lastTabRef.current = 'published'

  const prevViewRef = useRef(currentView)
  const skipIndicatorSlide =
    prevViewRef.current === 'settings' && currentView !== 'settings'
  useEffect(() => {
    prevViewRef.current = currentView
  }, [currentView])

  const handleRefreshClick = useCallback(() => {
    triggerRefresh()
    setRefreshSpinning(false)
    requestAnimationFrame(() => setRefreshSpinning(true))
  }, [triggerRefresh])

  const refreshSettings = useCallback(() => {
    return api
      .getSettings()
      .then((s) => {
        setPersonalConfigured(s.personal_configured ?? true)
        setPublishConfigured(s.publish_configured ?? s.configured)
      })
      .catch(() => {
        setPersonalConfigured(true)
        setPublishConfigured(false)
      })
  }, [])

  useEffect(() => {
    void refreshSettings()
  }, [refreshSettings])

  useEffect(() => {
    const onFocus = () => void refreshSettings()
    const onSettingsChanged = () => void refreshSettings()
    window.addEventListener('focus', onFocus)
    window.addEventListener('flow-hub:settings-changed', onSettingsChanged)
    return () => {
      window.removeEventListener('focus', onFocus)
      window.removeEventListener('flow-hub:settings-changed', onSettingsChanged)
    }
  }, [refreshSettings])

  const handleConfigured = useCallback(() => {
    void refreshSettings()
  }, [refreshSettings])

  const neitherConfigured = !personalConfigured && !publishConfigured

  return (
    <DialogStackProvider>
      <div className="wb-inline">
        <div className="wb-header">
          <div className="wb-brand">
            <span className="wb-brand-name">FlowHub</span>
            <span className="wb-brand-version">v{pkg.version}</span>
          </div>
          <div className="wb-tabs">
            <div
              className={`wb-tab-indicator wb-tab-indicator-${lastTabRef.current}${skipIndicatorSlide ? ' wb-no-slide' : ''}`}
              style={{
                transform:
                  lastTabRef.current === 'published'
                    ? 'translateX(100%)'
                    : 'translateX(0)',
                opacity: currentView === 'settings' ? 0 : 1,
              }}
            />
            <button
              className={`wb-tab${isPersonalTab ? ' active' : ''}`}
              onClick={showPersonal}
            >
              Personal
            </button>
            <button
              className={`wb-tab${isPublishedTab ? ' active' : ''}`}
              onClick={showPublished}
            >
              Published
            </button>
          </div>
          <button
            className={`wb-btn wb-icon-btn wb-refresh-btn${hasChanges ? ' wb-has-changes' : ''}${refreshSpinning ? ' wb-spinning' : ''}`}
            title={
              currentView === 'publish'
                ? 'Reset form to current workflow'
                : hasChanges
                  ? 'New changes detected — click to refresh'
                  : 'Refresh list'
            }
            onClick={handleRefreshClick}
            onAnimationEnd={(e) => {
              if (e.animationName === 'wb-refresh-rotate') setRefreshSpinning(false)
            }}
          >
            <RefreshCw size={18} />
          </button>
          <button
            className={`wb-btn wb-icon-btn${currentView === 'settings' ? ' active' : ''}`}
            title="Settings"
            onClick={showSettings}
          >
            <SettingsIcon size={18} />
          </button>
        </div>
        <div className="wb-body">
          {currentView === 'settings' ? (
            <SettingsView />
          ) : neitherConfigured ? (
            <SetupPrompt onConfigured={handleConfigured} />
          ) : currentView === 'detail' && selectedWorkflowId != null ? (
            <WorkflowDetail
              workflowId={selectedWorkflowId}
              onBack={showPublished}
            />
          ) : currentView === 'publish' ? (
            <PublishWorkflow onPublished={showPersonal} onBack={showPersonal} />
          ) : currentView === 'personal' ? (
            <PersonalWorkspaceView
              onLoadWorkflow={loadWorkflow}
              onPublish={showPublish}
            />
          ) : currentView === 'published' && !publishConfigured ? (
            <SetupPrompt onConfigured={handleConfigured} />
          ) : (
            <PublishedView
              onSelectWorkflow={showDetail}
              onLoadWorkflow={loadWorkflow}
            />
          )}
        </div>
      </div>
    </DialogStackProvider>
  )
}
