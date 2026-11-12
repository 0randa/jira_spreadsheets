/**
 * How many toolbar groups fit in the row, counting from the left.
 * if they don't all fit, room is kept for the ⋮ button
 * that holds the rest
 *
 * @param groupWidths each group's width in px, in toolbar order
 * @param availableWidth the room the groups can use, in px
 * @param moreButtonWidth the room the ⋮ button needs, in px
 * @returns how many groups to show in the row
 */
export function visibleGroupCount(groupWidths: number[], availableWidth: number, moreButtonWidth: number): number {
  let totalWidth = 0
  for (const width of groupWidths) {
    totalWidth += width
  }
  if (totalWidth <= availableWidth) return groupWidths.length

  // not everything fits, so the ⋮ button needs room too
  const roomForGroups = availableWidth - moreButtonWidth
  let usedWidth = 0
  let count = 0
  for (const width of groupWidths) {
    if (usedWidth + width > roomForGroups) break
    usedWidth += width
    count++
  }
  return count
}
