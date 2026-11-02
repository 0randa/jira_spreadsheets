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
import { BoldIcon, CopyIconExp, ItalicsIcon, PasteIcon, RedoIconExp, UndoIconExp } from '../workbook/icons'
import type { CellFormatting, CellPosition } from '../grid/types'

const textSizes = [8, 9, 10, 11, 12, 14, 16, 18, 24, 36].map((size) => ({
  label: String(size),
  value: size,
}))

type Props = {
  selectedCell: React.MutableRefObject<CellPosition | null>
  onToggleFormatting: (position: CellPosition, formatting: keyof CellFormatting) => void
  queryControl: ReactNode
  onCopy: () => void
  onPaste: () => void
  isCapacity?: boolean
}

export function SpreadsheetToolbar({ selectedCell, onToggleFormatting, queryControl, onCopy, onPaste, isCapacity=false }: Props) {
  const [sumOpen, setSumOpen] = useState(false)

  const toggleFormatting = (formatting: keyof CellFormatting) => {
    const position = selectedCell.current
    if (position) onToggleFormatting(position, formatting)
  }

  return (
    <div className={styles.navbar}>
      <IconButton appearance="subtle" icon={UndoIconExp} label="Undo action" />
      <IconButton appearance="subtle" icon={RedoIconExp} label="Redo action" />
      <IconButton appearance="subtle" icon={CopyIconExp} label="Copy" onClick={onCopy} />
      <IconButton appearance="subtle" icon={PasteIcon} label="Paste" onClick={onPaste}/>
      <IconButton appearance="subtle" icon={BoldIcon} label="Bold" onClick={() => toggleFormatting('isBold')} isDisabled={isCapacity}/>
      <IconButton appearance="subtle" icon={ItalicsIcon} label="Italics" onClick={() => toggleFormatting('isItalic')} isDisabled={isCapacity}/>

      <div className={styles.fontSize}>
        <Select
          aria-label="Font size"
          options={textSizes}
          defaultValue={textSizes[3]}
          spacing="compact"
          isSearchable={false}
          menuPortalTarget={document.body}
          isDisabled={isCapacity}
          styles={{ menuPortal: (base) => ({ ...base, zIndex: 9999 }) }}
          onChange={(option) => {
            if (option) console.log('Font size:', option.value)
          }}
        />
      </div>
      <div className={styles.buttonStyle}>
        <Button appearance="subtle" aria-label="Font colour" isDisabled={isCapacity}>
          <img src={fontColour} alt="" width={15} height={15} />
        </Button>
      </div>
      {queryControl}
      <Popup
        isOpen={sumOpen}
        onClose={() => setSumOpen(false)}
        content={() => <div style={{ padding: token('space.200') }}>Content</div>}
        trigger={(triggerProps) => (
          <Button {...triggerProps} aria-label="Sum" isSelected={sumOpen} isDisabled={isCapacity} onClick={() => setSumOpen(!sumOpen)}>
            <img src={sum} alt="" width={10} height={15} />
          </Button>
        )}
        placement="bottom-start"
      />
    </div>
  )
}
