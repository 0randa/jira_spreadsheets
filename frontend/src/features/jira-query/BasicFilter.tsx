// Atlaskit and React: metric dropdown and the open filter field
import Select from '@atlaskit/select'
import { useId, useState } from 'react'

// Local filter definitions: available fields and selection types
import { EXTRA_FIELDS, FIELD_CONFIG, METRIC_OPTIONS } from './fields'
import type { FilterField, FilterProps } from './types'

// Local UI components: field icons and selectable options
import { FilterIcon } from './FilterIcon'
import { FilterOptions } from './FilterOptions'

// Local styles: the Basic filter panel
import styles from './QueryBuilder.module.css'

type Pane = FilterField | 'add' | null

type Props = FilterProps & { metricError?: string; showMetric?: boolean }

export const BasicFilter = ({ value, onChange, metricError, showMetric = true }: Props) => {
  const [pane, setPane] = useState<Pane>(null)
  const metricId = useId()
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

        {showMetric && <div className={styles.filterMetric}>
          <label id={`${metricId}-label`} htmlFor={`${metricId}-input`} className={styles.filterMetricLabel}>
            Metric <span aria-hidden='true'>*</span>
          </label>
          <Select
            inputId={`${metricId}-input`}
            labelId={`${metricId}-label`}
            placeholder='Select one'
            isInvalid={Boolean(metricError)}
            aria-describedby={metricError ? `${metricId}-error` : undefined}
            options={METRIC_OPTIONS}
            value={METRIC_OPTIONS.find((option) => option.value === value.metric) ?? null}
            spacing='compact'
            isSearchable={false}
            menuPlacement='auto'
            onChange={(option) => option && onChange({ ...value, metric: option.value })}
          />
          {metricError && (
            <div id={`${metricId}-error`} className={styles.filterMetricError} role='alert'>
              {metricError}
            </div>
          )}
        </div>}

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
