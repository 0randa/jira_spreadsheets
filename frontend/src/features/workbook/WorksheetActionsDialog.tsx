import { useRef } from 'react'
import type { RefObject } from 'react'
import Button from '@atlaskit/button/default/button'
import IconButton from '@atlaskit/button/icon/button'
import { CrossIcon } from './icons'
import ModalDialog, { ModalBody, ModalFooter, ModalHeader, ModalTitle } from '@atlaskit/modal-dialog'
import './PreviewWorkbook.module.css'

type Props = {
  sheet: { id: string; name: string }
  onClose: () => void
  onDelete: (id: string) => void | boolean | Promise<boolean>
  isPending?: boolean
  error?: string
  returnFocusRef: RefObject<HTMLButtonElement>
}

export function WorksheetActionsDialog({ sheet, onClose, onDelete, returnFocusRef, isPending = false, error }: Props) {
  const close = () => { if (!isPending) onClose() }
  const cancelRef = useRef<HTMLButtonElement>(null)
  const confirm = async () => {
    const operation = onDelete(sheet.id)
    const result = operation instanceof Promise ? await operation : operation
    if (result !== false) onClose()
  }
  return (
    <ModalDialog width="small" onClose={close} autoFocus={cancelRef}
      shouldReturnFocus={returnFocusRef} shouldCloseOnOverlayClick={false} testId="worksheet-delete">
      <ModalHeader>
        <ModalTitle appearance="danger">Delete {sheet.name}?</ModalTitle>
        <IconButton appearance="subtle" icon={CrossIcon} label="Close delete confirmation" onClick={close} isDisabled={isPending} />
      </ModalHeader>
      <ModalBody><p>Are you sure you want to delete this sheet?</p>
        <p>This permanently deletes the sheet and its data and cannot be undone.</p>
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
