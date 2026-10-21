// Atlaskit and React: retry controls and option-search state
import Button from '@atlaskit/button/default/button'
import { useState } from 'react'

// Local filter logic and types: field settings, selections, and option loading
import { FIELD_CONFIG } from './fields'
import type { FilterField, FilterOption, FilterProps } from './types'
import { useFilterOptions } from './useFilterOptions'

// Local UI component: the search-field icon
import { FilterIcon } from './FilterIcon'

// Local styles: option lists, checkboxes, and status labels
import styles from './QueryBuilder.module.css'

const matches = (option: FilterOption, search: string) =>
  option.label.toLowerCase().includes(search.trim().toLowerCase())

const isPerson = (field: FilterField) =>
  field === 'assignee' || field === 'reporter'

const OptionLabel = ({
  field,
  option,
  pinned,
}: {
  field: FilterField
  option: FilterOption
  pinned: boolean
}) => {
  if (field === 'status') {
    return (
      <span className={`${styles.filterLozenge} ${styles[`filterLozenge-${option.category ?? 'new'}`] ?? ''}`}>
        {option.label}
      </span>
    )
  }

  return (
    <>
      {isPerson(field) && !pinned && (
        <span className={styles.filterAvatar} aria-hidden>
          {option.label.charAt(0).toUpperCase()}
        </span>
      )}
      <span className={styles.filterOptionText}>{option.label}</span>
    </>
  )
}

export const FilterOptions = ({
  field,
  value,
  onChange,
  unavailableReason,
}: FilterProps & { field: FilterField }) => {
  const [search, setSearch] = useState('')
  const { options, retry } = useFilterOptions(unavailableReason ? null : field, search)
  const { label, pinned, remoteSearch } = FIELD_CONFIG[field]
  const selected = value.selected[field] ?? []

  const isSelected = (option: FilterOption) =>
    selected.some((item) => item.value === option.value)

  const toggle = (option: FilterOption) => {
    const next = isSelected(option)
      ? selected.filter((item) => item.value !== option.value)
      : [...selected, option]
    onChange({ ...value, selected: { ...value.selected, [field]: next } })
  }

  const loaded = !unavailableReason && options.state === 'ready' ? options.options : []
  const isPinned = (option: FilterOption) =>
    pinned.some((item) => item.value === option.value)
  // ticked earlier but not in the list right now, e.g. a person found by
  // searching. kept visible so they can be unticked
  const selectedElsewhere = selected.filter(
    (option) =>
      !isPinned(option) && !loaded.some((item) => item.value === option.value),
  )

  const visible = [
    ...pinned.filter((option) => matches(option, search)),
    ...selectedElsewhere.filter((option) => matches(option, search)),
    ...(remoteSearch ? loaded : loaded.filter((option) => matches(option, search))),
  ]

  return (
    <>
      <label className={styles.filterSearch}>
        <FilterIcon name='search' />
        <input
          type='text'
          value={search}
          placeholder={`Search ${label.toLowerCase()}`}
          aria-label={`Search ${label.toLowerCase()}`}
          onChange={(event) => setSearch(event.target.value)}
        />
      </label>

      <div className={styles.filterOptions}>
        {visible.map((option) => (
          <label className={styles.filterOption} key={option.value}>
            <input
              type='checkbox'
              checked={isSelected(option)}
              onChange={() => toggle(option)}
            />
            <OptionLabel field={field} option={option} pinned={isPinned(option)} />
          </label>
        ))}

        {unavailableReason && (
          <div className={styles.filterMessage}>Jira field options are unavailable in preview.</div>
        )}

        {!unavailableReason && options.state === 'loading' && (
          <div className={styles.filterMessage}>Loading…</div>
        )}

        {!unavailableReason && options.state === 'error' && (
          <div className={styles.filterMessage} role='alert'>
            Couldn't load {label.toLowerCase()}: {options.message}
            <Button appearance='subtle' spacing='compact' onClick={retry}>
              Retry
            </Button>
          </div>
        )}

        {!unavailableReason && options.state === 'ready' && visible.length === 0 && (
          <div className={styles.filterMessage}>No matches found.</div>
        )}
      </div>
    </>
  )
}
