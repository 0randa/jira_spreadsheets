import type { Ref } from 'react'
import Button from '@atlaskit/button/default/button'
import IconButton from '@atlaskit/button/icon/button'
import { AddIcon } from './icons'
import styles from './WorksheetTabs.module.css'

type Props = {
  sheet: { id: string; name: string } | null
  isChoosing: boolean
  onOpenSheet: () => void
  onAdd: () => void
  sheetButtonRef: Ref<HTMLButtonElement>
}

export function WorksheetTabs({ sheet, isChoosing, onOpenSheet, onAdd, sheetButtonRef }: Props) {
  return (
    <nav className={styles.bar} aria-label="Worksheets">
      <div className={styles.tabs}>
        {sheet && (
          <Button
            ref={sheetButtonRef}
            appearance="subtle"
            isSelected={!isChoosing}
            aria-current={!isChoosing ? 'page' : undefined}
            aria-controls="worksheet-content"
            onClick={onOpenSheet}
          >
            {sheet.name}
          </Button>
        )}
        <IconButton
          appearance="subtle"
          icon={AddIcon}
          label="Add worksheet"
          isSelected={isChoosing}
          aria-expanded={isChoosing}
          aria-controls="worksheet-content"
          onClick={onAdd}
        />
      </div>
      {sheet && <span className={styles.count}>1 sheet</span>}
    </nav>
  )
}
