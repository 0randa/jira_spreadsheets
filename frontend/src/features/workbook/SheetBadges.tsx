import type { SheetType } from '../../../../shared/api'
import { GridIcon, SprintIcon, WorkItemIcon } from './icons'
import styles from './WorkbookShell.module.css'

/**
 * The header pill for each sheet type: its name, as on the chooser cards, and icon.
 * an imported CSV is just an editable grid once it's in, so it reads as Blank Grid
 */
const sheetTypePills: Record<SheetType, { name: string; Icon: typeof GridIcon }> = {
  blank: { name: 'Blank Grid', Icon: GridIcon },
  from_jira: { name: 'From Jira', Icon: WorkItemIcon },
  sprint_capacity: { name: 'Sprint Capacity Planning', Icon: SprintIcon },
  import_csv: { name: 'Blank Grid', Icon: GridIcon },
}

/**
 * Props for the header badges.
 *
 * @property sheetType the open sheet's type, or null with no sheet open
 * @property sprintText a capacity sheet's sprint, '' for other sheets
 * @property isChoosing true while the worksheet chooser is open
 */
type Props = {
  sheetType: SheetType | null
  sprintText: string
  isChoosing: boolean
}

/**
 * The badges next to the header title.
 * what kind of sheet this is, and for capacity sheets their sprint
 *
 * @param props see Props
 * @returns the type pill and sprint lozenge, or nothing
 */
export function SheetBadges({ sheetType, sprintText, isChoosing }: Props) {
  // the chooser isn't a sheet yet, so it gets no pills even though the old tab stays active underneath
  if (!sheetType || isChoosing) return null

  const typePill = sheetTypePills[sheetType]
  return (
    <div className={styles.sheetBadges}>
      <span className={styles.typePill}>
        <typePill.Icon label="" />
        {typePill.name}
      </span>
      {sprintText && (
        <span className={styles.sprintLozenge} title={sprintText} aria-label={`Sprint: ${sprintText}`}>
          {sprintText}
        </span>
      )}
    </div>
  )
}
