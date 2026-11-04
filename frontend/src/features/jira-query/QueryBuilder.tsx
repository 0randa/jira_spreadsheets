import { useId, useRef } from 'react'
// Local frontend types: filter state, query callbacks, and the active tab
import type { FilterProps, JqlEditorProps, QueryTab } from './types'

// Local UI components: Basic filters, header icons, and the raw JQL editor
import { BasicFilter } from './BasicFilter'
import { FilterIcon } from './FilterIcon'
import { JqlEditor } from './JqlEditor'

// Local styles: tab navigation and the query panel
import styles from './QueryBuilder.module.css'

type Props = FilterProps & JqlEditorProps & {
  tab: QueryTab
  metricError?: string
  showMetric?: boolean
  onTabChange: (tab: QueryTab) => void
}

export const QueryBuilder = ({
  value,
  onChange,
  onRunJql,
  initialJql,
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
                const next = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1
                  : event.key === 'ArrowRight' ? (index + 1) % tabs.length
                    : event.key === 'ArrowLeft' ? (index + tabs.length - 1) % tabs.length : null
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
        {tab === 'jql' && <JqlEditor onRunJql={onRunJql} initialJql={initialJql} />}
      </div>
    </div>
  )
}
