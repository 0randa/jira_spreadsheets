// Atlaskit and React: toolbar controls, Sum popup state, and the injected query UI
import Button from '@atlaskit/button/default/button'
import { Popup as CompositionalPopup } from '@atlaskit/popup/compositional/popup'
import { PopupTrigger } from '@atlaskit/popup/compositional/popup-trigger'
import { PopupContent } from '@atlaskit/popup/compositional/popup-content'
import Select from '@atlaskit/select/default'
import { token } from '@atlaskit/tokens'
import Tooltip from '@atlaskit/tooltip'
import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'

// Local styles: toolbar layout and button presentation
import styles from './SpreadsheetToolbar.module.css'
import IconButton from '@atlaskit/button/icon/button'
import { AlignCenterIcon, AlignLeftIcon, AlignRightIcon, BoldIcon, BorderIcon, CopyIconExp, FillColourIcon, ItalicsIcon, MoreIcon, PasteIcon, RedoIconExp, StrikethroughIcon, UndoIconExp } from '../workbook/icons'
import { SumIcon, TextColourIcon } from './ToolbarIcons'
import { AUTO_SUM_FUNCTIONS } from './autoSum'
import type { AutoSumFunction } from './autoSum'
import { visibleGroupCount } from './toolbarOverflow'
import type { BorderLines, CellPosition, FontProperty, HAlign } from '../grid/types'
import { BorderMenuIcon } from './BorderMenuIcon'
import DropdownMenu from '@atlaskit/dropdown-menu/dropdown-menu';
import DropdownItem from '@atlaskit/dropdown-menu/dropdown-menu-item';
import DropdownItemGroup from '@atlaskit/dropdown-menu/dropdown-menu-item-group';

