/**
 * What IconButton passes to its icon.
 * label is empty when the button already has its own label
 */
type ToolbarIconProps = { label: string }

/**
 * The text colour button's icon: an A over a bar, like Google Sheets.
 * it fills the same height as Atlaskit's bold B, so the toolbar lines up
 *
 * @param props.label what screen readers say, or empty to hide it
 * @returns a 16px svg in the button's colour
 */
export function TextColourIcon({ label }: ToolbarIconProps) {
  return (
    <svg width={16} height={16} viewBox="0 0 16 16" fill="none" stroke="currentColor"
      role={label ? 'img' : undefined} aria-label={label || undefined} aria-hidden={label ? undefined : true}>
      <path d="M4 11 8 2l4 9M5.5 7.75h5" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" />
      <rect x={2} y={13} width={12} height={2} rx={0.5} fill="currentColor" stroke="none" />
    </svg>
  )
}

/**
 * The Sum button's icon: a Σ the same size as the other toolbar icons.
 *
 * @param props.label what screen readers say, or empty to hide it
 * @returns a 16px svg in the button's colour
 */
export function SumIcon({ label }: ToolbarIconProps) {
  return (
    <svg width={16} height={16} viewBox="0 0 16 16" fill="none" stroke="currentColor"
      role={label ? 'img' : undefined} aria-label={label || undefined} aria-hidden={label ? undefined : true}>
      <path d="M12 2.5H4L8.5 8 4 13.5h8" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}
