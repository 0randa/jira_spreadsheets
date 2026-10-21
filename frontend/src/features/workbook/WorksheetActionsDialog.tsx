import { useRef, useState } from 'react'
import type { RefObject } from 'react'
import Button from '@atlaskit/button/default/button'
import ModalDialog, { ModalBody, ModalFooter, ModalHeader, ModalTitle } from '@atlaskit/modal-dialog'
import Textfield from '@atlaskit/textfield'
import styles from './PreviewWorkbook.module.css'

type Props = {
  action: 'rename' | 'delete'
  sheet: { id: string; name: string }
  onClose: () => void
  onRename: (id: string, name: string) => string | null
  onDelete: (id: string) => void
  returnFocusRef: RefObject<HTMLButtonElement>
}

export function WorksheetActionsDialog({ action, sheet, onClose, onRename, onDelete, returnFocusRef }: Props) {
  const [name, setName] = useState(sheet.name)
  const [error, setError] = useState<string | null>(null)
  const nameRef = useRef<HTMLInputElement>(null)
  const cancelRef = useRef<HTMLButtonElement>(null)
  const deleting = action === 'delete'

  const rename = () => {
    const message = onRename(sheet.id, name)
    if (message) setError(message)
    else onClose()
  }

  return (
    <ModalDialog width="small" onClose={onClose} autoFocus={deleting ? cancelRef : nameRef}
      shouldReturnFocus={returnFocusRef}>
      <ModalHeader>
        <ModalTitle appearance={deleting ? 'danger' : undefined}>
          {deleting ? 'Delete worksheet?' : 'Rename worksheet'}
        </ModalTitle>
      </ModalHeader>
      <ModalBody>
        {deleting ? (
          <p>Delete “{sheet.name}” and all its data from this preview? This cannot be undone.</p>
        ) : (
          <form id="rename-worksheet" onSubmit={event => { event.preventDefault(); rename() }}>
            <label className={styles.nameLabel} htmlFor="worksheet-name">Worksheet name</label>
            <Textfield ref={nameRef} id="worksheet-name" value={name}
              isInvalid={Boolean(error)} aria-describedby={error ? 'worksheet-name-error' : undefined}
              onChange={event => { setName(event.currentTarget.value); setError(null) }} />
            {error && <p id="worksheet-name-error" className={styles.error} role="alert">{error}</p>}
          </form>
        )}
      </ModalBody>
      <ModalFooter>
        <Button ref={cancelRef} appearance="subtle" onClick={onClose}>Cancel</Button>
        {deleting ? (
          <Button appearance="danger" onClick={() => { onDelete(sheet.id); onClose() }}>Delete</Button>
        ) : (
          <Button appearance="primary" type="submit" form="rename-worksheet">Rename</Button>
        )}
      </ModalFooter>
    </ModalDialog>
  )
}
