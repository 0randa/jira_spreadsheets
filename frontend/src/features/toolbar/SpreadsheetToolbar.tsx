// Atlaskit and React: toolbar controls, Sum popup state, and the injected query UI
import Button from '@atlaskit/button/default/button'
import { Popup } from '@atlaskit/popup/popup'
import Select from '@atlaskit/select'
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
  onToggleFormatting: (position: CellPosition, formatting: keyof CellFormatting, font: string | null) => void
  onUndo: () => void
  onRedo: () => void
  queryControl: ReactNode
}

export function SpreadsheetToolbar({ selectedCell, onToggleFormatting, onUndo, onRedo, queryControl }: Props) {
  const [sumOpen, setSumOpen] = useState(false)
  const [chosen, setChosen] = useState("Arial");

  const toggleFormatting = (formatting: keyof CellFormatting, font: string | null) => {
    const position = selectedCell.current
    if (position) onToggleFormatting(position, formatting, font)
  }

  const setFont = (font: string) => {
    setChosen(font);
    toggleFormatting('fontFamily', font);
  }

  return (
    <div className={styles.navbar}>
      <IconButton appearance="subtle" icon={UndoIconExp} label="Undo action" onClick={onUndo}/>
      <IconButton appearance="subtle" icon={RedoIconExp} label="Redo action" onClick={onRedo}/>
      <DropdownMenu trigger={chosen}>
        <DropdownItemGroup >
          <DropdownItem onClick={() => setFont("Arial")}>Arial</DropdownItem>
          <DropdownItem onClick={() => setFont("Georgia")}>Georgia</DropdownItem>
        </DropdownItemGroup>
      </DropdownMenu>
      <IconButton appearance="subtle" icon={CopyIconExp} label="Copy" />
      <IconButton appearance="subtle" icon={PasteIcon} label="Paste" />
      <IconButton appearance="subtle" icon={BoldIcon} label="Bold" onClick={() => toggleFormatting('isBold', null)} />
      <IconButton appearance="subtle" icon={ItalicsIcon} label="Italics" onClick={() => toggleFormatting('isItalic', null)} />
      <IconButton appearance="subtle" icon={StrikethroughIcon} label="Strikethrough" onClick={() => toggleFormatting('isStrikethrough', null)} />

      <div className={styles.fontSize}>
        <Select
          aria-label="Font size"
          options={textSizes}
          defaultValue={textSizes[3]}
          spacing="compact"
          isSearchable={true}
          menuPortalTarget={document.body}
          styles={{ menuPortal: (base) => ({ ...base, zIndex: 9999 }) }}
          onChange={(option) => {
            if (option) console.log('Font size:', option.value)
          }}
        />
      </div>
      <div className={styles.buttonStyle}>
        <Button appearance="subtle" aria-label="Font colour">
          <img src={fontColour} alt="" width={15} height={15} />
        </Button>
      </div>
      {queryControl}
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
