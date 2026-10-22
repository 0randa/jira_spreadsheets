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
  onDelete: (id: string) => void
  returnFocusRef: RefObject<HTMLButtonElement>
}

export function WorksheetActionsDialog({ sheet, onClose, onDelete, returnFocusRef }: Props) {
  const cancelRef = useRef<HTMLButtonElement>(null)
  return (
    <ModalDialog width="small" onClose={onClose} autoFocus={cancelRef}
      shouldReturnFocus={returnFocusRef} shouldCloseOnOverlayClick={false} testId="worksheet-delete">
      <ModalHeader>
        <ModalTitle appearance="danger">Delete {sheet.name}?</ModalTitle>
        <IconButton appearance="subtle" icon={CrossIcon} label="Close delete confirmation" onClick={onClose} />
      </ModalHeader>
      <ModalBody><p>Are you sure you want to delete this sheet?</p></ModalBody>
      <ModalFooter>
        <Button ref={cancelRef} appearance="subtle" data-delete-cancel onClick={onClose}>Cancel</Button>
        <Button appearance="danger" onClick={() => { onDelete(sheet.id); onClose() }}>Delete</Button>
      </ModalFooter>
    </ModalDialog>
  )
}
