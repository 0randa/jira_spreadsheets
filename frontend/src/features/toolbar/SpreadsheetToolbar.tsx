// Atlaskit and React: toolbar controls, Sum popup state, and the injected query UI
import Button from '@atlaskit/button/default/button'
import { Popup } from '@atlaskit/popup/popup'
import { Popup as CompositionalPopup } from '@atlaskit/popup/compositional/popup'
import { PopupTrigger } from '@atlaskit/popup/compositional/popup-trigger'
import { PopupContent } from '@atlaskit/popup/compositional/popup-content'
import Select from '@atlaskit/select/default'
import { token } from '@atlaskit/tokens'
import Tooltip from '@atlaskit/tooltip'
import { useState } from 'react'
import type { ReactNode } from 'react'

// Frontend assets: images for the existing toolbar controls
import sum from '@/assets/sum.png'

// Local styles: toolbar layout and button presentation
import styles from './SpreadsheetToolbar.module.css'
import IconButton from '@atlaskit/button/icon/button'
import { AlignCenterIcon, AlignLeftIcon, AlignRightIcon, BoldIcon, BorderIcon, CopyIconExp, FillColourIcon, ItalicsIcon, PasteIcon, RedoIconExp, StrikethroughIcon, TextColourIcon, UndoIconExp } from '../workbook/icons'
import type { BorderLines, CellPosition, FontProperty, HAlign } from '../grid/types'
import { BorderMenuIcon } from './BorderMenuIcon'
import DropdownMenu from '@atlaskit/dropdown-menu/dropdown-menu';
import DropdownItem from '@atlaskit/dropdown-menu/dropdown-menu-item';
import DropdownItemGroup from '@atlaskit/dropdown-menu/dropdown-menu-item-group';

const textSizes = [8, 9, 10, 11, 12, 14, 16, 18, 24, 36].map((size) => ({
  label: String(size),
  value: size,
}))

