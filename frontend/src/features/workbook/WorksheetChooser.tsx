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
  onCreateFromJira?: () => void
  onImportCsv?: (file: File) => void
  isPending?: boolean
  creationBlocked?: boolean
}

export function WorksheetChooser({ onBack, onCreateBlank, onCreateFromJira, onImportCsv, isPending = false, creationBlocked = false }: Props) {
  const fileRef = useRef<HTMLInputElement>(null)
  const creators: Partial<Record<string, () => void>> = { blank: onCreateBlank, jira: onCreateFromJira }
  const isAvailable = (id: string) => Boolean(creators[id]) || (id === 'csv' && Boolean(onImportCsv))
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
      <input ref={fileRef} type="file" accept=".csv,text/csv" hidden onChange={(event) => {
        const file = event.target.files?.[0]
        // clear it so picking the same file again still fires onChange
        event.target.value = ''
        if (file) onImportCsv?.(file)
      }} />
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
                isDisabled={isPending || (isAvailable(option.id) && creationBlocked)}
                xcss={cardStyles}
                data-card-colour={option.colour}
                aria-label={option.name}
                aria-describedby={`worksheet-description-${option.id}`}
                onClick={() => {
                  // the CSV card opens the file picker; onImportCsv runs once a file is chosen
                  if (option.id === 'csv' && onImportCsv) { fileRef.current?.click(); return }
                  const create = creators[option.id]
                  if (create) create(); else setUnavailable(option.name)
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
