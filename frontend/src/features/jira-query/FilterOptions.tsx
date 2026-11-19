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

/**
 * Whether an option's label contains what was typed, ignoring case.
 *
 * @param option the option to check
 * @param search what was typed
 * @returns true when it matches
 */
const matches = (option: FilterOption, search: string) =>
  option.label.toLowerCase().includes(search.trim().toLowerCase())

/**
 * Whether a field's options are people, which get an avatar.
 *
 * @param field the filter field
 * @returns true for assignee and reporter
 */
const isPerson = (field: FilterField) =>
  field === 'assignee' || field === 'reporter'

/**
 * One option's label: a lozenge for a status, an avatar and name for people, plain text otherwise.
 *
 * @param props the field, the option and whether it's a pinned choice
 * @returns the label
 */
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

/**
 * A search box and the tickable options of one field.
 * ticked options stay listed even when a search hides them from the loaded list,
 * so they can still be unticked
 *
 * @param props the filter state, how to change it and the field to show
 * @returns the options list
 */
export const FilterOptions = ({
  field,
  value,
  onChange,
}: FilterProps & { field: FilterField }) => {
  const [search, setSearch] = useState('')
  const { options, retry } = useFilterOptions(field, search)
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

  const loaded = options.state === 'ready' ? options.options : []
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

        {options.state === 'loading' && (
          <div className={styles.filterMessage}>Loading…</div>
        )}

        {options.state === 'error' && (
          <div className={styles.filterMessage} role='alert'>
            Couldn't load {label.toLowerCase()}: {options.message}
            <Button appearance='subtle' spacing='compact' onClick={retry}>
              Retry
            </Button>
          </div>
        )}

        {options.state === 'ready' && visible.length === 0 && (
          <div className={styles.filterMessage}>No matches found.</div>
        )}
      </div>
    </>
  )
}
