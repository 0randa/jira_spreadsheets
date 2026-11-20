// Atlaskit: Jira-style retry buttons
import Button from '@atlaskit/button/default/button'

// Frontend hook types: derive loading and save-status props
import type { useSheet } from '@/features/grid/useSheet'

// Local styles: status messages and error colours
import styles from './WorkbookShell.module.css'

/** Props for the status lines: the sheet's load state and save state, plus filter state. */
type Props = Pick<ReturnType<typeof useSheet>, 'load' | 'saveStatus' | 'retryLoad' | 'retrySave'> & {
  hasDraft: boolean
  filterLoading: boolean
  filterError: string | null
}

/**
 * The status lines above the grid: loading, load errors, filter progress and
 * the save state.
 *
 * @param props see Props
 * @returns the status messages, with retry buttons where a retry makes sense
 */
export function SheetStatus({
  load,
  saveStatus,
  hasDraft,
  retryLoad,
  retrySave,
  filterLoading,
  filterError,
}: Props) {
  // the save line: saving, then failed, then unsaved, else saved
  let saveText = 'All changes saved'
  if (saveStatus.saving) {
    saveText = 'Saving changes…'
  } else if (saveStatus.error) {
    saveText = 'Changes not saved'
  } else if (hasDraft || saveStatus.unsaved) {
    saveText = 'Unsaved changes'
  }
  return (
    <>
      {filterLoading && (
        <div role="status" className={styles.status}>
          Running filter…
        </div>
      )}

      {filterError && (
        <div role="alert" className={`${styles.status} ${styles.error}`}>
          Couldn't apply filter: {filterError}
        </div>
      )}

      {(load.state === 'ready' || load.state === 'capacity-ready') && (
        <div role="status" className={styles.status}>
          {saveText}
        </div>
      )}

      {saveStatus.error && (
        <div role="alert" className={`${styles.sheetMessage} ${styles.error}`}>
          Couldn't save some changes: {saveStatus.error}
          {saveStatus.retryable && (
            <Button appearance="subtle" spacing="compact" onClick={retrySave}>
              Retry
            </Button>
          )}
          {!saveStatus.pending && ' Correct the rejected cell to save it.'}
        </div>
      )}

      {load.state === 'loading' && (
        <div className={styles.sheetMessage}>Loading sheet…</div>
      )}

      {load.state === 'error' && (
        <div role="alert" className={styles.sheetMessage}>
          Couldn't load the sheet: {load.message}
          <Button appearance="subtle" spacing="compact" onClick={retryLoad}>
            Retry
          </Button>
        </div>
      )}
    </>
  )
}