/** The font size picker's options, in px. */
const textSizes = [8, 9, 10, 11, 12, 14, 16, 18, 24, 36].map((size) => ({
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
const borderOptionGroups: { label: string; lines: BorderLines | null; inside?: boolean }[][] = [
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
const textColours = [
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
const fillColours = [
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

/**
 * What the toolbar's owner gives it.
 * the selected cell, a callback for each control,
 * and the query control to show at the end
 */
type Props = {
  selectedCell: React.MutableRefObject<CellPosition | null>
  onToggleFormatting: (position: CellPosition, formatting: FontProperty, font: string | null, fontSize: number | null, fontColor: string | null) => void
  // null clears the fill
  onSetFillColor: (position: CellPosition, fillColor: string | null) => void
  onSetAlign: (position: CellPosition, hAlign: HAlign) => void
  // null clears every side; inside also draws the lines between selected cells
  onSetBorder: (position: CellPosition, lines: BorderLines | null, inside: boolean) => void
  onUndo: () => void
  onRedo: () => void
  selectedFont: (position: CellPosition | null) => string | null | undefined
  selectedSize: (position: CellPosition | null) => number | null | undefined
  selectedAlign: (position: CellPosition | null) => HAlign | null
  queryControl: ReactNode
  onCopy: () => void
  onPaste: () => void
  // writes =FN(range) for the Sum button's picked function
  onAutoSum: (fn: AutoSumFunction) => void
  // true on Sprint Capacity sheets, which only keep the font; the other format controls and Sum are greyed out
  isCapacity?: boolean
  // false on sheets that can't save formatting yet (From Jira); the format controls are greyed out
  canFormat?: boolean
}

/**
 * Reads a swatch's colour as a #RRGGBB hex code.
 * swatches use theme tokens, so this reads the colour the browser drew
 *
 * @param button the clicked swatch
 * @returns its background colour as hex
 * @throws if the browser's colour isn't rgb() or rgba()
 */
const resolvedSwatchColor = (button: HTMLButtonElement) => {
  const color = getComputedStyle(button).backgroundColor
  const channels = color.match(/[\d.]+/g)?.slice(0, 3).map(Number)
  if (!channels || channels.length !== 3) {
    throw new Error(`this colour is not supported: ${color}`)
  }
  return `#${channels.map(channel => Math.round(channel).toString(16).padStart(2, '0')).join('')}`
}

/** The ⋮ button's width, plus the separator after it (1px line and 4px margins). */
const moreButtonWidth = 32 + 9

/**
 * The toolbar above the grid.
 * undo/redo, copy/paste, font, text style, colours, borders, align, Sum
 * and the query control. it acts on the selected cell through the callbacks
 *
 * @param props see Props
 * @returns the toolbar row
 */
export function SpreadsheetToolbar({
  selectedCell,
  onToggleFormatting,
  onSetFillColor,
  onSetAlign,
  onSetBorder,
  onUndo,
  onRedo,
  selectedFont,
  selectedSize,
  selectedAlign,
  queryControl,
  onCopy,
  onPaste,
  onAutoSum,
  isCapacity = false,
  canFormat = true,
}: Props) {
  const [colourOpen, setColourOpen] = useState(false)
  const [fillOpen, setFillOpen] = useState(false)
  const [borderOpen, setBorderOpen] = useState(false)
  const [moreOpen, setMoreOpen] = useState(false)
  // starts with every group shown, so each one gets measured once
  const [visibleCount, setVisibleCount] = useState(6)
  const navbarRef = useRef<HTMLDivElement>(null)
  const queryRef = useRef<HTMLDivElement>(null)
  const groupRefs = useRef<(HTMLDivElement | null)[]>([])
  // each group's width from when it was last in the row
  const groupWidths = useRef<number[]>([])

  // when the toolbar or the query control changes size,
  // work out how many groups fit and fold the rest into ⋮
  useEffect(() => {
    const navbar = navbarRef.current
    const query = queryRef.current
    if (!navbar || !query) return

    const updateVisibleGroups = () => {
      const style = getComputedStyle(navbar)
      const gap = parseFloat(style.columnGap)
      for (let index = 0; index < groupRefs.current.length; index++) {
        const group = groupRefs.current[index]
        if (group) groupWidths.current[index] = group.getBoundingClientRect().width + gap
      }

      const padding = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight)
      const availableWidth = navbar.clientWidth - padding - query.getBoundingClientRect().width
      setVisibleCount(visibleGroupCount(groupWidths.current, availableWidth, moreButtonWidth + gap * 2))
    }

    const observer = new ResizeObserver(updateVisibleGroups)
    observer.observe(navbar)
    observer.observe(query)
    return () => observer.disconnect()
  }, [])

  /**
   * Changes one font setting on the selected cell.
   * does nothing when no cell is selected
   *
   * @param formatting which font setting to change
   * @param font the new font, only for fontFamily
   * @param fontSize the new size, only for fontSize
   * @param fontColor the new colour, only for fontColor
   */
  const toggleFormatting = (formatting: FontProperty, font: string | null, fontSize: number | null, fontColor: string | null) => {
    const position = selectedCell.current
    if (position) onToggleFormatting(position, formatting, font, fontSize, fontColor)
  }

  /**
   * Sets the selected cell's font.
   *
   * @param font the font name, e.g. Arial
   */
  const setFont = (font: string) => {
    const position = selectedCell.current
    if (position) {
      onToggleFormatting(position, 'fontFamily', font, null, null)
    }
  }

  /**
   * Sets the selected cell's font size.
   *
   * @param fontSize the size in px
   */
  const setFontSize = (fontSize: number) => {
    const position = selectedCell.current
    if (position) {
      onToggleFormatting(position, 'fontSize', null, fontSize, null)
    }
  }

  /**
   * Sets the selected cell's text colour to the clicked swatch, then closes the popup.
   *
   * @param event the swatch click
   * @throws if the swatch's colour can't be read
   */
  const setFontColor = (event: React.MouseEvent<HTMLButtonElement>) => {
    toggleFormatting('fontColor', null, null, resolvedSwatchColor(event.currentTarget))
    setColourOpen(false)
  }

  /**
   * Sets the selected cell's fill to the clicked swatch, then closes the popup.
   *
   * @param event the swatch click
   * @throws if the swatch's colour can't be read
   */
  const setFillColor = (event: React.MouseEvent<HTMLButtonElement>) => {
    const position = selectedCell.current
    if (position) onSetFillColor(position, resolvedSwatchColor(event.currentTarget))
    setFillOpen(false)
  }

  /**
   * Clears the selected cell's fill, then closes the popup.
   * no fill means the cell follows the theme's background
   */
  const clearFillColor = () => {
    const position = selectedCell.current
    if (position) onSetFillColor(position, null)
    setFillOpen(false)
  }

  /**
   * Sets the selected cell's text alignment.
   *
   * @param hAlign left, center or right
   */
  const setAlign = (hAlign: HAlign) => {
    const position = selectedCell.current
    if (position) onSetAlign(position, hAlign)
  }

  /**
   * Applies a Borders option to the selected cells, then closes the popup.
   *
   * @param lines the sides to draw and their style, or null for No Border
   * @param inside true for All Borders, which also draws the lines between cells
   */
  const setBorder = (lines: BorderLines | null, inside: boolean) => {
    const position = selectedCell.current
    if (position) onSetBorder(position, lines, inside)
    setBorderOpen(false)
  }

  // the align button shows the selected cell's alignment, left when it has none
  const currentAlign = selectedAlign(selectedCell.current)
  let alignIcon = AlignLeftIcon
  if (currentAlign === 'center') {
    alignIcon = AlignCenterIcon
  } else if (currentAlign === 'right') {
    alignIcon = AlignRightIcon
  }

  /** Undo/redo and copy/paste. */
  const historyControls = (
    <>
      {/* Undo and redo */}
      <IconButton
        appearance="subtle"
        icon={UndoIconExp}
        label="Undo action"
        isTooltipDisabled={false}
        onClick={onUndo}
      />
      <IconButton
        appearance="subtle"
        icon={RedoIconExp}
        label="Redo action"
        isTooltipDisabled={false}
        onClick={onRedo}
      />

      {/* Copy and paste */}
      <IconButton
        appearance="subtle"
        icon={CopyIconExp}
        label="Copy"
        isTooltipDisabled={false}
        onClick={onCopy}
      />
      <IconButton
        appearance="subtle"
        icon={PasteIcon}
        label="Paste"
        isTooltipDisabled={false}
        onClick={onPaste}
      />
    </>
  )

  /** The font menu and font size picker. */
  const fontControls = (
    <>
      {/* Font family dropdown */}
      <Tooltip content="Font">
        {canFormat ? <DropdownMenu
          trigger={selectedFont(selectedCell.current) ?? 'Arial'}
          shouldFitContainer
        >
          <DropdownItemGroup>
            <DropdownItem onClick={() => setFont('Arial')}>Arial</DropdownItem>
            <DropdownItem onClick={() => setFont('Georgia')}>Georgia</DropdownItem>
          </DropdownItemGroup>
        </DropdownMenu> : <Button isDisabled>Arial</Button>}
      </Tooltip>

      {/* Font size dropdown */}
      <Tooltip content="Font size">
        <div className={styles.fontSize}>
          <Select
            aria-label="Font size"
            options={textSizes}
            value={textSizes.find(o => o.value === selectedSize(selectedCell.current)) ?? textSizes[3]}
            spacing="compact"
            isSearchable={false}
            isDisabled={!canFormat || isCapacity}
            menuPortalTarget={document.body}
            styles={{ menuPortal: base => ({ ...base, zIndex: 9999 }) }}
            onChange={option => {
              if (option) setFontSize(option.value)
            }}
          />
        </div>
      </Tooltip>
    </>
  )

  /** Bold, italics, strikethrough and text colour. */
  const textStyleControls = (
    <>
      {/* Bold, italics and strikethrough */}
      <IconButton
        appearance="subtle"
        icon={BoldIcon}
        label="Bold"
        isTooltipDisabled={false}
        isDisabled={!canFormat || isCapacity}
        onClick={() => toggleFormatting('isBold', null, null, null)}
      />
      <IconButton
        appearance="subtle"
        icon={ItalicsIcon}
        label="Italics"
        isTooltipDisabled={false}
        isDisabled={!canFormat || isCapacity}
        onClick={() => toggleFormatting('isItalic', null, null, null)}
      />
      <IconButton
        appearance="subtle"
        icon={StrikethroughIcon}
        label="Strikethrough"
        isTooltipDisabled={false}
        isDisabled={!canFormat || isCapacity}
        onClick={() => toggleFormatting('isStrikethrough', null, null, null)}
      />

      {/* Text colour */}
      <CompositionalPopup isOpen={colourOpen} role="dialog">
        <PopupTrigger>
          {triggerProps => (
            <IconButton
              {...triggerProps}
              isSelected={colourOpen}
              onClick={() => setColourOpen(open => !open)}
              appearance="subtle"
              icon={TextColourIcon}
              label="Text Colour"
              isTooltipDisabled={false}
              isDisabled={!canFormat || isCapacity}
            />
          )}
        </PopupTrigger>
        {colourOpen && (
          <PopupContent
            onClose={() => setColourOpen(false)}
            placement="bottom-start"
            label="Text colour"
          >
            {() =>
              <div style={{ padding: token('space.200') }}>
                <b>Text colour</b>
                  <div className={styles.swatchGrid} role="group" aria-label="Text colour">
                    {textColours.map(text => (
                      <button
                        key={text.label}
                        className={styles.swatch}
                        style={{ backgroundColor: text.colour }}
                        aria-label={text.label}
                        aria-pressed="false"
                        onClick={setFontColor}
                      ></button>
                    ))}
                  </div>
              </div>
            }
          </PopupContent>
        )}
      </CompositionalPopup>
    </>
  )

  /** Fill colour and borders. */
  const colourControls = (
    <>
      {/* Fill colour */}
      <CompositionalPopup isOpen={fillOpen} role="dialog">
        <PopupTrigger>
          {triggerProps => (
            <IconButton
              {...triggerProps}
              isSelected={fillOpen}
              onClick={() => setFillOpen(open => !open)}
              appearance="subtle"
              icon={FillColourIcon}
              label="Fill colour"
              isTooltipDisabled={false}
              isDisabled={!canFormat || isCapacity}
            />
          )}
        </PopupTrigger>
        {fillOpen && (
          <PopupContent
            onClose={() => setFillOpen(false)}
            placement="bottom-start"
            label="Fill colour"
          >
            {() =>
              <div style={{ padding: token('space.200') }}>
                {/* like Excel: No fill first, then the colour rows */}
                <button type="button" className={styles.noFillRow} onClick={clearFillColor}>
                  <span className={styles.noFillMark} aria-hidden="true" />
                  No fill
                </button>
                <div className={`${styles.swatchGrid} ${styles.fillGrid}`} role="group" aria-label="Fill colour">
                  {fillColours.map(fill => (
                    <button
                      key={fill.label}
                      className={styles.swatch}
                      style={{ backgroundColor: fill.colour }}
                      aria-label={fill.label}
                      onClick={setFillColor}
                    ></button>
                  ))}
                </div>
              </div>
            }
          </PopupContent>
        )}
      </CompositionalPopup>

      {/* Borders: icon-only buttons, one row per group, names on hover */}
      <CompositionalPopup isOpen={borderOpen} role="dialog">
        <PopupTrigger>
          {triggerProps => (
            <IconButton
              {...triggerProps}
              isSelected={borderOpen}
              onClick={() => setBorderOpen(open => !open)}
              appearance="subtle"
              icon={BorderIcon}
              label="Borders"
              isTooltipDisabled={false}
              isDisabled={!canFormat || isCapacity}
            />
          )}
        </PopupTrigger>
        {borderOpen && (
          <PopupContent
            onClose={() => setBorderOpen(false)}
            placement="bottom-start"
            label="Borders"
          >
            {() =>
              <div className={styles.borderGrid} role="group" aria-label="Borders">
                {borderOptionGroups.map((group, groupIndex) => (
                  <div key={groupIndex} className={styles.borderRow}>
                    {group.map(option => (
                      <Tooltip key={option.label} content={option.label}>
                        {tooltipProps => (
                          <button
                            {...tooltipProps}
                            className={styles.borderOption}
                            aria-label={option.label}
                            onClick={() => setBorder(option.lines, option.inside ?? false)}
                          >
                            <BorderMenuIcon lines={option.lines} />
                          </button>
                        )}
                      </Tooltip>
                    ))}
                  </div>
                ))}
              </div>
            }
          </PopupContent>
        )}
      </CompositionalPopup>
    </>
  )

  /** The text align menu. */
  const alignControls = (
    <>
      {/* Text align */}
      {canFormat && !isCapacity ? <DropdownMenu<HTMLButtonElement>
        trigger={({ triggerRef, ...triggerProps }) => (
          <IconButton
            {...triggerProps}
            ref={triggerRef}
            appearance="subtle"
            icon={alignIcon}
            label="Text align"
            isTooltipDisabled={false}
          />
        )}
      >
        <DropdownItemGroup>
          <DropdownItem elemBefore={<AlignLeftIcon label="" />} onClick={() => setAlign('left')}>Align left</DropdownItem>
          <DropdownItem elemBefore={<AlignCenterIcon label="" />} onClick={() => setAlign('center')}>Align centre</DropdownItem>
          <DropdownItem elemBefore={<AlignRightIcon label="" />} onClick={() => setAlign('right')}>Align right</DropdownItem>
        </DropdownItemGroup>
      </DropdownMenu> : <IconButton appearance="subtle" icon={AlignLeftIcon} label="Text align" isTooltipDisabled={false} isDisabled />}
    </>
  )

  /** The Sum button and its popup. */
  const sumControl = (
    <>
      {/* Sum menu */}
      <DropdownMenu<HTMLButtonElement>
        trigger={({ triggerRef, ...triggerProps }) => (
          <IconButton
            {...triggerProps}
            ref={triggerRef}
            appearance="subtle"
            icon={SumIcon}
            label="Sum"
            isTooltipDisabled={false}
            isDisabled={!canFormat || isCapacity}
          />
        )}
      >
        <DropdownItemGroup>
          {AUTO_SUM_FUNCTIONS.map(item => (
            <DropdownItem key={item.fn} onClick={() => onAutoSum(item.fn)}>{item.label}</DropdownItem>
          ))}
        </DropdownItemGroup>
      </DropdownMenu>
    </>
  )

  /** The formatting groups, in toolbar order. ones that don't fit fold into ⋮ from the right. */
  const foldingGroups = [
    { key: 'history', content: historyControls },
    { key: 'font', content: fontControls },
    { key: 'text-style', content: textStyleControls },
    { key: 'colour', content: colourControls },
    { key: 'align', content: alignControls },
    { key: 'sum', content: sumControl },
  ]
  const shownGroups = foldingGroups.slice(0, visibleCount)
  const foldedGroups = foldingGroups.slice(visibleCount)

  // each group carries the separator after it, so its measured width includes it
  return (
    <div className={styles.navbar} ref={navbarRef}>
      {shownGroups.map((group, index) => (
        <div key={group.key} className={styles.group} ref={element => { groupRefs.current[index] = element }}>
          {group.content}
          <span className={styles.separator} aria-hidden />
        </div>
      ))}

      {/* More tools: the groups that don't fit */}
      {foldedGroups.length > 0 && (
        <>
          <CompositionalPopup isOpen={moreOpen} role="dialog">
            <PopupTrigger>
              {triggerProps => (
                <IconButton
                  {...triggerProps}
                  isSelected={moreOpen}
                  onClick={() => setMoreOpen(open => !open)}
                  appearance="subtle"
                  icon={MoreIcon}
                  label="More tools"
                  isTooltipDisabled={false}
                />
              )}
            </PopupTrigger>
            {moreOpen && (
              <PopupContent
                onClose={() => setMoreOpen(false)}
                placement="bottom-end"
                label="More tools"
              >
                {() =>
                  <div className={styles.moreMenu}>
                    {foldedGroups.map(group => (
                      <div key={group.key} className={styles.group}>
                        {group.content}
                        <span className={styles.separator} aria-hidden />
                      </div>
                    ))}
                  </div>
                }
              </PopupContent>
            )}
          </CompositionalPopup>
          <span className={styles.separator} aria-hidden />
        </>
      )}

      {/* JQL control: always in the row */}
      <div className={styles.group} ref={queryRef}>
        {queryControl}
      </div>
    </div>
  )
}
