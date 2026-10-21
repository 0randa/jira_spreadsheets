import { useRef } from 'react'
import type { RefObject } from 'react'
import Button from '@atlaskit/button/default/button'
import IconButton from '@atlaskit/button/icon/button'
import { CrossIcon } from './icons'
import ModalDialog, { ModalBody, ModalFooter, ModalHeader, ModalTitle } from '@atlaskit/modal-dialog'
import './PreviewWorkbook.module.css'

type Props = {
  message: string
  onClose: () => void
  returnFocusRef: RefObject<HTMLInputElement>
}

export function WorksheetRenameConflictDialog({ message, onClose, returnFocusRef }: Props) {
  const messageRef = useRef<HTMLParagraphElement>(null)
  const close = () => {
    returnFocusRef.current?.select()
    onClose()
  }
  return (
    <ModalDialog width="medium" onClose={close} autoFocus={messageRef}
      shouldReturnFocus={returnFocusRef} shouldCloseOnOverlayClick={false} testId="worksheet-rename-conflict">
      <ModalHeader>
        <ModalTitle>There was a problem</ModalTitle>
        <IconButton appearance="subtle" icon={CrossIcon} label="Close rename conflict" onClick={close} />
      </ModalHeader>
      <ModalBody>
        <p ref={messageRef} tabIndex={-1} id="worksheet-rename-error"
          onKeyDown={event => {
            if (event.key === 'Enter') { event.preventDefault(); close() }
          }}>{message}</p>
      </ModalBody>
      <ModalFooter>
        <Button appearance="primary" data-rename-conflict-ok onClick={close}>OK</Button>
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
import { CrossIcon } from './icons'
import styles from './PreviewWorkbook.module.css'

type Props = {
  message: string
  onClose: () => void
  returnFocusRef: RefObject<HTMLInputElement>
}

export function WorksheetRenameConflictDialog({ message, onClose, returnFocusRef }: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const okRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    const input = returnFocusRef.current
    dialog.showModal()
    okRef.current?.focus({ preventScroll: true })
    return () => {
      dialog.close()
      input?.focus({ preventScroll: true })
      input?.select()
    }
  }, [returnFocusRef])

  return (
    <dialog ref={dialogRef} className={`${styles.deleteDialog} ${styles.renameConflictDialog}`}
      role="alertdialog" aria-labelledby="worksheet-rename-title" aria-describedby="worksheet-rename-error"
      onCancel={event => { event.preventDefault(); onClose() }}>
      <div className={styles.deleteHeader}>
        <div className={styles.deleteTitle}>
          <h2 id="worksheet-rename-title">There was a problem</h2>
        </div>
        <IconButton appearance="subtle" icon={CrossIcon} label="Close rename conflict" onClick={onClose} />
      </div>
      <p id="worksheet-rename-error" className={styles.deleteMessage}>{message}</p>
      <div className={styles.deleteFooter}>
        <Button ref={okRef} appearance="primary" data-rename-conflict-ok onClick={onClose}>OK</Button>
      </div>
    </dialog>
  )
}
*/
