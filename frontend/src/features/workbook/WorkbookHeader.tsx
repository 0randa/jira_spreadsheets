import type { ReactNode } from 'react'
import Button from '@atlaskit/button/default/button'
import IconButton from '@atlaskit/button/icon/button'
import { DownloadIcon, RefreshIcon } from './icons'
import styles from './WorkbookShell.module.css'

type Props = {
  status?: ReactNode
  hasWorksheet: boolean
  isRefreshing: boolean
  onRefresh: () => void
  isDisabled?: boolean
  refreshUnavailableReason?: string
}

export function WorkbookHeader({ status, hasWorksheet, isRefreshing, onRefresh, isDisabled = false, refreshUnavailableReason }: Props) {
  return (
    <header className={styles.header}>
      <div className={styles.headerSummary}>
        <div className={styles.title}>
          <img className={styles.logo} src={`${import.meta.env.BASE_URL}logo.webp`} alt="" width={32} height={32} />
          <h2 className={styles.heading}>Spreadsheets</h2>
        </div>
        {status && <div className={styles.headerStatus}>{status}</div>}
      </div>
      {hasWorksheet && (
        <div className={styles.headerActions}>
          <Button appearance="default" aria-label="Refresh" iconBefore={RefreshIcon}
            isDisabled={isRefreshing || isDisabled || Boolean(refreshUnavailableReason)}
            onClick={onRefresh} title={refreshUnavailableReason}>
            <span>
              {isRefreshing ? 'Refreshing...' : 'Refresh Jira data'}
            </span>
          </Button>
          <IconButton appearance="default" icon={DownloadIcon} label="Export" />
        </div>
      )}
    </header>
  )
}
