import { useEffect, useRef, useState } from 'react'
import Button from '@atlaskit/button/default/button'
import Select from '@atlaskit/select'
import { ArrowLeftIcon } from './icons'
import { Pressable, xcss } from '@atlaskit/primitives'
import { listSprints } from '@/api/capacity'
import { errorMessage } from '@/utils'
import type { SprintOption } from '../../../../shared/api'
import { defaultSprintChoice, sprintGroups } from './sprintChoices'
import type { SprintChoice } from './sprintChoices'
import styles from './WorksheetChooser.module.css'

/** The four new-sheet cards: copy and preview colour live together here. */
const worksheetOptions = [
  { id: 'blank', name: 'Blank Grid', description: 'Start with an empty spreadsheet.', colour: 'neutral' },
  { id: 'jira', name: 'From Jira', description: 'Create a table from work items in this project.', colour: 'blue' },
  { id: 'sprint', name: 'Sprint Capacity Planning', description: 'Plan and track your team’s capacity.', colour: 'purple' },
  { id: 'csv', name: 'Import CSV', description: 'Start from an existing CSV file.', colour: 'green' },
] as const

/** Look of one card button. */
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

/** Props for the new-sheet chooser. A card with no handler shows the "not yet available" screen. */
type Props = {
  onBack?: () => void
  onCreateBlank?: () => void
  onCreateSprint?: (sprintId: number, sprintName: string) => void
  onCreateFromJira?: () => void
  onImportCsv?: (file: File) => void
  isPending?: boolean
  creationBlocked?: boolean
}

/**
 * The screen for starting a new worksheet.
 * Shows the type cards, or the sprint picker after the sprint card.
 *
 * @param props - see Props
 * @returns the chooser section
 */
export function WorksheetChooser({ onBack, onCreateBlank, onCreateSprint, onCreateFromJira, onImportCsv, isPending = false, creationBlocked = false }: Props) {
  const fileRef = useRef<HTMLInputElement>(null)
  const creators: Partial<Record<string, () => void>> = { blank: onCreateBlank, jira: onCreateFromJira }
  const isAvailable = (id: string) => Boolean(creators[id])
    || (id === 'csv' && Boolean(onImportCsv))
    || (id === 'sprint' && Boolean(onCreateSprint))
  const [unavailable, setUnavailable] = useState<string | null>(null)
  const [pickingSprint, setPickingSprint] = useState(false)
  const [sprints, setSprints] = useState<SprintOption[] | null>(null)
  const [usedSprintIds, setUsedSprintIds] = useState<number[]>([])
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
        setUsedSprintIds(response.usedSprintIds)
        setChoice(defaultSprintChoice(response.sprints, response.usedSprintIds))
      },
      (error: unknown) => { if (!cancelled) setSprintError(errorMessage(error, 'Could not load sprints.')) },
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

  // pick the heading and description for the current screen
  let heading = 'Start your spreadsheet'
  let description = 'Pick a template, import a CSV file, or start from scratch.'
  if (unavailable) {
    heading = 'Not yet available'
    description = `${unavailable} creation is not yet available. Your existing worksheet is unchanged.`
  } else if (pickingSprint) {
    heading = 'Choose a sprint'
    description = 'The sprint is locked to this sheet. To plan another sprint, create another sheet.'
  }

  /**
   * Runs the action for one card.
   *
   * @param option - the card that was clicked
   */
  const handleCardClick = (option: (typeof worksheetOptions)[number]) => {
    // the CSV card opens the file picker; onImportCsv runs once a file is chosen
    if (option.id === 'csv' && onImportCsv) {
      fileRef.current?.click()
      return
    }
    if (option.id === 'sprint' && onCreateSprint) {
      // reset here, not in the loading effect, so opening the picker renders once
      setChoice(null)
      setSprints(null)
      setSprintError('')
      setPickingSprint(true)
      return
    }
    const create = creators[option.id]
    if (create) {
      create()
      return
    }
    setUnavailable(option.name)
  }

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
          {heading}
        </h2>
        <p className={styles.description}>
          {description}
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
                  options={sprintGroups(sprints, usedSprintIds)}
                  value={choice}
                  isDisabled={isPending}
                  menuPortalTarget={document.body}
                  // Select has no z-index prop, and the portalled menu must sit above the chooser
                  // eslint-disable-next-line @atlaskit/design-system/no-unsafe-style-overrides
                  styles={{ menuPortal: (base) => ({ ...base, zIndex: 9999 }) }}
                  onChange={(option) => setChoice(option as SprintChoice | null)}
                />
              </>
            )}
            <Button appearance="primary" shouldFitContainer isDisabled={!choice || isPending}
              onClick={() => { if (choice) onCreateSprint?.(choice.value, choice.name) }}>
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
                onClick={() => handleCardClick(option)}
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
