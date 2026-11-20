import Select from '@atlaskit/select'
import { useId } from 'react'

import { METRIC_OPTIONS } from './fields'
import type { Metric } from './types'

import styles from './QueryBuilder.module.css'

/** The metric picker's props. */
type Props = {
  value: Metric | null
  onChange: (metric: Metric) => void
  error?: string
}

/**
 * The required Metric dropdown: count, story points or time taken.
 *
 * @param props the chosen metric, how to change it and the error to show
 * @returns the dropdown with its label and error
 */
export const MetricSelect = ({ value, onChange, error }: Props) => {
  const metricId = useId()
  const selectedOption = METRIC_OPTIONS.find((option) => option.value === value) ?? null

  return (
    <div className={styles.filterMetric}>
      <label id={`${metricId}-label`} htmlFor={`${metricId}-input`} className={styles.filterMetricLabel}>
        Metric <span aria-hidden='true'>*</span>
      </label>
      <Select
        inputId={`${metricId}-input`}
        labelId={`${metricId}-label`}
        placeholder='Select one'
        isInvalid={Boolean(error)}
        aria-describedby={error ? `${metricId}-error` : undefined}
        options={METRIC_OPTIONS}
        value={selectedOption}
        spacing='compact'
        isSearchable={false}
        menuPlacement='auto'
        onChange={(option) => option && onChange(option.value)}
      />
      {error && (
        <div id={`${metricId}-error`} className={styles.filterMetricError} role='alert'>
          {error}
        </div>
      )}
      {/* explain the chosen metric; the error takes its place when there is one */}
      {!error && selectedOption && (
        <div className={styles.filterMetricHint}>{selectedOption.description}</div>
      )}
    </div>
  )
}
