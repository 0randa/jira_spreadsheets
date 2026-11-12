import { useEffect, useRef, useState } from 'react'
import Button from '@atlaskit/button/default/button'
import Select from '@atlaskit/select'
import { ArrowLeftIcon } from './icons'
import { Pressable, xcss } from '@atlaskit/primitives'
import { listSprints } from '@/api/capacity'
import type { SprintOption } from '../../../../shared/api'
import styles from './WorksheetChooser.module.css'

// Keep the copy and preview colours together for easy UI refinement.
const worksheetOptions = [
  { id: 'blank', name: 'Blank Grid', description: 'Start with an empty spreadsheet.', colour: 'neutral' },
  { id: 'jira', name: 'From Jira', description: 'Create a table from work items in this project.', colour: 'blue' },
  { id: 'sprint', name: 'Sprint Capacity Planning', description: 'Plan and track your team’s capacity.', colour: 'purple' },
  { id: 'csv', name: 'Import CSV', description: 'Start from an existing CSV file.', colour: 'green' },
] as const

const cardStyles = xcss({
  display: 'flex',
  flexDirection: 'column',
  width: '100%',
  height: '100%',
  padding: 'space.0',
  textAlign: 'left',
  backgroundColor: 'elevation.surface',
  color: 'color.text',
  borderStyle: 'solid',
  borderWidth: 'border.width',
  borderColor: 'color.border',
  borderRadius: 'radius.large',
  ':active': { backgroundColor: 'elevation.surface.pressed' },
})
type SprintChoice = { label: string; value: number }

const sprintGroups = (sprints: SprintOption[]) =>
  (['active', 'future', 'closed'] as const)
    .map(state => ({
      label: state[0].toUpperCase() + state.slice(1),
      options: sprints.filter(sprint => sprint.state === state)
        .map(sprint => ({ label: sprint.name, value: sprint.id })),
    }))
    .filter(group => group.options.length > 0)

type Props = {
  onBack?: () => void
  onCreateBlank?: () => void
  onCreateSprint?: (sprintId: number) => void
  onCreateFromJira?: () => void
  onImportCsv?: (file: File) => void
  isPending?: boolean
  creationBlocked?: boolean
}

