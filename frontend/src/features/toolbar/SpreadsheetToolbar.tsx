// Atlaskit and React: toolbar controls, Sum popup state, and the injected query UI
import Button from '@atlaskit/button/default/button'
import { Popup } from '@atlaskit/popup/popup'
import { Popup as CompositionalPopup } from '@atlaskit/popup/compositional/popup'
import { PopupTrigger } from '@atlaskit/popup/compositional/popup-trigger'
import { PopupContent } from '@atlaskit/popup/compositional/popup-content'
import Select from '@atlaskit/select/default'
import { token } from '@atlaskit/tokens'
import { useState } from 'react'
import type { ReactNode } from 'react'

// Frontend assets: images for the existing toolbar controls
import sum from '@/assets/sum.png'

// Local styles: toolbar layout and button presentation
import styles from './SpreadsheetToolbar.module.css'
import IconButton from '@atlaskit/button/icon/button'
import { BoldIcon, CopyIconExp, ItalicsIcon, PasteIcon, RedoIconExp, StrikethroughIcon, TextColourIcon, UndoIconExp } from '../workbook/icons'
import type { CellFormatting, CellPosition } from '../grid/types'
import DropdownMenu from '@atlaskit/dropdown-menu/dropdown-menu';
import DropdownItem from '@atlaskit/dropdown-menu/dropdown-menu-item';
import DropdownItemGroup from '@atlaskit/dropdown-menu/dropdown-menu-item-group';

const textSizes = [8, 9, 10, 11, 12, 14, 16, 18, 24, 36].map((size) => ({
  label: String(size),
  value: size,
}))

