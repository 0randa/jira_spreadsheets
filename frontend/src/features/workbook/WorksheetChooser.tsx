import { useEffect, useRef, useState } from 'react'
import Button from '@atlaskit/button/default/button'
import { ArrowLeftIcon } from './icons'
import { Pressable, xcss } from '@atlaskit/primitives'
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

type Props = {
  onBack?: () => void
  onCreateBlank?: () => void
  onCreateSprint?: (sprintId: number) => void
  isPending?: boolean
  creationBlocked?: boolean
}

export function WorksheetChooser({
  onBack,
  onCreateBlank,
  onCreateSprint,
  isPending = false,
  creationBlocked = false,
}: Props) {
  const [unavailable, setUnavailable] = useState<string | null>(null)
  const headingRef = useRef<HTMLHeadingElement>(null)

  useEffect(() => { headingRef.current?.focus() }, [unavailable])

  const back = () => { if (!isPending) { if (unavailable) setUnavailable(null); else onBack?.() } }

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
      {(unavailable || onBack) && <div className={styles.back}>
        <Button isDisabled={isPending} appearance="subtle" iconBefore={ArrowLeftIcon} onClick={back}>Back</Button>
      </div>}
      <div className={styles.content}>
        <h2 id="worksheet-chooser-heading" ref={headingRef} tabIndex={-1} className={styles.heading}>
          {unavailable ? 'Not yet available' : 'Start your spreadsheet'}
        </h2>
        <p className={styles.description}>
          {unavailable
            ? `${unavailable} creation is not yet available. Your existing worksheet is unchanged.`
            : 'Pick a template, import a CSV file, or start from scratch.'}
        </p>
        {!unavailable && (
          <div className={styles.cards}>
            {worksheetOptions.map((option) => (
              <Pressable
                key={option.id}
                isDisabled={isPending || (option.id === 'blank' && creationBlocked)}
                xcss={cardStyles}
                data-card-colour={option.colour}
                aria-label={option.name}
                aria-describedby={`worksheet-description-${option.id}`}
                onClick={() => {
                  if (option.id === 'blank' && onCreateBlank) {
                    onCreateBlank()
                  } else if (option.id === 'sprint' && onCreateSprint) {
                    onCreateSprint(1) // change later
                  } else {
                    setUnavailable(option.name)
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