// the Borders menu, in its three groups. each option lists the sides it draws
// and their line style; sides it leaves out keep their current line
const borderOptionGroups: { label: string; lines: BorderLines | null }[][] = [
  [
    { label: 'Bottom Border', lines: { bottom: 'thin' } },
    { label: 'Top Border', lines: { top: 'thin' } },
    { label: 'Left Border', lines: { left: 'thin' } },
    { label: 'Right Border', lines: { right: 'thin' } },
  ],
  [
    // null clears every side
    { label: 'No Border', lines: null },
    { label: 'All Borders', lines: { top: 'thin', right: 'thin', bottom: 'thin', left: 'thin' } },
    // same as All Borders while the toolbar formats one cell at a time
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

// light cell backgrounds for the fill colour popup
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

type Props = {
  selectedCell: React.MutableRefObject<CellPosition | null>
  onToggleFormatting: (position: CellPosition, formatting: FontProperty, font: string | null, fontSize: number | null, fontColor: string | null) => void
  // null clears the fill
  onSetFillColor: (position: CellPosition, fillColor: string | null) => void
  onSetAlign: (position: CellPosition, hAlign: HAlign) => void
  // null clears every side
  onSetBorder: (position: CellPosition, lines: BorderLines | null) => void
  onUndo: () => void
  onRedo: () => void
  selectedFont: (position: CellPosition | null) => string | null | undefined
  selectedSize: (position: CellPosition | null) => number | null | undefined
  selectedAlign: (position: CellPosition | null) => HAlign | null
  queryControl: ReactNode
  onCopy: () => void
  onPaste: () => void
  // true on Sprint Capacity sheets, which only keep the font; the other format controls and Sum are greyed out
  isCapacity?: boolean
  // false on sheets that can't save formatting yet (From Jira); the format controls are greyed out
  canFormat?: boolean
}

const resolvedSwatchColor = (button: HTMLButtonElement) => {
  const color = getComputedStyle(button).backgroundColor
  const channels = color.match(/[\d.]+/g)?.slice(0, 3).map(Number)
  if (!channels || channels.length !== 3) {
    throw new Error(`this colour is not supported: ${color}`)
  }
  return `#${channels.map(channel => Math.round(channel).toString(16).padStart(2, '0')).join('')}`
}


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
  isCapacity = false,
  canFormat = true,
}: Props) {
  const [sumOpen, setSumOpen] = useState(false)
  const [colourOpen, setColourOpen] = useState(false)
  const [fillOpen, setFillOpen] = useState(false)

  const toggleFormatting = (formatting: FontProperty, font: string | null, fontSize: number | null, fontColor: string | null) => {
    const position = selectedCell.current
    if (position) onToggleFormatting(position, formatting, font, fontSize, fontColor)
  }

  const setFont = (font: string) => {
    const position = selectedCell.current
    if (position) {
      onToggleFormatting(position, 'fontFamily', font, null, null)
    }
  }

  const setFontSize = (fontSize: number) => {
    const position = selectedCell.current
    if (position) {
      onToggleFormatting(position, 'fontSize', null, fontSize, null)
    }
  }

  const setFontColor = (event: React.MouseEvent<HTMLButtonElement>) => {
    toggleFormatting('fontColor', null, null, resolvedSwatchColor(event.currentTarget))
    setColourOpen(false)
  }

  const setFillColor = (event: React.MouseEvent<HTMLButtonElement>) => {
    const position = selectedCell.current
    if (position) onSetFillColor(position, resolvedSwatchColor(event.currentTarget))
    setFillOpen(false)
  }

  // null means no fill, so the cell follows the theme's background
  const clearFillColor = () => {
    const position = selectedCell.current
    if (position) onSetFillColor(position, null)
    setFillOpen(false)
  }

  const setAlign = (hAlign: HAlign) => {
    const position = selectedCell.current
    if (position) onSetAlign(position, hAlign)
  }

  const setBorder = (lines: BorderLines | null) => {
    const position = selectedCell.current
    if (position) onSetBorder(position, lines)
  }

  // the align button shows the selected cell's alignment, left when it has none
  const currentAlign = selectedAlign(selectedCell.current)
  let alignIcon = AlignLeftIcon
  if (currentAlign === 'center') {
    alignIcon = AlignCenterIcon
  } else if (currentAlign === 'right') {
    alignIcon = AlignRightIcon
  }

  // const handleColorChange = (e: ChangeEvent<HTMLInputElement>) => {
  //   const newColour = e.target.value;
  // }

  return (
    <div className={styles.navbar}>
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

      <span className={styles.separator} aria-hidden />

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

      <span className={styles.separator} aria-hidden />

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

      {/* Font colour */}
      {/* <div className={styles.buttonStyle}>
        <Button appearance="subtle" aria-label="Font colour">
          <img src={fontColour} alt="" width={15} height={15} />
          <input type='color' style={{opacity: 0}}/>
        </Button>
      </div> */}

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
                    <button className={styles.swatch} style={{backgroundColor: token('color.text')}} aria-label="Default" aria-pressed="false" onClick={setFontColor}></button>
                    <button className={styles.swatch} style={{backgroundColor: token('color.text.accent.blue.bolder')}} aria-label="Blue bold" aria-pressed="false" onClick={setFontColor}></button>
                    <button className={styles.swatch} style={{backgroundColor: token('color.text.accent.teal.bolder')}} aria-label="Teal bold" aria-pressed="false" onClick={setFontColor}></button>
                    <button className={styles.swatch} style={{backgroundColor: token('color.text.accent.green.bolder')}} aria-label="Green bold" aria-pressed="false" onClick={setFontColor}></button>
                    <button className={styles.swatch} style={{backgroundColor: token('color.text.accent.lime.bolder')}} aria-label="Lime bold" aria-pressed="false" onClick={setFontColor}></button>
                    <button className={styles.swatch} style={{backgroundColor: token('color.text.accent.yellow.bolder')}} aria-label="Yellow bold" aria-pressed="false" onClick={setFontColor}></button>
                    <button className={styles.swatch} style={{backgroundColor: token('color.text.accent.orange.bolder')}} aria-label="Orange bold" aria-pressed="false" onClick={setFontColor}></button>
                    <button className={styles.swatch} style={{backgroundColor: token('color.text.accent.red.bolder')}} aria-label="Red bold" aria-pressed="false" onClick={setFontColor}></button>
                    <button className={styles.swatch} style={{backgroundColor: token('color.text.accent.magenta.bolder')}} aria-label="Magenta bold" aria-pressed="false" onClick={setFontColor}></button>
                    <button className={styles.swatch} style={{backgroundColor: token('color.text.accent.purple.bolder')}} aria-label="Purple bold" aria-pressed="false" onClick={setFontColor}></button>

                    <button className={styles.swatch} style={{backgroundColor: token('color.text.accent.gray')}} aria-label="Gray" aria-pressed="false" onClick={setFontColor}></button>
                    <button className={styles.swatch} style={{backgroundColor: token('color.text.accent.blue')}} aria-label="Blue" aria-pressed="false" onClick={setFontColor}></button>
                    <button className={styles.swatch} style={{backgroundColor: token('color.text.accent.teal')}} aria-label="Teal" aria-pressed="false" onClick={setFontColor}></button>
                    <button className={styles.swatch} style={{backgroundColor: token('color.text.accent.green')}} aria-label="Green" aria-pressed="false" onClick={setFontColor}></button>
                    <button className={styles.swatch} style={{backgroundColor: token('color.text.accent.lime')}} aria-label="Lime" aria-pressed="false" onClick={setFontColor}></button>
                    <button className={styles.swatch} style={{backgroundColor: token('color.text.accent.yellow')}} aria-label="Yellow" aria-pressed="false" onClick={setFontColor}></button>
                    <button className={styles.swatch} style={{backgroundColor: token('color.text.accent.orange')}} aria-label="Orange" aria-pressed="false" onClick={setFontColor}></button>
                    <button className={styles.swatch} style={{backgroundColor: token('color.text.accent.red')}} aria-label="Red" aria-pressed="false" onClick={setFontColor}></button>
                    <button className={styles.swatch} style={{backgroundColor: token('color.text.accent.magenta')}} aria-label="Magenta" aria-pressed="false" onClick={setFontColor}></button>
                    <button className={styles.swatch} style={{backgroundColor: token('color.text.accent.purple')}} aria-label="Purple" aria-pressed="false" onClick={setFontColor}></button>

                    <button className={styles.swatch} style={{backgroundColor: token('color.border.accent.gray.subtle')}} aria-label="Gray subtle" aria-pressed="false" onClick={setFontColor}></button>
                    <button className={styles.swatch} style={{backgroundColor: token('color.border.accent.blue.subtle')}} aria-label="Blue subtle" aria-pressed="false" onClick={setFontColor}></button>
                    <button className={styles.swatch} style={{backgroundColor: token('color.border.accent.teal.subtle')}} aria-label="Teal subtle" aria-pressed="false" onClick={setFontColor}></button>
                    <button className={styles.swatch} style={{backgroundColor: token('color.border.accent.green.subtle')}} aria-label="Green subtle" aria-pressed="false" onClick={setFontColor}></button>
                    <button className={styles.swatch} style={{backgroundColor: token('color.border.accent.lime.subtle')}} aria-label="Lime subtle" aria-pressed="false" onClick={setFontColor}></button>
                    <button className={styles.swatch} style={{backgroundColor: token('color.border.accent.yellow.subtle')}} aria-label="Yellow subtle" aria-pressed="false" onClick={setFontColor}></button>
                    <button className={styles.swatch} style={{backgroundColor: token('color.border.accent.orange.subtle')}} aria-label="Orange subtle" aria-pressed="false" onClick={setFontColor}></button>
                    <button className={styles.swatch} style={{backgroundColor: token('color.border.accent.red.subtle')}} aria-label="Red subtle" aria-pressed="false" onClick={setFontColor}></button>
                    <button className={styles.swatch} style={{backgroundColor: token('color.border.accent.magenta.subtle')}} aria-label="Magenta subtle" aria-pressed="false" onClick={setFontColor}></button>
                    <button className={styles.swatch} style={{backgroundColor: token('color.border.accent.purple.subtle')}} aria-label="Purple subtle" aria-pressed="false" onClick={setFontColor}></button>
                  </div>
              </div>
            }
          </PopupContent>
        )}
      </CompositionalPopup>

      <span className={styles.separator} aria-hidden />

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
                <b>Fill colour</b>
                <div className={styles.swatchGrid} role="group" aria-label="Fill colour">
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
                <Button appearance="subtle" onClick={clearFillColor}>No fill</Button>
              </div>
            }
          </PopupContent>
        )}
      </CompositionalPopup>

      {/* Borders */}
      {canFormat && !isCapacity ? <DropdownMenu<HTMLButtonElement>
        trigger={({ triggerRef, ...triggerProps }) => (
          <IconButton
            {...triggerProps}
            ref={triggerRef}
            appearance="subtle"
            icon={BorderIcon}
            label="Borders"
            isTooltipDisabled={false}
          />
        )}
      >
        {borderOptionGroups.map((group, groupIndex) => (
          <DropdownItemGroup
            key={groupIndex}
            title={groupIndex === 0 ? 'Borders' : undefined}
            hasSeparator={groupIndex > 0}
          >
            {group.map(option => (
              <DropdownItem
                key={option.label}
                elemBefore={<BorderMenuIcon lines={option.lines} />}
                onClick={() => setBorder(option.lines)}
              >
                {option.label}
              </DropdownItem>
            ))}
          </DropdownItemGroup>
        ))}
      </DropdownMenu> : <IconButton appearance="subtle" icon={BorderIcon} label="Borders" isTooltipDisabled={false} isDisabled />}

      <span className={styles.separator} aria-hidden />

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

      <span className={styles.separator} aria-hidden />

      {/* Sum popup */}
      <Tooltip content="Sum">
        <Popup
          isOpen={sumOpen}
          onClose={() => setSumOpen(false)}
          content={() => (
            <div style={{ padding: token('space.200') }}>Content</div>
          )}
          trigger={triggerProps => (
            <Button
              {...triggerProps}
              aria-label="Sum"
              isSelected={sumOpen}
              isDisabled={isCapacity}
              onClick={() => setSumOpen(!sumOpen)}
            >
              <img src={sum} alt="" width={10} height={15} />
            </Button>
          )}
          placement="bottom-start"
        />
      </Tooltip>

      <span className={styles.separator} aria-hidden />

      {/* JQL control */}
      {queryControl}
    </div>
  )
}
