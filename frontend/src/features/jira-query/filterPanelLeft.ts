/** Gap kept between the Filter panel and the window's edges, in px. */
const windowMargin = 16

/**
 * Where the Filter panel's left edge goes, relative to the Filter button.
 * it opens under the button, but moves left when it would run
 * past the window's right edge, and never past the left edge
 *
 * @param buttonLeft the button's left edge, in px from the window's left
 * @param panelWidth the panel's width, in px
 * @param windowWidth the window's width, in px
 * @returns the panel's offset from the button's left edge, in px
 */
export function filterPanelLeft(buttonLeft: number, panelWidth: number, windowWidth: number): number {
  const rightLimit = windowWidth - windowMargin
  let left = 0
  if (buttonLeft + panelWidth > rightLimit) {
    left = rightLimit - panelWidth - buttonLeft
  }
  // a panel wider than the room left would now hang off the left edge, so pin it there
  if (buttonLeft + left < windowMargin) {
    left = windowMargin - buttonLeft
  }
  return left
}
