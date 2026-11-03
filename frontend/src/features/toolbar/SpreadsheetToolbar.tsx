// Atlaskit and React: toolbar controls, Sum popup state, and the injected query UI
import Button from '@atlaskit/button/default/button'
import { Popup } from '@atlaskit/popup/popup'
import Select from '@atlaskit/select/default'
import { token } from '@atlaskit/tokens'
import { useState } from 'react'
import type { ReactNode } from 'react'

// Frontend assets: images for the existing toolbar controls
import fontColour from '@/assets/font-colour.png'
import sum from '@/assets/sum.png'

// Local styles: toolbar layout and button presentation
import styles from './SpreadsheetToolbar.module.css'
import IconButton from '@atlaskit/button/icon/button'
import { BoldIcon, CopyIconExp, ItalicsIcon, PasteIcon, RedoIconExp, StrikethroughIcon, UndoIconExp } from '../workbook/icons'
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
  onToggleFormatting: (position: CellPosition, formatting: keyof CellFormatting, font: string | null, fontSize: number | null) => void
  onUndo: () => void
  onRedo: () => void
  selectedFont: (position: CellPosition | null) => string | null | undefined
  selectedSize: (position: CellPosition | null) => number | null | undefined
  queryControl: ReactNode
  // false on sheets that can't save formatting yet (From Jira); the format controls are greyed out
  canFormat?: boolean
}

export function SpreadsheetToolbar({ selectedCell, onToggleFormatting, onUndo, onRedo, selectedFont, selectedSize, queryControl, canFormat = true }: Props) {
  const [sumOpen, setSumOpen] = useState(false)

  const toggleFormatting = (formatting: keyof CellFormatting, font: string | null, fontSize: number | null) => {
    const position = selectedCell.current
    if (position) onToggleFormatting(position, formatting, font, fontSize)
  }

  const setFont = (font: string) => {
    const position = selectedCell.current
    if (position) {
      onToggleFormatting(position, 'fontFamily', font, null)
    }
  }

  const setFontSize = (fontSize: number) => {
    const position = selectedCell.current
    if (position) {
      onToggleFormatting(position, 'fontSize', null, fontSize)
    }
  }

  // const handleColorChange = (e: ChangeEvent<HTMLInputElement>) => {
  //   const newColour = e.target.value;
  // }

  return (
    <div className={styles.navbar}>
      {/* undo button */}
      <IconButton appearance="subtle" icon={UndoIconExp} label="Undo action" onClick={onUndo}/>

      {/* redo button */}
      <IconButton appearance="subtle" icon={RedoIconExp} label="Redo action" onClick={onRedo}/>

      {/* font family dropdown */}
      {canFormat ? <DropdownMenu trigger={selectedFont(selectedCell.current) ?? 'Arial'} shouldFitContainer>
        <DropdownItemGroup >
          <DropdownItem onClick={() => setFont("Arial")}>Arial</DropdownItem>
          <DropdownItem onClick={() => setFont("Georgia")}>Georgia</DropdownItem>
        </DropdownItemGroup>
      </DropdownMenu> : <Button isDisabled>Arial</Button>}

      {/* font size dropdown */}
      <Select
        aria-label="Font size"
        options={textSizes}
        // defaultValue={selectedSize(selectedCell.current) ?? textSizes[3]}
        value={textSizes.find(o => o.value === selectedSize(selectedCell.current)) ?? textSizes[3]}
        spacing="compact"
        isSearchable={true}
        isDisabled={!canFormat}
        menuPortalTarget={document.body}
        // styles={{ menuPortal: (base) => ({ ...base, zIndex: 9999 }) }}
        onChange={(option) => {
          // if (typeof option === 'number') setFontSize(option)
          if (option) setFontSize(option.value)
        }}
      />

      {/* copy and paste buttons */}
      <IconButton appearance="subtle" icon={CopyIconExp} label="Copy" />
      <IconButton appearance="subtle" icon={PasteIcon} label="Paste" />

      {/* bold, italics, and strikethrough buttons */}
      <IconButton appearance="subtle" icon={BoldIcon} label="Bold" isDisabled={!canFormat} onClick={() => toggleFormatting('isBold', null, null)} />
      <IconButton appearance="subtle" icon={ItalicsIcon} label="Italics" isDisabled={!canFormat} onClick={() => toggleFormatting('isItalic', null, null)} />
      <IconButton appearance="subtle" icon={StrikethroughIcon} label="Strikethrough" isDisabled={!canFormat} onClick={() => toggleFormatting('isStrikethrough', null, null)} />

      {/* font colour button */}
      <div className={styles.buttonStyle}>
        <Button appearance="subtle" aria-label="Font colour" isDisabled={!canFormat}>
          <img src={fontColour} alt="" width={15} height={15} />
        </Button>
      </div>

      {/* <div className="spreadsheet-toolbar" style={{ display: 'flex', gap: '10px', alignItems: 'center' }}>
        <label htmlFor="font-color-picker" style={{ display: 'flex', alignItems: 'center', cursor: 'pointer' }}>
          <input
            id="font-color-picker"
            type="color"
            value={"#000000"}
            onChange={handleColorChange}
            style={{ marginLeft: '6px', border: 'none', cursor: 'pointer', background: 'none' }}
          />
        </label>
      </div> */}

      {/* jql button */}
      {queryControl}

      {/* sum button */}
      <Popup
        isOpen={sumOpen}
        onClose={() => setSumOpen(false)}
        content={() => <div style={{ padding: token('space.200') }}>Content</div>}
        trigger={(triggerProps) => (
          <Button {...triggerProps} aria-label="Sum" isSelected={sumOpen} onClick={() => setSumOpen(!sumOpen)}>
            <img src={sum} alt="" width={10} height={15} />
          </Button>
        )}
        placement="bottom-start"
      />
    </div>
  )
}
