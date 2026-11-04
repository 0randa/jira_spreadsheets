// Atlaskit and React: popup controls, dismissal listeners, and tab state
import Button from '@atlaskit/button/default/button'
import { useEffect, useId, useRef, useState } from 'react'

// Local filter logic and types: count active criteria and type query callbacks
import { countActiveFields } from './fields'
import { METRIC_REQUIRED } from './types'
import type { FilterProps, JqlEditorProps, QueryTab } from './types'

// Local UI component: Basic and raw JQL query controls
import { QueryBuilder } from './QueryBuilder'

// Local styles: filter trigger, popup, and footer
import styles from './QueryBuilder.module.css'

import FilterButton from '@atlaskit/button/filter-button';
import { FilterIconExp } from '../workbook/icons'

type Props = FilterProps & JqlEditorProps & {
  isApplying: boolean
  onApply: () => void
  // a sheet-level filter has no metric, so Save doesn't need one
  showMetric?: boolean
}

/** The existing Filter button and popup; submission is supplied by the sheet controller. */
export const CellQueryDialog = ({
  value,
  onChange,
  onRunJql,
  initialJql,
  isApplying,
  onApply,
  showMetric = true,
}: Props) => {
  const [isOpen, setIsOpen] = useState(false)
  const [tab, setTab] = useState<QueryTab>('basic')
  // shown after a Save attempt without a metric; disappears once one is picked
  const [triedSave, setTriedSave] = useState(false)
  const metricError = triedSave && !value.metric ? METRIC_REQUIRED : undefined
  const rootRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const dialogId = useId()
  const close = () => {
    setIsOpen(false)
    setTriedSave(false)
    triggerRef.current?.focus({ preventScroll: true })
  }
  const save = () => {
    if (showMetric && !value.metric) { setTriedSave(true); return }
    onApply()
  }
  const count = countActiveFields(value)

  useEffect(() => {
    if (!isOpen) return
    rootRef.current?.querySelector<HTMLButtonElement>('[role="tab"][aria-selected="true"]')?.focus()

    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) {
        setIsOpen(false)
      }
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented) {
        event.preventDefault()
        setIsOpen(false)
        triggerRef.current?.focus({ preventScroll: true })
      }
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
      <FilterButton 
        iconBefore={FilterIconExp} 
        trailingMetric={count}
        isSelected={isOpen}
        onClick={() => {
          if (!isOpen) setTab('basic')
          setTriedSave(false)
          setIsOpen(!isOpen)
        }}
      >
        Filter
      </FilterButton>

      {isOpen && (
        <div id={dialogId} className={styles.filterPopup} role='dialog' aria-label='Filter'>
          <QueryBuilder value={value} onChange={onChange} onRunJql={onRunJql} initialJql={initialJql}
            tab={tab} onTabChange={setTab} metricError={metricError} showMetric={showMetric} />
          <div className={styles.filterFooter}>
            <Button
              appearance='subtle'
              onClick={close}
            >
              Cancel
            </Button>
            {tab === 'basic' && (
              <Button
                appearance='primary'
                isDisabled={isApplying}
                onClick={save}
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
