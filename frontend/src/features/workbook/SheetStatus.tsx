// Atlaskit: Jira-style retry buttons
import Button from '@atlaskit/button/default/button'

// Frontend hook types: derive loading and save-status props
import type { useSheet } from '@/features/grid/useSheet'

// Local styles: status messages and error colours
import styles from './WorkbookShell.module.css'

type Props = Pick<ReturnType<typeof useSheet>, 'load' | 'saveError' | 'retryLoad' | 'retrySave'> & {
  refreshMessage: string
  filterLoading: boolean
  filterError: string | null
}

export function SheetStatus({
  load, saveError, retryLoad, retrySave, refreshMessage, filterLoading, filterError,
}: Props) {
  return (
    <>
      {refreshMessage && <div role="status" className={styles.status}>{refreshMessage}</div>}
      {filterLoading && <div role="status" className={styles.status}>Running filter…</div>}
      {filterError && (
        <div role="alert" className={`${styles.status} ${styles.error}`}>
          Couldn't apply filter: {filterError}
        </div>
      )}
      {saveError && (
        <div role="alert" className={`${styles.sheetMessage} ${styles.error}`}>
          Couldn't save some changes: {saveError}
          <Button appearance="subtle" spacing="compact" onClick={retrySave}>Retry</Button>
        </div>
      )}
      {load.state === 'loading' && <div className={styles.sheetMessage}>Loading sheet…</div>}
      {load.state === 'error' && (
        <div role="alert" className={styles.sheetMessage}>
          Couldn't load the sheet: {load.message}
          <Button appearance="subtle" spacing="compact" onClick={retryLoad}>Retry</Button>
        </div>
      )}
    </>
  )
}
