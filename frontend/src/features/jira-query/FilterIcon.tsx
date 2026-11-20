// Local styles: shared sizing for filter-control glyphs
import styles from './QueryBuilder.module.css'

/** SVG path of each inline glyph the filter controls use. */
const GLYPHS = {
  add: 'M8.75 1.5v5.75h5.75v1.5H8.75v5.75h-1.5V8.75H1.5v-1.5h5.75V1.5z',
  chevronDown:
    'm14.53 6.03-6 6a.75.75 0 0 1-1.004.052l-.056-.052-6-6 1.06-1.06L8 10.44l5.47-5.47z',
  cross:
    'M13.53 3.53 9.06 8l4.47 4.47-1.06 1.06L8 9.06l-4.47 4.47-1.06-1.06L6.94 8 2.47 3.53l1.06-1.06L8 6.94l4.47-4.47z',
  search:
    'M7 2.5a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9M1 7a6 6 0 1 1 10.74 3.68l3.29 3.29-1.06 1.06-3.29-3.29A6 6 0 0 1 1 7',
}

/**
 * One of the filter controls' small icons, coloured like the text around it.
 *
 * @param props the icon's name
 * @returns the icon, hidden from screen readers
 */
export const FilterIcon = ({ name }: { name: keyof typeof GLYPHS }) => (
  <svg className={styles.filterIcon} viewBox='0 0 16 16' aria-hidden>
    <path fill='currentColor' fillRule='evenodd' clipRule='evenodd' d={GLYPHS[name]} />
  </svg>
)
