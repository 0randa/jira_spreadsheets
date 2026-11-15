// Option and palette data for the toolbar's pickers and popups
import { token } from '@atlaskit/tokens'
import type { BorderLines } from '../grid/types'

/** The font size picker's options, in px. */
export const textSizes = [8, 9, 10, 11, 12, 14, 16, 18, 24, 36].map((size) => ({
  label: String(size),
  value: size,
}))

/**
 * The Borders menu, in its three groups.
 * each option lists the sides it draws and their line style;
 * on a range it draws only those edges of the range, like Excel.
 * sides it leaves out keep their current line,
 * and inside also draws the lines between the selected cells
 */
export const borderOptionGroups: { label: string; lines: BorderLines | null; inside?: boolean }[][] = [
  [
    { label: 'Bottom Border', lines: { bottom: 'thin' } },
    { label: 'Top Border', lines: { top: 'thin' } },
    { label: 'Left Border', lines: { left: 'thin' } },
    { label: 'Right Border', lines: { right: 'thin' } },
  ],
  [
    // null clears every side
    { label: 'No Border', lines: null },
    { label: 'All Borders', lines: { top: 'thin', right: 'thin', bottom: 'thin', left: 'thin' }, inside: true },
    { label: 'Outside Borders', lines: { top: 'thin', right: 'thin', bottom: 'thin', left: 'thin' } },
    { label: 'Thick Box Border', lines: { top: 'thick', right: 'thick', bottom: 'thick', left: 'thick' } },
  ],
  [
    { label: 'Bottom Double Border', lines: { bottom: 'double' } },
    { label: 'Thick Bottom Border', lines: { bottom: 'thick' } },
    { label: 'Top and Bottom Border', lines: { top: 'thin', bottom: 'thin' } },
    { label: 'Top and Thick Bottom Border', lines: { top: 'thin', bottom: 'thick' } },
    { label: 'Top and Double Bottom Border', lines: { top: 'thin', bottom: 'double' } },
  ],
]

/**
 * The text colour popup's swatches.
 * three rows of ten: bold, normal and subtle
 */
export const textColours = [
  { label: 'Default', colour: token('color.text') },
  { label: 'Blue bold', colour: token('color.text.accent.blue.bolder') },
  { label: 'Teal bold', colour: token('color.text.accent.teal.bolder') },
  { label: 'Green bold', colour: token('color.text.accent.green.bolder') },
  { label: 'Lime bold', colour: token('color.text.accent.lime.bolder') },
  { label: 'Yellow bold', colour: token('color.text.accent.yellow.bolder') },
  { label: 'Orange bold', colour: token('color.text.accent.orange.bolder') },
  { label: 'Red bold', colour: token('color.text.accent.red.bolder') },
  { label: 'Magenta bold', colour: token('color.text.accent.magenta.bolder') },
  { label: 'Purple bold', colour: token('color.text.accent.purple.bolder') },

  { label: 'Gray', colour: token('color.text.accent.gray') },
  { label: 'Blue', colour: token('color.text.accent.blue') },
  { label: 'Teal', colour: token('color.text.accent.teal') },
  { label: 'Green', colour: token('color.text.accent.green') },
  { label: 'Lime', colour: token('color.text.accent.lime') },
  { label: 'Yellow', colour: token('color.text.accent.yellow') },
  { label: 'Orange', colour: token('color.text.accent.orange') },
  { label: 'Red', colour: token('color.text.accent.red') },
  { label: 'Magenta', colour: token('color.text.accent.magenta') },
  { label: 'Purple', colour: token('color.text.accent.purple') },

  { label: 'Gray subtle', colour: token('color.border.accent.gray.subtle') },
  { label: 'Blue subtle', colour: token('color.border.accent.blue.subtle') },
  { label: 'Teal subtle', colour: token('color.border.accent.teal.subtle') },
  { label: 'Green subtle', colour: token('color.border.accent.green.subtle') },
  { label: 'Lime subtle', colour: token('color.border.accent.lime.subtle') },
  { label: 'Yellow subtle', colour: token('color.border.accent.yellow.subtle') },
  { label: 'Orange subtle', colour: token('color.border.accent.orange.subtle') },
  { label: 'Red subtle', colour: token('color.border.accent.red.subtle') },
  { label: 'Magenta subtle', colour: token('color.border.accent.magenta.subtle') },
  { label: 'Purple subtle', colour: token('color.border.accent.purple.subtle') },
]

/** The fill colour popup's swatches: light cell backgrounds. */
export const fillColours = [
  { label: 'Gray', colour: token('color.background.accent.gray.subtler') },
  { label: 'Blue', colour: token('color.background.accent.blue.subtler') },
  { label: 'Teal', colour: token('color.background.accent.teal.subtler') },
  { label: 'Green', colour: token('color.background.accent.green.subtler') },
  { label: 'Lime', colour: token('color.background.accent.lime.subtler') },
  { label: 'Yellow', colour: token('color.background.accent.yellow.subtler') },
  { label: 'Orange', colour: token('color.background.accent.orange.subtler') },
  { label: 'Red', colour: token('color.background.accent.red.subtler') },
  { label: 'Magenta', colour: token('color.background.accent.magenta.subtler') },
  { label: 'Purple', colour: token('color.background.accent.purple.subtler') },
]
