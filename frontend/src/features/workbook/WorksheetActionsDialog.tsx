import { useRef } from 'react'
import type { ReactNode, RefObject } from 'react'
import Button from '@atlaskit/button/default/button'
import IconButton from '@atlaskit/button/icon/button'
import { CrossIcon } from './icons'
import ModalDialog, { ModalBody, ModalFooter, ModalHeader, ModalTitle } from '@atlaskit/modal-dialog'
import styles from './WorksheetDialogs.module.css'

/** Props for the delete confirmation dialog. */
type Props = {
  sheet?: { id: string; name: string }   // omit for non-sheet deletes (columns)
  title?: string                          // default: Delete {sheet.name}?
  message?: ReactNode                     // default: the worksheet wording
  detail?: ReactNode
  onClose: () => void
  onDelete: (id: string) => Promise<boolean>
  isPending?: boolean
  error?: string
  returnFocusRef?: RefObject<HTMLButtonElement>
}

/**
 * Asks the user to confirm a delete before it happens.
 * stays open while the delete is pending, and closes only once onDelete
 * says it worked. Cancel is focused first so Enter can't delete by accident
 *
 * @param props see Props
 * @returns the modal dialog
 */
export function WorksheetActionsDialog({
  sheet, title, message, detail, onClose, onDelete, returnFocusRef, isPending = false, error,
}: Props) {
  const close = () => { if (!isPending) onClose() }
  const cancelRef = useRef<HTMLButtonElement>(null)
  const confirm = async () => {
    if (await onDelete(sheet?.id ?? '')) onClose()
  }
  return (
    <ModalDialog width="small" onClose={close} autoFocus={cancelRef}
      shouldReturnFocus={returnFocusRef ?? true} shouldCloseOnOverlayClick={false} testId="worksheet-delete">
      <ModalHeader>
        <ModalTitle appearance="danger">{title ?? `Delete ${sheet?.name ?? ''}?`}</ModalTitle>
        <IconButton appearance="subtle" icon={CrossIcon} label="Close delete confirmation" onClick={close} isDisabled={isPending} />
      </ModalHeader>
      <ModalBody>
        <p className={styles.message}>{message ?? 'Are you sure you want to delete this sheet?'}</p>
        <p>{detail ?? 'This permanently deletes the sheet and its data and cannot be undone.'}</p>
        {error && <p role="alert">{error}</p>}
      </ModalBody>
      <ModalFooter>
        <Button ref={cancelRef} appearance="subtle" data-delete-cancel onClick={close} isDisabled={isPending}>Cancel</Button>
        <Button appearance="danger" isDisabled={isPending} onClick={() => { void confirm() }}>
          {isPending ? 'Deleting…' : 'Delete'}
        </Button>
      </ModalFooter>
    </ModalDialog>
  )
}