type Props = {
  selectedCell: React.MutableRefObject<CellPosition | null>
  onToggleFormatting: (position: CellPosition, formatting: keyof CellFormatting, font: string | null, fontSize: number | null, fontColor: string | null) => void
  onUndo: () => void
  onRedo: () => void
  selectedFont: (position: CellPosition | null) => string | null | undefined
  selectedSize: (position: CellPosition | null) => number | null | undefined
  queryControl: ReactNode
  onCopy: () => void
  onPaste: () => void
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
  onUndo,
  onRedo,
  selectedFont,
  selectedSize,
  queryControl,
  onCopy,
  onPaste,
  isCapacity = false,
  canFormat = true,
}: Props) {
  const [sumOpen, setSumOpen] = useState(false)
  const [colourOpen, setColourOpen] = useState(false)

  const toggleFormatting = (formatting: keyof CellFormatting, font: string | null, fontSize: number | null, fontColor: string | null) => {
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
        onClick={onUndo}
      />
      <IconButton
        appearance="subtle"
        icon={RedoIconExp}
        label="Redo action"
        onClick={onRedo}
      />

      {/* Copy and paste */}
      <IconButton
        appearance="subtle"
        icon={CopyIconExp}
        label="Copy"
        onClick={onCopy}
      />
      <IconButton
        appearance="subtle"
        icon={PasteIcon}
        label="Paste"
        onClick={onPaste}
      />

      {/* Font family dropdown */}
      {canFormat ? (
        <DropdownMenu
          trigger={selectedFont(selectedCell.current) ?? 'Arial'}
          shouldFitContainer
        >
          <DropdownItemGroup>
            <DropdownItem onClick={() => setFont('Arial')}>Arial</DropdownItem>
            <DropdownItem onClick={() => setFont('Georgia')}>Georgia</DropdownItem>
          </DropdownItemGroup>
        </DropdownMenu>
      ) : (
        <Button isDisabled>Arial</Button>
      )}

      {/* Font size dropdown */}
      <div className={styles.fontSize}>
        <Select
          aria-label="Font size"
          options={textSizes}
          value={
            textSizes.find(
              option => option.value === selectedSize(selectedCell.current)
            ) ?? textSizes[3]
          }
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

      {/* Bold, italics and strikethrough */}
      <IconButton
        appearance="subtle"
        icon={BoldIcon}
        label="Bold"
        isDisabled={!canFormat || isCapacity}
        onClick={() => toggleFormatting('isBold', null, null, null)}
      />
      <IconButton
        appearance="subtle"
        icon={ItalicsIcon}
        label="Italics"
        isDisabled={!canFormat || isCapacity}
        onClick={() => toggleFormatting('isItalic', null, null, null)}
      />
      <IconButton
        appearance="subtle"
        icon={StrikethroughIcon}
        label="Strikethrough"
        isDisabled={!canFormat || isCapacity}
        onClick={() => toggleFormatting('isStrikethrough', null, null, null)}
      />

      {/* Font colour */}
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
            {() => (
              <div style={{ padding: token('space.200') }}>
                <b>Text colour</b>
                <div className={styles.swatchGrid} role="group" aria-label="Text colour">
                  <button className={styles.swatch} style={{ backgroundColor: token('color.text') }} aria-label="Default" aria-pressed="false" onClick={setFontColor}></button>
                  <button className={styles.swatch} style={{ backgroundColor: token('color.text.accent.blue.bolder') }} aria-label="Blue bold" aria-pressed="false" onClick={setFontColor}></button>
                  <button className={styles.swatch} style={{ backgroundColor: token('color.text.accent.teal.bolder') }} aria-label="Teal bold" aria-pressed="false" onClick={setFontColor}></button>
                  <button className={styles.swatch} style={{ backgroundColor: token('color.text.accent.green.bolder') }} aria-label="Green bold" aria-pressed="false" onClick={setFontColor}></button>
                  <button className={styles.swatch} style={{ backgroundColor: token('color.text.accent.lime.bolder') }} aria-label="Lime bold" aria-pressed="false" onClick={setFontColor}></button>
                  <button className={styles.swatch} style={{ backgroundColor: token('color.text.accent.yellow.bolder') }} aria-label="Yellow bold" aria-pressed="false" onClick={setFontColor}></button>
                  <button className={styles.swatch} style={{ backgroundColor: token('color.text.accent.orange.bolder') }} aria-label="Orange bold" aria-pressed="false" onClick={setFontColor}></button>
                  <button className={styles.swatch} style={{ backgroundColor: token('color.text.accent.red.bolder') }} aria-label="Red bold" aria-pressed="false" onClick={setFontColor}></button>
                  <button className={styles.swatch} style={{ backgroundColor: token('color.text.accent.magenta.bolder') }} aria-label="Magenta bold" aria-pressed="false" onClick={setFontColor}></button>
                  <button className={styles.swatch} style={{ backgroundColor: token('color.text.accent.purple.bolder') }} aria-label="Purple bold" aria-pressed="false" onClick={setFontColor}></button>

                  <button className={styles.swatch} style={{ backgroundColor: token('color.text.accent.gray') }} aria-label="Gray" aria-pressed="false" onClick={setFontColor}></button>
                  <button className={styles.swatch} style={{ backgroundColor: token('color.text.accent.blue') }} aria-label="Blue" aria-pressed="false" onClick={setFontColor}></button>
                  <button className={styles.swatch} style={{ backgroundColor: token('color.text.accent.teal') }} aria-label="Teal" aria-pressed="false" onClick={setFontColor}></button>
                  <button className={styles.swatch} style={{ backgroundColor: token('color.text.accent.green') }} aria-label="Green" aria-pressed="false" onClick={setFontColor}></button>
                  <button className={styles.swatch} style={{ backgroundColor: token('color.text.accent.lime') }} aria-label="Lime" aria-pressed="false" onClick={setFontColor}></button>
                  <button className={styles.swatch} style={{ backgroundColor: token('color.text.accent.yellow') }} aria-label="Yellow" aria-pressed="false" onClick={setFontColor}></button>
                  <button className={styles.swatch} style={{ backgroundColor: token('color.text.accent.orange') }} aria-label="Orange" aria-pressed="false" onClick={setFontColor}></button>
                  <button className={styles.swatch} style={{ backgroundColor: token('color.text.accent.red') }} aria-label="Red" aria-pressed="false" onClick={setFontColor}></button>
                  <button className={styles.swatch} style={{ backgroundColor: token('color.text.accent.magenta') }} aria-label="Magenta" aria-pressed="false" onClick={setFontColor}></button>
                  <button className={styles.swatch} style={{ backgroundColor: token('color.text.accent.purple') }} aria-label="Purple" aria-pressed="false" onClick={setFontColor}></button>

                  <button className={styles.swatch} style={{ backgroundColor: token('color.border.accent.gray.subtle') }} aria-label="Gray subtle" aria-pressed="false" onClick={setFontColor}></button>
                  <button className={styles.swatch} style={{ backgroundColor: token('color.border.accent.blue.subtle') }} aria-label="Blue subtle" aria-pressed="false" onClick={setFontColor}></button>
                  <button className={styles.swatch} style={{ backgroundColor: token('color.border.accent.teal.subtle') }} aria-label="Teal subtle" aria-pressed="false" onClick={setFontColor}></button>
                  <button className={styles.swatch} style={{ backgroundColor: token('color.border.accent.green.subtle') }} aria-label="Green subtle" aria-pressed="false" onClick={setFontColor}></button>
                  <button className={styles.swatch} style={{ backgroundColor: token('color.border.accent.lime.subtle') }} aria-label="Lime subtle" aria-pressed="false" onClick={setFontColor}></button>
                  <button className={styles.swatch} style={{ backgroundColor: token('color.border.accent.yellow.subtle') }} aria-label="Yellow subtle" aria-pressed="false" onClick={setFontColor}></button>
                  <button className={styles.swatch} style={{ backgroundColor: token('color.border.accent.orange.subtle') }} aria-label="Orange subtle" aria-pressed="false" onClick={setFontColor}></button>
                  <button className={styles.swatch} style={{ backgroundColor: token('color.border.accent.red.subtle') }} aria-label="Red subtle" aria-pressed="false" onClick={setFontColor}></button>
                  <button className={styles.swatch} style={{ backgroundColor: token('color.border.accent.magenta.subtle') }} aria-label="Magenta subtle" aria-pressed="false" onClick={setFontColor}></button>
                  <button className={styles.swatch} style={{ backgroundColor: token('color.border.accent.purple.subtle') }} aria-label="Purple subtle" aria-pressed="false" onClick={setFontColor}></button>
                </div>
              </div>
            )}
          </PopupContent>
        )}
      </CompositionalPopup>

      {/* JQL control */}
      {queryControl}

      {/* Sum popup */}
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
    </div>
  )
}