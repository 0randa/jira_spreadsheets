import type { BorderLines, BorderStyle } from '../grid/types'

/** One side of a cell: top, right, bottom or left. */
type Side = keyof BorderLines

/**
 * Where each side's line sits in the 16px icon, and which way "inwards" is.
 */
const sideLines: Record<Side, { x1: number; y1: number; x2: number; y2: number; inX: number; inY: number }> = {
  top: { x1: 1.5, y1: 1.5, x2: 14.5, y2: 1.5, inX: 0, inY: 1 },
  right: { x1: 14.5, y1: 1.5, x2: 14.5, y2: 14.5, inX: -1, inY: 0 },
  bottom: { x1: 1.5, y1: 14.5, x2: 14.5, y2: 14.5, inX: 0, inY: -1 },
  left: { x1: 1.5, y1: 1.5, x2: 1.5, y2: 14.5, inX: 1, inY: 0 },
}

/**
 * Draws one side of the icon.
 * thick is a wider line, double is two thin lines
 *
 * @param props the side and its border style
 * @returns the svg line or lines for that side
 */
function SideLine({ side, style }: { side: Side; style: BorderStyle }) {
  const line = sideLines[side]
  if (style === 'double') {
    const gap = 2
    return (
      <>
        <line x1={line.x1} y1={line.y1} x2={line.x2} y2={line.y2} strokeWidth={1} />
        <line
          x1={line.x1 + line.inX * gap}
          y1={line.y1 + line.inY * gap}
          x2={line.x2 + line.inX * gap}
          y2={line.y2 + line.inY * gap}
          strokeWidth={1}
        />
      </>
    )
  }

  const width = style === 'thick' ? 2.5 : 1
  return <line x1={line.x1} y1={line.y1} x2={line.x2} y2={line.y2} strokeWidth={width} />
}

/**
 * The small picture next to a Borders menu option.
 * a faint dotted square stands for the cell,
 * and the sides the option draws are solid on top
 *
 * @param props lines is the border style for each side, or null for none
 * @returns the 16px svg icon
 */
export function BorderMenuIcon({ lines }: { lines: BorderLines | null }) {
  const sides: Side[] = ['top', 'right', 'bottom', 'left']

  return (
    <svg width={16} height={16} viewBox="0 0 16 16" stroke="currentColor" fill="none" aria-hidden>
      <rect x={1.5} y={1.5} width={13} height={13} strokeWidth={1} strokeDasharray="1 2" opacity={0.5} />
      {sides.map(side => {
        const style = lines?.[side]
        if (!style) return null
        return <SideLine key={side} side={side} style={style} />
      })}
    </svg>
  )
}
