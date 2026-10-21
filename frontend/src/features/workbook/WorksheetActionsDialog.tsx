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

/* Previous native dialog implementation — retained for this Atlaskit trial.
To restore, replace the active implementation above with the code below.

import { useEffect, useRef } from 'react'
import type { RefObject } from 'react'
import Button from '@atlaskit/button/default/button'
import IconButton from '@atlaskit/button/icon/button'
import { token } from '@atlaskit/tokens'
import { CrossIcon, StatusErrorIcon } from './icons'
import styles from './PreviewWorkbook.module.css'

type Props = {
  sheet: { id: string; name: string }
  onClose: () => void
  onDelete: (id: string) => void
  returnFocusRef: RefObject<HTMLButtonElement>
}

export function WorksheetActionsDialog({ sheet, onClose, onDelete, returnFocusRef }: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const cancelRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    const returnFocusElement = returnFocusRef.current
    // The native modal supplies the top layer and focus containment without the
    // installed Atlaskit portal's React StrictMode mount/cleanup issue.
    dialog.showModal()
    cancelRef.current?.focus({ preventScroll: true })
    return () => {
      dialog.close()
      returnFocusElement?.focus({ preventScroll: true })
    }
  }, [returnFocusRef])

  return (
    <dialog ref={dialogRef} className={styles.deleteDialog}
      aria-labelledby="worksheet-delete-title" aria-describedby="worksheet-delete-description"
      onCancel={event => { event.preventDefault(); onClose() }}>
      <div className={styles.deleteHeader}>
        <div className={styles.deleteTitle}>
          <StatusErrorIcon label="" color={token('color.icon.danger', '#c9372c')} />
          <h2 id="worksheet-delete-title">Delete {sheet.name}?</h2>
        </div>
        <IconButton appearance="subtle" icon={CrossIcon} label="Close delete confirmation" onClick={onClose} />
      </div>
      <p id="worksheet-delete-description" className={styles.deleteMessage}>
        Are you sure you want to delete this sheet?
      </p>
      <div className={styles.deleteFooter}>
        <Button ref={cancelRef} appearance="default" data-delete-cancel onClick={onClose}>Cancel</Button>
        <Button appearance="danger" onClick={() => { onDelete(sheet.id); onClose() }}>Delete</Button>
      </div>
    </dialog>
  )
}
*/
