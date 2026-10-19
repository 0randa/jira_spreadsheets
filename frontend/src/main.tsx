// React: mount the application with development checks enabled
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'

// Global styles: load page defaults before component styles
import '@/styles/global.css'

// Application UI: the root component rendered into the page
import App from '@/app/App'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
