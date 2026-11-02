import { useState } from 'react'
import Button from '@atlaskit/button/default/button'
import { Popup } from '@atlaskit/popup/popup'
import styles from './CapacityGrid.module.css'

type Props = { existing: string[]; onAdd: (name: string) => Promise<string | null> }

export function AddColumnPopup({ existing, onAdd }: Props) {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)

  const toggle = () => {
    if (pending) return
    if (!open) {
      setName(existing.some(item => item.toLowerCase() === 'notes') ? '' : 'Notes')
      setError('')
    }
    setOpen(!open)
  }
  const submit = async () => {
    const trimmed = name.trim()
    if (!trimmed) return setError('Enter a column name.')
    if (existing.some(item => item.toLowerCase() === trimmed.toLowerCase())) {
      return setError('A column with that name already exists.')
    }
    setPending(true)
    setError('')
    const failure = await onAdd(trimmed)
    setPending(false)
    if (failure) setError(failure)
    else setOpen(false)
  }

  return (
    <Popup
      isOpen={open}
      onClose={() => { if (!pending) setOpen(false) }}
      placement="bottom-end"
      content={() => (
        <div className={styles.popup}>
          <label htmlFor="new-column-name" className={styles.label}>Column name</label>
          <input
            id="new-column-name"
            className={styles.input}
            value={name}
            maxLength={255}
            autoFocus
            disabled={pending}
            onChange={event => setName(event.target.value)}
            onKeyDown={event => { if (event.key === 'Enter') void submit() }}
          />
          {error && <p role="alert" className={styles.error}>{error}</p>}
          <Button appearance="primary" shouldFitContainer isDisabled={pending} onClick={() => void submit()}>
            {pending ? 'Adding…' : 'Add column'}
          </Button>
        </div>
      )}
      trigger={triggerProps => (
        <Button {...triggerProps} isSelected={open} onClick={toggle}>+ Add column</Button>
      )}
    />
  )
}