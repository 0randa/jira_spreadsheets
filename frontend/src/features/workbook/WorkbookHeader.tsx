import type { ReactNode } from 'react'
import { useId, useState } from 'react'
import Button from '@atlaskit/button/default/button'
import IconButton from '@atlaskit/button/icon/button'
import { Popup } from '@atlaskit/popup/compositional/popup'
import { PopupTrigger } from '@atlaskit/popup/compositional/popup-trigger'
import { PopupContent } from '@atlaskit/popup/compositional/popup-content'
import type { ExportFormat } from '@/features/import-export/exportSheet'
import { DownloadIcon, RefreshIcon } from './icons'
import { lastUpdatedLabel } from './updateNotice'
import type { SheetVisit } from './updateNotice'
import styles from './WorkbookShell.module.css'

/** Props for the workbook header. */
type Props = {
  // shown beside the title, e.g. a capacity sheet's sprint
  label?: ReactNode
  status?: ReactNode
  hasWorksheet: boolean
  isRefreshing: boolean
  onRefresh: () => void
  onExport: (format: ExportFormat) => void
  isDisabled?: boolean
  refreshMessage?: string
  refreshFailed?: boolean
  // the open sheet's times from its first load, null before it loads
  visit?: SheetVisit | null
}

/**
 * The download button with its CSV / PDF popup.
 *
 * @param onExport - called with the chosen format
 * @param isDisabled - greys out the button
 * @returns the export button and popup
 */
function ExportMenu({ onExport, isDisabled }: { onExport: (format: ExportFormat) => void; isDisabled: boolean }) {
  const [isOpen, setIsOpen] = useState(false)
  const titleId = useId()
  const choose = (format: ExportFormat) => {
    setIsOpen(false)
    onExport(format)
  }
  return (
    <Popup isOpen={isOpen} role="dialog">
      <PopupTrigger>
        {(triggerProps) => (
          <IconButton {...triggerProps} appearance="default" icon={DownloadIcon} label="Export"
            isDisabled={isDisabled} isSelected={isOpen} onClick={() => setIsOpen(!isOpen)} />
        )}
      </PopupTrigger>
      {isOpen && <PopupContent onClose={() => setIsOpen(false)} placement="bottom-end"
        role="dialog" titleId={titleId}>
        {() => (
          <div id={titleId} className={styles.exportMenu} aria-label="Export worksheet">
            <Button appearance="subtle" onClick={() => choose('csv')}>Export as CSV</Button>
            <Button appearance="subtle" onClick={() => choose('pdf')}>Export as PDF</Button>
          </div>
        )}
      </PopupContent>}
    </Popup>
  )
}

/**
 * The top bar: title, label, status, refresh button and export menu.
 *
 * @param props - see Props
 * @returns the header element
 */
export function WorkbookHeader({
  label,
  status,
  hasWorksheet,
  isRefreshing,
  onRefresh,
  onExport,
  isDisabled = false,
  refreshMessage = '',
  refreshFailed = false,
  visit = null,
}: Props) {
  const lastUpdated = lastUpdatedLabel(visit?.lastSyncedAt)

  return (
    <header className={styles.header}>
      <div className={styles.headerSummary}>
        <div className={styles.title}>
          <img
            className={styles.logo}
            src={`${import.meta.env.BASE_URL}logo.webp`}
            alt=""
            width={32}
            height={32}
          />
          <h2 className={styles.heading}>Spreadsheets</h2>
        </div>
        {label}
        {status && (
          <div className={styles.headerStatus}>{status}</div>
        )}
      </div>

      {hasWorksheet && (
        <div className={styles.headerActions}>
          <div className={styles.syncStatus}>
            {refreshMessage && (
              <span
                role={refreshFailed ? 'alert' : 'status'}
                className={`${styles.refreshMessage} ${
                  refreshFailed ? styles.refreshMessageError : ''
                }`}
              >
                {refreshMessage}
              </span>
            )}
            {lastUpdated && <span className={styles.refreshMessage}>{lastUpdated}</span>}
          </div>

          <Button
            appearance="default"
            aria-label="Refresh"
            iconBefore={RefreshIcon}
            isDisabled={isRefreshing || isDisabled}
            onClick={onRefresh}
          >
            <span>
              {isRefreshing ? 'Refreshing...' : 'Refresh Jira data'}
            </span>
          </Button>

          <ExportMenu onExport={onExport} isDisabled={isDisabled} />
        </div>
      )}
    </header>
  )
}
