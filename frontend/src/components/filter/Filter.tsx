import { useEffect, useRef, useState } from 'react'
import Button from '@atlaskit/button/default/button'
import {
  EXTRA_FIELDS,
  FIELD_CONFIG,
  countActiveFields,
} from './fields'
import type { FilterField, FilterOption, FilterState } from './types'
import { useFilterOptions } from './useFilterOptions'
import './Filter.css'

type Props = {
  value: FilterState
  onChange: (next: FilterState) => void
}

type JqlTabProps = {
  onRunJql: (jql: string) => Promise<void>
}

type PopupProps = Props & JqlTabProps & {
  isApplying: boolean
  onApply: () => void
}

type Tab = 'basic' | 'jql'

// glyphs copied from @atlaskit/icon/core. its components can't be imported
// here, the default import comes through as the module object, not the icon
const GLYPHS = {
  add: 'M8.75 1.5v5.75h5.75v1.5H8.75v5.75h-1.5V8.75H1.5v-1.5h5.75V1.5z',
  chevronDown:
    'm14.53 6.03-6 6a.75.75 0 0 1-1.004.052l-.056-.052-6-6 1.06-1.06L8 10.44l5.47-5.47z',
  cross:
    'M13.53 3.53 9.06 8l4.47 4.47-1.06 1.06L8 9.06l-4.47 4.47-1.06-1.06L6.94 8 2.47 3.53l1.06-1.06L8 6.94l4.47-4.47z',
  search:
    'M7 2.5a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9M1 7a6 6 0 1 1 10.74 3.68l3.29 3.29-1.06 1.06-3.29-3.29A6 6 0 0 1 1 7',
}

const Icon = ({ name }: { name: keyof typeof GLYPHS }) => (
  <svg className='filterIcon' viewBox='0 0 16 16' aria-hidden>
    <path fill='currentColor' fillRule='evenodd' clipRule='evenodd' d={GLYPHS[name]} />
  </svg>
)

// what the right-hand side is showing: a field's choices, the list of
// fields that can be added, or nothing yet
type Pane = FilterField | 'add' | null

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
      <span className={`filterLozenge filterLozenge-${option.category ?? 'new'}`}>
        {option.label}
      </span>
    )
  }

  return (
    <>
      {isPerson(field) && !pinned && (
        <span className='filterAvatar' aria-hidden>
          {option.label.charAt(0).toUpperCase()}
        </span>
      )}
      <span className='filterOptionText'>{option.label}</span>
    </>
  )
}

const FieldOptions = ({
  field,
  value,
  onChange,
}: Props & { field: FilterField }) => {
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
      <label className='filterSearch'>
        <Icon name='search' />
        <input
          type='text'
          value={search}
          placeholder={`Search ${label.toLowerCase()}`}
          aria-label={`Search ${label.toLowerCase()}`}
          onChange={(event) => setSearch(event.target.value)}
        />
      </label>

      <div className='filterOptions'>
        {visible.map((option) => (
          <label className='filterOption' key={option.value}>
            <input
              type='checkbox'
              checked={isSelected(option)}
              onChange={() => toggle(option)}
            />
            <OptionLabel field={field} option={option} pinned={isPinned(option)} />
          </label>
        ))}

        {options.state === 'loading' && (
          <div className='filterMessage'>Loading…</div>
        )}

        {options.state === 'error' && (
          <div className='filterMessage' role='alert'>
            Couldn't load {label.toLowerCase()}: {options.message}
            <Button appearance='subtle' spacing='compact' onClick={retry}>
              Retry
            </Button>
          </div>
        )}

        {options.state === 'ready' && visible.length === 0 && (
          <div className='filterMessage'>No matches found.</div>
        )}
      </div>
    </>
  )
}

