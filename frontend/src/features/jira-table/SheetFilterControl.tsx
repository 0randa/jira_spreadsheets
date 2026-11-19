// Atlaskit and React: the From Jira sheet filter and its replace confirmation
import Button from '@atlaskit/button/default/button'
import ModalDialog, { ModalBody, ModalFooter, ModalHeader, ModalTitle } from '@atlaskit/modal-dialog'
import { useState } from 'react'
import { errorMessage } from '@/utils'
import type { EditorMode } from '../../../../shared/api'
import { CellQueryDialog } from '@/features/jira-query/CellQueryDialog'
import { EMPTY_FILTER } from '@/features/jira-query/fields'
import { buildFilterJql } from '@/features/jira-query/jql'
import { hasCustomValues } from './table'
import type { TableSnapshot, TableState } from './tableState'
import { CONFIRM_NEEDED } from './tableState'

/** The filter control's props. */
type Props = {
  table: TableState
  snapshot: TableSnapshot
}

/** A filter waiting on the confirm modal, because applying it would clear custom values. */
type Replacement = { jql: string; editorMode: EditorMode }

/**
 * The toolbar's Filter for a From Jira sheet. No Metric: the filter picks the whole issue set.
 *
 * @param props the table state and its latest snapshot
 * @returns the filter button and popup, with the replace confirm
 */
export function SheetFilterControl({ table, snapshot }: Props) {
  const [filter, setFilter] = useState(EMPTY_FILTER)
  // the JQL box starts from the sheet's saved Raw filter
  const [jql, setJql] = useState(snapshot.editorMode === 'raw' ? snapshot.jql : '')
  const [replacement, setReplacement] = useState<Replacement | null>(null)
  // the error from a failed replace, shown inside the confirm modal
  const [replaceError, setReplaceError] = useState('')
  const busy = Boolean(snapshot.busy)

  // ask first when the new filter would clear custom values; the backend checks again
  const submit = async (jql: string, editorMode: EditorMode, confirmed = false) => {
    setReplaceError('')
    if (!confirmed && jql !== snapshot.jql && hasCustomValues(snapshot.rows)) {
      setReplacement({ jql, editorMode })
      return
    }
    try {
      await table.setFilter(jql, editorMode, confirmed)
      setReplacement(null)
    } catch (error) {
      if (error instanceof Error && error.message.startsWith(CONFIRM_NEEDED)) setReplacement({ jql, editorMode })
      else throw error
    }
  }

  return (
    <>
      <CellQueryDialog value={filter} onChange={setFilter} showMetric={false}
        jql={jql} onJqlChange={setJql}
        isApplying={snapshot.busy === 'filter'}
        onApply={() => submit(buildFilterJql(filter), 'basic')}
        onRunJql={jql => submit(jql, 'raw')} />

      {replacement && (
        <ModalDialog width="small" onClose={() => { if (!busy) setReplacement(null) }} shouldCloseOnOverlayClick={false}>
          <ModalHeader><ModalTitle appearance="warning">Replace the filter?</ModalTitle></ModalHeader>
          <ModalBody>
            <p>Changing the filter clears every value in the custom columns. The columns themselves stay.</p>
            {replaceError && <p role="alert">{replaceError}</p>}
          </ModalBody>
          <ModalFooter>
            <Button appearance="subtle" isDisabled={busy} onClick={() => setReplacement(null)}>Cancel</Button>
            <Button appearance="warning" isDisabled={busy}
              onClick={() => {
                void submit(replacement.jql, replacement.editorMode, true)
                  .catch(error => setReplaceError(errorMessage(error)))
              }}>
              {busy ? 'Replacing…' : 'Clear values and replace'}
            </Button>
          </ModalFooter>
        </ModalDialog>
      )}
    </>
  )
}
