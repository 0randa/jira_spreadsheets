// React: mount the application with development checks enabled
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { setBooleanFeatureFlagResolver } from '@atlaskit/platform-feature-flags'

// The ADS reset must precede application and Handsontable styles.
import '@atlaskit/css-reset'
import '@/styles/global.css'

// Application UI: the root component rendered into the page
import App from '@/app/App'
import { enableHostTheme } from '@/api/bridge'

// Use Atlaskit's React 18 portal lifecycle fix while retaining StrictMode checks.
setBooleanFeatureFlagResolver(flag => flag === 'platform_design_system_team_portal_logic_r18_fix')

/**
 * Starts the app.
 * enables Jira theming first, then mounts React. a theming failure shows a
 * warning banner but the spreadsheet still loads
 */
async function start() {
  let themeFailed = false
  try {
    await enableHostTheme(import.meta.env.DEV && window.parent === window)
  } catch (error) {
    themeFailed = true
    console.error('Unable to initialise Jira theming.', error)
  }

  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      {themeFailed && (
        <div role="alert" className="themeWarning">
          Jira appearance settings could not be loaded. You can still use the spreadsheet.
          Reload the page to try again.
        </div>
      )}
      <App />
    </StrictMode>,
  )
}

void start()
