// Atlaskit and React: popup controls, dismissal listeners, and tab state
import Button from '@atlaskit/button/default/button'
import { useEffect, useRef, useState } from 'react'

// Local filter logic and types: count active criteria and type query callbacks
import { countActiveFields } from './fields'
import type { FilterProps, JqlEditorProps, QueryTab } from './types'

// Local UI component: Basic and raw JQL query controls
import { QueryBuilder } from './QueryBuilder'

// Local styles: filter trigger, popup, and footer
import styles from './QueryBuilder.module.css'

type Props = FilterProps & JqlEditorProps & {
  isApplying: boolean
  onApply: () => void
}

/** The existing Filter button and popup; submission is supplied by the sheet controller. */
export const CellQueryDialog = ({
  value,
  onChange,
  onRunJql,
  isApplying,
  onApply,
  unavailableReason,
}: Props) => {
  const [isOpen, setIsOpen] = useState(false)
  const [tab, setTab] = useState<QueryTab>('basic')
  const rootRef = useRef<HTMLDivElement>(null)
  const count = countActiveFields(value)

  useEffect(() => {
    if (!isOpen) return

    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) {
        setIsOpen(false)
      }
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsOpen(false)
    }

    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)

    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [isOpen])

  return (
    <div className={styles.filterRoot} ref={rootRef}>
      <Button
        appearance="subtle"
        aria-expanded={isOpen}
        aria-haspopup="dialog"
        isSelected={isOpen || count > 0}
        onClick={() => {
          if (!isOpen) setTab('basic')
          setIsOpen(!isOpen)
        }}
      >
        Filter
        {count > 0 && <span className={styles.filterCount}>{count}</span>}
      </Button>

      {isOpen && (
        <div className={styles.filterPopup} role='dialog' aria-label='Filter'>
          {unavailableReason && <div className={styles.filterMessage}>{unavailableReason}</div>}
          <QueryBuilder value={value} onChange={onChange} onRunJql={onRunJql} tab={tab} onTabChange={setTab} unavailableReason={unavailableReason} />
          <div className={styles.filterFooter}>
            <Button
              appearance='subtle'
              onClick={() => setIsOpen(false)}
            >
              Cancel
            </Button>
            {tab === 'basic' && (
              <Button
                appearance='primary'
                isDisabled={isApplying || Boolean(unavailableReason)}
                onClick={onApply}
              >
                {isApplying ? 'Saving...' : 'Save'}
              </Button>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
