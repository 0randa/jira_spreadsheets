import Textfield from '@atlaskit/textfield'
import { useRef, useState } from 'react'
import type { KeyboardEvent } from 'react'

import { positionToReference } from '../grid/grid'
import type { CellPosition } from '../grid/types'
import { ROW_HEADER_WIDTH } from '../grid/types'
import styles from './FormulaBar.module.css'

/** Props for the formula bar. */
type Props = {
  // the selected cell, null when nothing is selected
  position: CellPosition | null
  // the selected cell's text as written, e.g. =SUM(A1:A3) rather than its result
  text: string
  // true for cells that can't be edited, e.g. From Jira's Jira columns
  isReadOnly?: boolean
  /**
   * Saves a changed edit on Enter or click-away, like typing in the cell.
   *
   * @param position the cell the edit started on
   * @param text the new text; empty clears the cell
   */
  onCommit: (position: CellPosition, text: string) => void
}

/**
 * The bar under the toolbar that shows and edits the selected cell's text.
 * Enter or clicking away saves, Escape cancels
 *
 * @param props see Props
 * @returns the text box
 */
export function FormulaBar({ position, text, isReadOnly = false, onCommit }: Props) {
  // what's typed while the box has focus. null means show the cell's own text
  const [draft, setDraft] = useState<string | null>(null)
  // the cell being edited, kept from when the box got focus. clicking another
  // cell selects it before this box loses focus, so the edit must not follow it
  const editingCell = useRef<CellPosition | null>(null)
  const cancelled = useRef(false)

  const startEditing = () => {
    editingCell.current = position
    cancelled.current = false
    setDraft(text)
  }

  const finishEditing = () => {
    const cell = editingCell.current
    if (!cancelled.current && cell && draft !== null && draft !== text) {
      onCommit(cell, draft)
    }
    editingCell.current = null
    setDraft(null)
  }

  // both keys just leave the box; finishEditing then saves or skips the edit
  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') {
      event.preventDefault()
      event.currentTarget.blur()
    } else if (event.key === 'Escape') {
      cancelled.current = true
      event.currentTarget.blur()
    }
  }

  let cellName = ''
  if (position) cellName = positionToReference(position)

  return (
    <div className={styles.formulaBar}>
      <span className={styles.cellName} style={{ width: ROW_HEADER_WIDTH }} aria-label="Selected cell">{cellName}</span>
      <span className={styles.fx} aria-hidden>fx</span>
      <div className={styles.input}>
        <Textfield
          aria-label="Cell contents"
          appearance="subtle"
          isCompact
          isDisabled={!position}
          isReadOnly={isReadOnly}
          value={draft ?? text}
          onFocus={startEditing}
          onChange={event => setDraft(event.currentTarget.value)}
          onBlur={finishEditing}
          onKeyDown={handleKeyDown}
        />
      </div>
    </div>
  )
}
