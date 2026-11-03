// Atlaskit and React: the From Jira toolbar, its column and confirm dialogs
import Button from '@atlaskit/button/default/button'
import ModalDialog, { ModalBody, ModalFooter, ModalHeader, ModalTitle } from '@atlaskit/modal-dialog'
import Textfield from '@atlaskit/textfield'
import { useState } from 'react'
import type { EditorMode } from '../../../../shared/api'
import { CellQueryDialog } from '@/features/jira-query/CellQueryDialog'
import { EMPTY_FILTER } from '@/features/jira-query/fields'
import { buildFilterJql } from '@/features/jira-query/jql'
import { customColumnAt, hasCustomValues } from './table'
import type { TableSnapshot, TableState } from './tableState'
import { CONFIRM_NEEDED } from './tableState'
import styles from '@/features/toolbar/SpreadsheetToolbar.module.css'

type Props = {
  table: TableState
  snapshot: TableSnapshot
  selectedColumn: number | null
}

type ColumnDialog = { kind: 'add' } | { kind: 'rename' | 'delete'; id: string; name: string }
type Replacement = { jql: string; editorMode: EditorMode }

/** Sheet-level filter and custom-column controls. No Metric: the filter picks the whole issue set. */
export function JiraTableToolbar({ table, snapshot, selectedColumn }: Props) {
  const [filter, setFilter] = useState(EMPTY_FILTER)
  const [dialog, setDialog] = useState<ColumnDialog | null>(null)
  const [name, setName] = useState('')
  const [dialogError, setDialogError] = useState('')
  const [replacement, setReplacement] = useState<Replacement | null>(null)
  const selected = selectedColumn === null ? null : customColumnAt(snapshot.customColumns, selectedColumn)
  const busy = Boolean(snapshot.busy)

  // ask first when the new filter would clear custom values; the backend checks again
  const submit = async (jql: string, editorMode: EditorMode, confirmed = false) => {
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
  const openColumnDialog = (next: ColumnDialog) => {
    setName(next.kind === 'add' ? '' : next.name)
    setDialogError('')
    setDialog(next)
  }
  const saveColumn = async () => {
    if (!dialog) return
    try {
      if (dialog.kind === 'add') await table.addColumn(name.trim())
      else if (dialog.kind === 'rename') await table.renameColumn(dialog.id, name.trim())
      else await table.deleteColumn(dialog.id)
      setDialog(null)
    } catch (error) {
      setDialogError(error instanceof Error ? error.message : String(error))
    }
  }

  return (
    <div className={styles.navbar}>
      <CellQueryDialog value={filter} onChange={setFilter} showMetric={false}
        initialJql={snapshot.editorMode === 'raw' ? snapshot.jql : ''}
        isApplying={snapshot.busy === 'filter'}
        onApply={() => { void submit(buildFilterJql(filter), 'basic').catch(() => {}) }}
        onRunJql={jql => submit(jql, 'raw')} />
      <span role="status">
        {snapshot.rows.length} work item{snapshot.rows.length === 1 ? '' : 's'}
        {snapshot.jql ? ` matching ${snapshot.jql}` : ' in this project'}
      </span>
      <Button appearance="subtle" isDisabled={busy} onClick={() => openColumnDialog({ kind: 'add' })}>Add column</Button>
      <Button appearance="subtle" isDisabled={busy || !selected}
        onClick={() => selected && openColumnDialog({ kind: 'rename', ...selected })}>Rename column</Button>
      <Button appearance="subtle" isDisabled={busy || !selected}
        onClick={() => selected && openColumnDialog({ kind: 'delete', ...selected })}>Delete column</Button>

      {dialog && (
        <ModalDialog width="small" onClose={() => { if (!busy) setDialog(null) }} shouldCloseOnOverlayClick={false}>
          <ModalHeader>
            <ModalTitle appearance={dialog.kind === 'delete' ? 'danger' : undefined}>
              {dialog.kind === 'add' ? 'Add column' : dialog.kind === 'rename' ? 'Rename column' : `Delete ${dialog.name}?`}
            </ModalTitle>
          </ModalHeader>
          <ModalBody>
            {dialog.kind === 'delete'
              ? <p>This deletes the column and every value in it.</p>
              : <Textfield aria-label="Column name" autoFocus value={name} maxLength={255}
                onChange={event => setName(event.currentTarget.value)}
                onKeyDown={event => { if (event.key === 'Enter' && name.trim()) void saveColumn() }} />}
            {dialogError && <p role="alert">{dialogError}</p>}
          </ModalBody>
          <ModalFooter>
            <Button appearance="subtle" isDisabled={busy} onClick={() => setDialog(null)}>Cancel</Button>
            <Button appearance={dialog.kind === 'delete' ? 'danger' : 'primary'}
              isDisabled={busy || (dialog.kind !== 'delete' && !name.trim())} onClick={() => void saveColumn()}>
              {dialog.kind === 'add' ? 'Add' : dialog.kind === 'rename' ? 'Rename' : 'Delete'}
            </Button>
          </ModalFooter>
        </ModalDialog>
      )}

      {replacement && (
        <ModalDialog width="small" onClose={() => { if (!busy) setReplacement(null) }} shouldCloseOnOverlayClick={false}>
          <ModalHeader><ModalTitle appearance="warning">Replace the filter?</ModalTitle></ModalHeader>
          <ModalBody>
            <p>Changing the filter clears every value in the custom columns. The columns themselves stay.</p>
            {snapshot.message && <p role="alert">{snapshot.message}</p>}
          </ModalBody>
          <ModalFooter>
            <Button appearance="subtle" isDisabled={busy} onClick={() => setReplacement(null)}>Cancel</Button>
            <Button appearance="warning" isDisabled={busy}
              onClick={() => { void submit(replacement.jql, replacement.editorMode, true).catch(() => {}) }}>
              {busy ? 'Replacing…' : 'Clear values and replace'}
            </Button>
          </ModalFooter>
        </ModalDialog>
      )}
    </div>
  )
}
