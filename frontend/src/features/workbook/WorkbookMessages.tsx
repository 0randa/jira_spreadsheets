import type { ReactNode } from 'react'
import Button from '@atlaskit/button/default/button'
import type { SheetSummary } from '../../../../shared/api'
import styles from './WorkbookShell.module.css'

/**
 * Props for the header messages.
 *
 * @property listState whether the worksheet list is loading, loaded or failed
 * @property listError why the list failed to load
 * @property onRetryList loads the list again
 * @property sheetStatus the open sheet's load, save and filter status
 * @property createError why the last create failed, '' when it didn't
 * @property needsReconcile a create may have half-happened, so the list must be reloaded
 * @property onReconcile reloads the list after a half-done create
 * @property creating a worksheet is being created
 * @property mutating a rename or delete is running
 * @property deletionErrors why a delete failed, by worksheet id
 * @property sheets the worksheet list, for naming failed deletes
 * @property onRetryDelete opens the delete dialog again for a worksheet
 * @property exportError why the last export failed, '' when it didn't
 * @property onDismissExportError hides the export error
 * @property formatError why the last formatting or Sum failed, '' when it didn't
 * @property onDismissFormatError hides the format error
 */
type Props = {
  listState: 'loading' | 'ready' | 'error'
  listError: string
  onRetryList: () => void
  sheetStatus: ReactNode
  createError: string
  needsReconcile: boolean
  onReconcile: () => void
  creating: boolean
  mutating: boolean
  deletionErrors: Record<string, string>
  sheets: SheetSummary[]
  onRetryDelete: (id: string) => void
  exportError: string
  onDismissExportError: () => void
  formatError: string
  onDismissFormatError: () => void
}

/**
 * The status and error lines under the header title.
 * each line only shows while its state is set
 *
 * @param props see Props
 * @returns the messages, in a fixed order
 */
export function WorkbookMessages({
  listState,
  listError,
  onRetryList,
  sheetStatus,
  createError,
  needsReconcile,
  onReconcile,
  creating,
  mutating,
  deletionErrors,
  sheets,
  onRetryDelete,
  exportError,
  onDismissExportError,
  formatError,
  onDismissFormatError,
}: Props) {
  return (
    <>
      {listState === 'loading' && <div className={styles.sheetMessage} role="status">Loading worksheets…</div>}
      {listState === 'error' && (
        <div className={styles.sheetMessage} role="alert">
          Couldn't load worksheets: {listError}
          <Button appearance="subtle" onClick={onRetryList}>Retry</Button>
        </div>
      )}
      {sheetStatus}
      {createError && (
        <div className={styles.sheetMessage} role="alert">
          {createError}
          {needsReconcile && (
            <Button appearance="subtle" isDisabled={creating || mutating} onClick={onReconcile}>
              Reload worksheet list
            </Button>
          )}
        </div>
      )}
      {Object.entries(deletionErrors).map(([id, error]) => (
        <div key={id} role="alert" className={styles.sheetMessage}>
          {sheets.find(item => item.id === id)?.name}: {error}
          <Button appearance="subtle" isDisabled={mutating} onClick={() => onRetryDelete(id)}>Retry deletion</Button>
        </div>
      ))}
      {exportError && (
        <div className={`${styles.sheetMessage} ${styles.error}`} role="alert">
          {exportError}
          <Button appearance="subtle" onClick={onDismissExportError}>Dismiss</Button>
        </div>
      )}
      {formatError && (
        <div className={`${styles.sheetMessage} ${styles.error}`} role="alert">
          {formatError}
          <Button appearance="subtle" onClick={onDismissFormatError}>Dismiss</Button>
        </div>
      )}
      {creating && <div className={styles.sheetMessage} role="status">Updating worksheet list…</div>}
    </>
  )
}
