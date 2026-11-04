import { useEffect, useRef, useState } from 'react'
import Button from '@atlaskit/button/default/button'
import styles from './CapacityGrid.module.css'

export type ColumnDialogConfig = {
  title: string
  confirmLabel: string
  message?: string      // shown for confirmations like delete
  initial?: string      // when set, the dialog asks for a column name
  taken?: string[]      // names that can't be used again
  danger?: boolean
  onConfirm: (name: string) => Promise<string | null>
}

export function ColumnDialog({ config, onClose }: { config: ColumnDialogConfig; onClose: () => void }) {
  const hasInput = config.initial !== undefined
  const [name, setName] = useState(config.initial ?? '')
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (hasInput) { inputRef.current?.focus(); inputRef.current?.select() }
    else panelRef.current?.focus()
  }, [hasInput])

  const submit = async () => {
    if (pending) return
    const value = name.trim()
    if (hasInput) {
      if (!value) return setError('Enter a column name.')
      if (config.taken?.some(item => item.toLowerCase() === value.toLowerCase())) {
        return setError('A column with that name already exists.')
      }
    }
    setPending(true)
    setError('')
    let failure: string | null = null
    try {
      failure = await config.onConfirm(value)
    } catch (caught) {
      console.error('Column action failed', caught)
      failure = caught instanceof Error && caught.message ? caught.message : 'Something went wrong. Please try again.'
    } finally {
      setPending(false)
    }
    if (failure) setError(failure)
    else onClose()
  }

  return (
    <div
      className={styles.backdrop}
      onKeyDown={event => { if (event.key === 'Escape' && !pending) onClose() }}
      onMouseDown={event => { if (event.target === event.currentTarget && !pending) onClose() }}
    >
      <div ref={panelRef} tabIndex={-1} className={styles.dialog} role="dialog" aria-modal="true" aria-labelledby="column-dialog-title">
        <h3 id="column-dialog-title" className={styles.dialogTitle}>{config.title}</h3>
        {config.message && <p className={styles.dialogText}>{config.message}</p>}
        {hasInput && (
          <>
            <label htmlFor="column-dialog-name" className={styles.label}>Column name</label>
            <input
              id="column-dialog-name"
              ref={inputRef}
              className={styles.input}
              value={name}
              maxLength={255}
              disabled={pending}
              onChange={event => setName(event.target.value)}
              onKeyDown={event => { if (event.key === 'Enter') void submit() }}
            />
          </>
        )}
        {error && <p role="alert" className={styles.error}>{error}</p>}
        <div className={styles.dialogActions}>
          <Button appearance="subtle" isDisabled={pending} onClick={onClose}>Cancel</Button>
          <Button appearance={config.danger ? 'danger' : 'primary'} isDisabled={pending} onClick={() => void submit()}>
            {pending ? 'Working…' : config.confirmLabel}
          </Button>
        </div>
      </div>
    </div>
  )
}