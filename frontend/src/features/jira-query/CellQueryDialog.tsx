// Atlaskit and React: popup controls, dismissal listeners, and tab state
import Button from '@atlaskit/button/default/button'
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { errorMessage } from '@/utils'

// Local filter logic and types: count active criteria and type query callbacks
import { countActiveFields, METRIC_OPTIONS } from './fields'
import { buildFilterJql } from './jql'
import { filterPanelLeft } from './filterPanelLeft'
import { METRIC_REQUIRED } from './types'
import type { FilterProps, QueryTab, RunJqlProps } from './types'

// Local UI component: Basic and raw JQL query controls
import { QueryBuilder } from './QueryBuilder'
import { JqlError } from './JqlError'

// Local styles: filter trigger, popup, and footer
import styles from './QueryBuilder.module.css'

import FilterButton from '@atlaskit/button/filter-button'
import Tooltip from '@atlaskit/tooltip'
import { AddIcon, FilterIconExp } from '../workbook/icons'

/** The filter and JQL state the dialog shows, and what it calls on Insert. */
type Props = FilterProps & RunJqlProps & {
  jql: string
  onJqlChange: (jql: string) => void
  isApplying: boolean
  // a rejected promise shows its message under the Basic filter
  onApply: () => void | Promise<void>
  // a sheet-level filter has no metric, so Save doesn't need one
  showMetric?: boolean
}

/**
 * The Filter / Insert Metric button and its popup, with Basic and JQL tabs.
 * Insert runs the active tab's query and shows any error inside the popup
 *
 * @param props the filter state, JQL text, how to run and apply them, and whether it's applying
 * @returns the button and its popup
 */
export const CellQueryDialog = ({
  value,
  onChange,
  jql,
  onJqlChange,
  onRunJql,
  isApplying,
  onApply,
  showMetric = true,
}: Props) => {
  const [isOpen, setIsOpen] = useState(false)
  const [tab, setTab] = useState<QueryTab>('basic')
  const [triedSave, setTriedSave] = useState(false)
  const metricError = triedSave && !value.metric ? METRIC_REQUIRED : undefined
  const [jqlError, setJqlError] = useState<string | null>(null)
  const [applyError, setApplyError] = useState<string | null>(null)
  const [isRunningJql, setIsRunningJql] = useState(false)
  const isSaving = tab === 'basic' ? isApplying : isRunningJql
  const rootRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const popupRef = useRef<HTMLDivElement>(null)
  const [panelLeft, setPanelLeft] = useState(0)
  const dialogId = useId()
  /** Closes the popup and puts focus back on the button. */
  const close = () => {
    setIsOpen(false)
    setTriedSave(false)
    triggerRef.current?.focus({ preventScroll: true })
  }
  /** Runs the active tab's query. A Basic or JQL failure shows under its tab. */
  const save = async () => {
    if (showMetric && !value.metric) { setTriedSave(true); return }
    if (tab === 'basic') {
      setApplyError(null)
      try {
        await onApply()
      } catch (err) {
        setApplyError(errorMessage(err, 'The filter could not be applied. Please try again.'))
      }
      return
    }

    const query = jql.trim()
    if (!query) { setJqlError('Enter a JQL query before running it.'); return }
    setIsRunningJql(true)
    setJqlError(null)
    try {
      await onRunJql(query, value.metric)
    } catch (err) {
      setJqlError(errorMessage(err, 'The query could not be run. Please try again.'))
    } finally {
      setIsRunningJql(false)
    }
  }
  const count = countActiveFields(value)
  /** Passes a Basic filter change up, keeping the JQL tab in step and clearing old errors. */
  const changeFilter = (next: typeof value) => {
    const nextJql = buildFilterJql(next)
    if (nextJql !== buildFilterJql(value)) {
      onJqlChange(nextJql)
      setJqlError(null)
      setApplyError(null)
    }
    onChange(next)
  }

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

  // keep the open panel inside the window.
  // a layout effect runs before the browser paints, so the panel never flashes off-screen
  useLayoutEffect(() => {
    const root = rootRef.current
    const popup = popupRef.current
    if (!isOpen || !root || !popup) return
    setPanelLeft(filterPanelLeft(root.getBoundingClientRect().left, popup.offsetWidth, window.innerWidth))

    // a resize can fold toolbar groups and move the Filter button after this runs,
    // so close the panel instead of leaving it in the wrong place. the filter itself is kept
    const closePanel = () => setIsOpen(false)
    window.addEventListener('resize', closePanel)
    return () => window.removeEventListener('resize', closePanel)
  }, [isOpen])

  // cells get a metric from Jira; a From Jira sheet's filter just picks its rows
  let buttonLabel = 'Filter'
  let buttonIcon = FilterIconExp
  if (showMetric) {
    buttonLabel = 'Insert Metric'
    buttonIcon = AddIcon
  }

  // the count badge is visible text, so spell it out for screen readers
  let triggerName = buttonLabel
  if (count === 1) {
    triggerName = `${buttonLabel}, 1 filter active`
  } else if (count > 1) {
    triggerName = `${buttonLabel}, ${count} filters active`
  }

  const triggerButton = (
    <FilterButton
      ref={triggerRef}
      aria-label={triggerName}
      iconBefore={buttonIcon}
      trailingMetric={count}
      isSelected={isOpen}
      onClick={() => {
        if (!isOpen) {
          setTab('basic')
          setJqlError(null)
          setApplyError(null)
        }
        setTriedSave(false)
        setIsOpen(!isOpen)
      }}
    >
      {buttonLabel}
    </FilterButton>
  )

  // shown on hover so people know what each metric adds up
  const metricHelp = (
    <div>
      Put a live number from Jira in the selected cell. Choose which work items to include, then a metric:
      <ul className={styles.metricTooltipList}>
        {METRIC_OPTIONS.map(option => (
          <li key={option.value}><b>{option.label}:</b> {option.description}</li>
        ))}
      </ul>
    </div>
  )

  return (
    <div className={styles.filterRoot} ref={rootRef}>
      {showMetric ? <Tooltip content={metricHelp}>{triggerButton}</Tooltip> : triggerButton}

      {isOpen && (
        // left is a measured pixel offset, so there's no spacing token for it
        // eslint-disable-next-line @atlaskit/design-system/ensure-design-token-usage
        <div id={dialogId} ref={popupRef} className={styles.filterPopup} style={{ left: panelLeft }} role='dialog' aria-label={buttonLabel}>
          <QueryBuilder value={value} onChange={changeFilter} tab={tab} onTabChange={setTab}
            metricError={metricError} showMetric={showMetric} jql={jql} error={jqlError} isRunning={isRunningJql}
            onJqlChange={(next) => {
              onJqlChange(next)
              setJqlError(null)
            }} />
          {tab === 'basic' && applyError && <JqlError message={applyError} />}

          <div className={styles.filterFooter}>
            <Button
              appearance='subtle'
              onClick={close}
            >
              Cancel
            </Button>
            <Button
              appearance='primary'
              isDisabled={isSaving || (tab === 'jql' && !jql.trim())}
              onClick={save}
            >
              {isSaving ? 'Inserting...' : 'Insert'}
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}