export function WorksheetChooser({ onBack, onCreateBlank, onCreateSprint, onCreateFromJira, onImportCsv, isPending = false, creationBlocked = false }: Props) {
  const fileRef = useRef<HTMLInputElement>(null)
  const creators: Partial<Record<string, () => void>> = { blank: onCreateBlank, jira: onCreateFromJira }
  const isAvailable = (id: string) => Boolean(creators[id])
    || (id === 'csv' && Boolean(onImportCsv))
    || (id === 'sprint' && Boolean(onCreateSprint))
  const [unavailable, setUnavailable] = useState<string | null>(null)
  const [pickingSprint, setPickingSprint] = useState(false)
  const [sprints, setSprints] = useState<SprintOption[] | null>(null)
  const [sprintError, setSprintError] = useState('')
  const [choice, setChoice] = useState<SprintChoice | null>(null)
  const headingRef = useRef<HTMLHeadingElement>(null)

  useEffect(() => { headingRef.current?.focus() }, [unavailable, pickingSprint])

  useEffect(() => {
    if (!pickingSprint) return
    let cancelled = false
    listSprints().then(
      response => {
        if (cancelled) return
        setSprints(response.sprints)
        const active = response.sprints.find(sprint => sprint.state === 'active')
        if (active) setChoice({ label: active.name, value: active.id })
      },
      (error: unknown) => { if (!cancelled) setSprintError(error instanceof Error ? error.message : 'Could not load sprints.') },
    )
    return () => { cancelled = true }
  }, [pickingSprint])

  const back = () => {
    if (isPending) return
    if (unavailable) setUnavailable(null)
    else if (pickingSprint) setPickingSprint(false)
    else onBack?.()
  }
  const showCards = !unavailable && !pickingSprint

  return (
    <section
      className={styles.chooser}
      aria-labelledby="worksheet-chooser-heading"
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.stopPropagation()
          back()
        }
      }}
    >
      <input ref={fileRef} type="file" accept=".csv,text/csv" hidden onChange={(event) => {
        const file = event.target.files?.[0]
        // clear it so picking the same file again still fires onChange
        event.target.value = ''
        if (file) onImportCsv?.(file)
      }} />
      {(unavailable || pickingSprint || onBack) && <div className={styles.back}>
        <Button isDisabled={isPending} appearance="subtle" iconBefore={ArrowLeftIcon} onClick={back}>Back</Button>
      </div>}
      <div className={styles.content}>
        <h2 id="worksheet-chooser-heading" ref={headingRef} tabIndex={-1} className={styles.heading}>
          {unavailable ? 'Not yet available' : pickingSprint ? 'Choose a sprint' : 'Start your spreadsheet'}
        </h2>
        <p className={styles.description}>
          {unavailable
            ? `${unavailable} creation is not yet available. Your existing worksheet is unchanged.`
            : pickingSprint
              ? 'The sprint is locked to this sheet. To plan another sprint, create another sheet.'
              : 'Pick a template, import a CSV file, or start from scratch.'}
        </p>
        {pickingSprint && (
          <div className={styles.sprintPicker}>
            {sprintError && (
              <p role="alert" className={`${styles.pickerMessage} ${styles.pickerError}`}>
                Couldn't load sprints: {sprintError}
              </p>
            )}
            {!sprints && !sprintError && <p role="status" className={styles.pickerMessage}>Loading sprints…</p>}
            {sprints?.length === 0 && (
              <p role="status" className={styles.pickerMessage}>No sprints found for this project's Scrum boards.</p>
            )}
            {sprints && sprints.length > 0 && (
              <>
                <label htmlFor="sprint-select" className={styles.pickerLabel}>Sprint</label>
                <Select
                  inputId="sprint-select"
                  placeholder="Select a sprint"
                  options={sprintGroups(sprints)}
                  value={choice}
                  isDisabled={isPending}
                  menuPortalTarget={document.body}
                  styles={{ menuPortal: (base) => ({ ...base, zIndex: 9999 }) }}
                  onChange={(option) => setChoice(option as SprintChoice | null)}
                />
              </>
            )}
            <Button appearance="primary" shouldFitContainer isDisabled={!choice || isPending}
              onClick={() => { if (choice) onCreateSprint?.(choice.value) }}>
              Create sheet
            </Button>
          </div>
        )}
        {showCards && (
          <div className={styles.cards}>
            {worksheetOptions.map((option) => (
              <Pressable
                key={option.id}
                isDisabled={isPending || (isAvailable(option.id) && creationBlocked)}
                xcss={cardStyles}
                data-card-colour={option.colour}
                aria-label={option.name}
                aria-describedby={`worksheet-description-${option.id}`}
                onClick={() => {
                  // the CSV card opens the file picker; onImportCsv runs once a file is chosen
                  if (option.id === 'csv' && onImportCsv) { fileRef.current?.click(); return }
                  if (option.id === 'sprint' && onCreateSprint) {
                    // reset here, not in the loading effect, so opening the picker renders once
                    setChoice(null)
                    setSprints(null)
                    setSprintError('')
                    setPickingSprint(true)
                  } else {
                    const create = creators[option.id]
                    if (create) create()
                    else setUnavailable(option.name)
                  }
                }}
              >
                <span className={`${styles.preview} ${styles[option.colour]}`} aria-hidden="true">
                  {Array.from({ length: 9 }, (_, index) => <span key={index} />)}
                </span>
                <span className={styles.cardCopy}>
                  <span className={styles.cardTitle}>{option.name}</span>
                  <span className={styles.cardDescription} id={`worksheet-description-${option.id}`}>
                    {option.description}
                  </span>
                </span>
              </Pressable>
            ))}
          </div>
        )}
      </div>
    </section>
  )
}