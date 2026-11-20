import { useState } from 'react'

import type { CustomColumn } from '../../../../shared/api'
import { WorksheetActionsDialog } from '@/features/workbook/WorksheetActionsDialog'

/** The delete dialog's props. */
type Props = {
  // the custom columns about to be deleted, at least one
  columns: CustomColumn[]
  // deletes them by id, resolving to why it failed or null when it worked
  deleteColumns: (columnKeys: string[]) => Promise<string | null>
  onClose: () => void
}

/**
 * Asks before deleting Sprint Capacity custom columns.
 * a failed delete keeps the dialog open and shows why,
 * and it can't be closed while the delete is running
 *
 * @param props the columns, how to delete them and what closing does
 * @returns the confirm dialog
 */
export function DeleteColumnsDialog({ columns, deleteColumns, onClose }: Props) {
  const [isDeleting, setIsDeleting] = useState(false)
  const [error, setError] = useState('')

  const isOne = columns.length === 1

  let title = `Delete ${columns.length} columns?`
  if (isOne) title = 'Delete column?'

  const quotedNames = columns.map(column => `“${column.name}”`).join(', ')
  let pronoun = 'them'
  if (isOne) pronoun = 'it'

  /**
   * Deletes the columns and says whether the dialog can close.
   *
   * @returns true when every column was deleted
   */
  const confirmDelete = async () => {
    setIsDeleting(true)
    // deleteColumns returns why it failed instead of throwing
    const message = await deleteColumns(columns.map(column => column.id))
    setIsDeleting(false)
    if (message) {
      setError(message)
      return false
    }
    return true
  }

  return (
    <WorksheetActionsDialog
      title={title}
      message={`${quotedNames} and everything entered in ${pronoun} will be permanently deleted.`}
      detail="This cannot be undone."
      isPending={isDeleting}
      error={error}
      onClose={() => {
        if (!isDeleting) onClose()
      }}
      onDelete={confirmDelete}
    />
  )
}
