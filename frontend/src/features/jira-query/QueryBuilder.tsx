import { useId, useRef } from 'react'
import type { FilterProps, JqlEditorProps, QueryTab } from './types'

import { BasicFilter } from './BasicFilter'
import { FilterIcon } from './FilterIcon'
import { JqlEditor } from './JqlEditor'
import { MetricSelect } from './MetricSelect'

import styles from './QueryBuilder.module.css'

/** The query panel's props: filter and JQL state, the active tab and the metric settings. */
type Props = FilterProps & JqlEditorProps & {
  tab: QueryTab
  metricError?: string
  showMetric?: boolean
  onTabChange: (tab: QueryTab) => void
}

/**
 * The query panel with its Basic and JQL tabs.
 * arrow keys move between the tabs
 *
 * @param props the filter state, JQL text, error, active tab and callbacks
 * @returns the panel
 */
export const QueryBuilder = ({
  value,
  onChange,
  jql,
  onJqlChange,
  error,
  isRunning,
  tab,
  onTabChange,
  metricError,
  showMetric,
}: Props) => {

  const id = useId()
  const tabs = ['basic', 'jql'] as const
  const tabRefs = useRef<Partial<Record<QueryTab, HTMLButtonElement | null>>>({})
  return (
    <div className={styles.filterPanel}>
      <div className={styles.filterHeader}>
        <div className={styles.filterTabs} role="tablist" aria-label="Query mode">
          {tabs.map((item) => (
            <button
              type="button"
              role="tab"
              key={item}
              ref={element => { tabRefs.current[item] = element }}
              id={`${id}-${item}-tab`}
              aria-controls={`${id}-${item}-panel`}
              tabIndex={tab === item ? 0 : -1}
              onKeyDown={event => {
                const index = tabs.indexOf(item)
                let next: number | null = null
                if (event.key === 'Home') next = 0
                else if (event.key === 'End') next = tabs.length - 1
                else if (event.key === 'ArrowRight') next = (index + 1) % tabs.length
                else if (event.key === 'ArrowLeft') next = (index + tabs.length - 1) % tabs.length
                if (next === null) return
                event.preventDefault()
                onTabChange(tabs[next])
                tabRefs.current[tabs[next]]?.focus()
              }}
              aria-selected={tab === item}
              className={`${styles.filterTab} ${tab === item ? styles.isActive : ''}`}
              onClick={() => onTabChange(item)}
            >
              {item === 'basic' ? 'Basic' : 'JQL'}
            </button>
          ))}
        </div>

        <button type="button" className={styles.filterSaved} disabled>
          Saved filters
          <FilterIcon name="chevronDown" />
        </button>
      </div>

      <div className={styles.tabPanel} id={`${id}-basic-panel`} role="tabpanel" aria-labelledby={`${id}-basic-tab`} hidden={tab !== 'basic'}>
        {tab === 'basic' && <BasicFilter value={value} onChange={onChange} metricError={metricError} showMetric={showMetric} />}
      </div>
      <div className={styles.tabPanel} id={`${id}-jql-panel`} role="tabpanel" aria-labelledby={`${id}-jql-tab`} hidden={tab !== 'jql'}>
        {tab === 'jql' && (
          <div className={styles.filterJql}>
            <JqlEditor jql={jql} onJqlChange={onJqlChange} error={error} isRunning={isRunning} />
            {showMetric && (
              <div className={styles.filterJqlMetric}>
                <MetricSelect
                  value={value.metric}
                  onChange={(metric) => onChange({ ...value, metric })}
                  error={metricError}
                />
              </div>
            )}
            <button
              type="button"
              className={styles.filterClear}
              onClick={() => {
                onJqlChange('')
                onChange({ ...value, selected: {} })
              }}
            >
              Clear all
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
