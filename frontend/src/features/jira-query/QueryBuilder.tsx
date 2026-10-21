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
  onTabChange: (tab: QueryTab) => void
}

export const QueryBuilder = ({
  value,
  onChange,
  onRunJql,
  tab,
  onTabChange,
  unavailableReason,
}: Props) => {

  return (
    <div className={styles.filterPanel}>
      <div className={styles.filterHeader}>
        <div className={styles.filterTabs} role="tablist">
          {(['basic', 'jql'] as const).map((item) => (
            <button
              type="button"
              role="tab"
              key={item}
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

      {tab === 'basic' ? (
        <BasicFilter value={value} onChange={onChange} unavailableReason={unavailableReason} />
      ) : (
        <JqlEditor onRunJql={onRunJql} unavailableReason={unavailableReason} />
      )}
    </div>
  )
}