const BasicTab = ({ value, onChange }: Props) => {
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
      fields: value.fields.filter((item) => item !== field),
      selected,
    })
    if (pane === field) setPane(null)
  }

  return (
    <div className='filterBody'>
      <div className='filterFields'>
        <div className='filterFieldList'>
          {value.fields.map((field) => {
            const count = value.selected[field]?.length ?? 0
            return (
              <div
                className={`filterField${pane === field ? ' isActive' : ''}`}
                key={field}
              >
                <button
                  type='button'
                  className='filterFieldName'
                  aria-current={pane === field}
                  onClick={() => setPane(field)}
                >
                  {FIELD_CONFIG[field].label}
                  {count > 0 && <span className='filterCount'>{count}</span>}
                </button>
                {EXTRA_FIELDS.includes(field) && (
                  <button
                    type='button'
                    className='filterFieldRemove'
                    aria-label={`Remove ${FIELD_CONFIG[field].label}`}
                    onClick={() => removeField(field)}
                  >
                    <Icon name='cross' />
                  </button>
                )}
              </div>
            )
          })}

          {addable.length > 0 && (
            <button
              type='button'
              className={`filterAddField${pane === 'add' ? ' isActive' : ''}`}
              onClick={() => setPane('add')}
            >
              <Icon name='add' />
              Add field
            </button>
          )}
        </div>

        <button
          type='button'
          className='filterClear'
          onClick={() => onChange({ ...value, selected: {} })}
        >
          Clear all
        </button>
      </div>

      <div className='filterPane'>
        {pane === null && (
          <div className='filterMessage'>
            Select a field to start creating a filter.
          </div>
        )}

        {pane === 'add' && (
          <div className='filterOptions'>
            {addable.map((field) => (
              <button
                type='button'
                className='filterOption'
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
          <FieldOptions key={pane} field={pane} value={value} onChange={onChange} />
        )}
      </div>
    </div>
  )
}


const JqlTab = ({ onRunJql }: JqlTabProps) => {
  const [jql, setJql] = useState('')
  const [isRunning, setIsRunning] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const handleRun = async () => {
    const query = jql.trim()

    if (!query) {
      setError('Enter a JQL query before running it.')
      return
    }

    setIsRunning(true)
    setError(null)

    try {
      await onRunJql(query)
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'The query could not be run. Please try again.',
      )
    } finally {
      setIsRunning(false)
    }
  }

  return (
    <div className="filterJql">
      <label className="filterJqlLabel" htmlFor="raw-jql">
        JQL query
      </label>

      <textarea
        id="raw-jql"
        className="filterJqlEditor"
        value={jql}
        onChange={(event) => {
          setJql(event.target.value)
          if (error) setError(null)
        }}
        placeholder="e.g. project = MYPROJECT AND status = Done"
        rows={5}
        spellCheck={false}
        disabled={isRunning}
      />

      {error && (
        <div className="filterMessage" role="alert">
          {error}
        </div>
      )}

      {isRunning && (
        <div className="filterMessage" role="status">
          Running query…
        </div>
      )}

      <div className="filterJqlActions">
        <Button
          appearance="primary"
          type='button'
          onClick={handleRun}
          isDisabled={isRunning || !jql.trim()}
        >
          {isRunning ? 'Running…' : 'Run query'}
        </Button>
      </div>
    </div>
  )
}

const FilterPanel = ({
  value,
  onChange,
  onRunJql,
  onTabChange,
}: Props &
  JqlTabProps & {
    onTabChange: (tab: Tab) => void
  }) => {
  const [tab, setTab] = useState<Tab>('basic')

  return (
    <div className="filterPanel">
      <div className="filterHeader">
        <div className="filterTabs" role="tablist">
          {(['basic', 'jql'] as const).map((item) => (
            <button
              type="button"
              role="tab"
              key={item}
              aria-selected={tab === item}
              className={`filterTab${tab === item ? ' isActive' : ''}`}
              onClick={() => {
                setTab(item)
                onTabChange(item)
              }}
            >
              {item === 'basic' ? 'Basic' : 'JQL'}
            </button>
          ))}
        </div>

        <button type="button" className="filterSaved" disabled>
          Saved filters
          <Icon name="chevronDown" />
        </button>
      </div>

      {tab === 'basic' ? (
        <BasicTab value={value} onChange={onChange} />
      ) : (
        <JqlTab onRunJql={onRunJql} />
      )}
    </div>
  )
}

/** The toolbar's Filter button and the Jira-style filter builder it opens. */
/** The toolbar's Filter button and the Jira-style filter builder it opens. */
export const FilterPopup = ({
  value,
  onChange,
  onRunJql,
  isApplying,
  onApply,
}: PopupProps) => {
  const [isOpen, setIsOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const count = countActiveFields(value)
  const [activeTab, setActiveTab] = useState<'basic' | 'jql'>('basic')

  useEffect(() => {
    if (!isOpen) return

    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) {
        setIsOpen(false)
      }
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsOpen(false)
    }

    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)

    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [isOpen])

  return (
    <div className="filterRoot" ref={rootRef}>
      <Button
        appearance="subtle"
        aria-expanded={isOpen}
        aria-haspopup="dialog"
        isSelected={isOpen || count > 0}
        onClick={() => setIsOpen(!isOpen)}
      >
        Filter
        {count > 0 && <span className="filterCount">{count}</span>}
      </Button>

      {isOpen && (
        <div className="filterPopup" role="dialog" aria-label="Filter">
          <FilterPanel
            value={value}
            onChange={onChange}
            onRunJql={async (jql) => {
              await onRunJql(jql)
              setIsOpen(false)
            }}
            onTabChange={setActiveTab}
          />

          {activeTab === 'basic' && (
            <div className="filterFooter">
              <Button
                appearance="primary"
                isDisabled={isApplying}
                onClick={onApply}
              >
                {isApplying ? 'Applying…' : 'Apply'}
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}