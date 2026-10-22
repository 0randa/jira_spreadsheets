import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { setBooleanFeatureFlagResolver } from '@atlaskit/platform-feature-flags'
import '@atlaskit/css-reset'
import '@/styles/global.css'
import { WorkbookShell } from '@/features/workbook/WorkbookShell'
import PreviewWorkbook from '@/features/workbook/PreviewWorkbook'

// Match application startup, including the installed React 18 portal fix.
setBooleanFeatureFlagResolver(flag => flag === 'platform_design_system_team_portal_logic_r18_fix')
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {new URLSearchParams(location.search).has('preview') ? <PreviewWorkbook /> : <WorkbookShell />}
  </StrictMode>,
)
