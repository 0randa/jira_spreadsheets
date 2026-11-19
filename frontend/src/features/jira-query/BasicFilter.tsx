import { useState } from 'react'

import { EXTRA_FIELDS, FIELD_CONFIG } from './fields'
import type { FilterField, FilterProps } from './types'

import { FilterIcon } from './FilterIcon'
import { FilterOptions } from './FilterOptions'
import { MetricSelect } from './MetricSelect'

// Local styles: the Basic filter panel
import styles from './QueryBuilder.module.css'

/** Which side pane is open: a field's options, the Add field list, or none. */
type Pane = FilterField | 'add' | null

/** The Basic filter's props: its state, plus the metric picker settings. */
type Props = FilterProps & { metricError?: string; showMetric?: boolean }

/**
 * The Basic filter: a list of fields on the left, and the open field's options on the right.
 * fields can be added from the extra list and removed again, which clears what was ticked
 *
 * @param props the filter state, how to change it, the metric error and whether to show the metric picker
 * @returns the filter body
 */
export const BasicFilter = ({ value, onChange, metricError, showMetric = true }: Props) => {
  const [pane, setPane] = useState<Pane>(null)
  const addable = EXTRA_FIELDS.filter((field) => !value.fields.includes(field))

  const addField = (field: FilterField) => {
    onChange({ ...value, fields: [...value.fields, field] })
    setPane(field)
  }

  const removeField = (field: FilterField) => {
    const selected = { ...value.selected }
    delete selected[field]
    onChange({
      ...value,
      fields: value.fields.filter((item) => item !== field),
      selected,
    })
    if (pane === field) setPane(null)
  }

  return (
    <div className={styles.filterBody}>
      <div className={styles.filterFields}>
        <div className={styles.filterFieldList}>
          {value.fields.map((field) => {
            const count = value.selected[field]?.length ?? 0
            return (
              <div
                className={`${styles.filterField} ${pane === field ? styles.isActive : ''}`}
                key={field}
              >
                <button
                  type='button'
                  className={styles.filterFieldName}
                  aria-current={pane === field}
                  onClick={() => setPane(field)}
                >
                  {FIELD_CONFIG[field].label}
                  {count > 0 && <span className={styles.filterCount}>{count}</span>}
                </button>
                {EXTRA_FIELDS.includes(field) && (
                  <button
                    type='button'
                    className={styles.filterFieldRemove}
                    aria-label={`Remove ${FIELD_CONFIG[field].label}`}
                    onClick={() => removeField(field)}
                  >
                    <FilterIcon name='cross' />
                  </button>
                )}
              </div>
            )
          })}

          {addable.length > 0 && (
            <button
              type='button'
              className={`${styles.filterAddField} ${pane === 'add' ? styles.isActive : ''}`}
              onClick={() => setPane('add')}
            >
              <FilterIcon name='add' />
              Add field
            </button>
          )}
        </div>

        {showMetric && (
          <MetricSelect
            value={value.metric}
            onChange={(metric) => onChange({ ...value, metric })}
            error={metricError}
          />
        )}

        <button
          type='button'
          className={styles.filterClear}
          onClick={() => onChange({ ...value, selected: {} })}
        >
          Clear all
        </button>
      </div>

      <div className={styles.filterPane}>
        {pane === null && (
          <div className={styles.filterMessage}>
            Select a field to start creating a filter.
          </div>
        )}

        {pane === 'add' && (
          <div className={styles.filterOptions}>
            {addable.map((field) => (
              <button
                type='button'
                className={styles.filterOption}
                key={field}
                onClick={() => addField(field)}
              >
                {FIELD_CONFIG[field].label}
              </button>
            ))}
          </div>
        )}

        {pane !== null && pane !== 'add' && (
          // keyed so the search box starts empty for each field
          <FilterOptions key={pane} field={pane} value={value} onChange={onChange} />
        )}
      </div>
    </div>
  )
}
