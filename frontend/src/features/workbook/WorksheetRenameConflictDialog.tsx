import { useRef } from 'react'
import type { RefObject } from 'react'
import Button from '@atlaskit/button/default/button'
import IconButton from '@atlaskit/button/icon/button'
import { CrossIcon } from './icons'
import ModalDialog, { ModalBody, ModalFooter, ModalHeader, ModalTitle } from '@atlaskit/modal-dialog'
import styles from './WorksheetDialogs.module.css'

/** Props for the rename conflict dialog. */
type Props = {
  message: string
  onClose: () => void
  returnFocusRef: RefObject<HTMLInputElement>
}

/**
 * Tells the user a rename was rejected, e.g. the name is already taken.
 * closing puts focus back on the rename box with its text selected
 *
 * @param props see Props
 * @returns the modal dialog
 */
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
        <p ref={messageRef} className={styles.message} tabIndex={-1} id="worksheet-rename-error"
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
