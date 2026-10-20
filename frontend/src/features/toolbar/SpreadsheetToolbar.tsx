// Atlaskit and React: toolbar controls, Sum popup state, and the injected query UI
import Button from '@atlaskit/button/default/button'
import { Popup } from '@atlaskit/popup/popup'
import Select from '@atlaskit/select'
import { token } from '@atlaskit/tokens'
import { useState } from 'react'
import type { ReactNode } from 'react'

// Frontend assets: images for the existing toolbar controls
import copy from '@/assets/copy.png'
import fontColour from '@/assets/font-colour.png'
import paste from '@/assets/paste.png'
import sum from '@/assets/sum.png'

// Local styles: toolbar layout and button presentation
import styles from './SpreadsheetToolbar.module.css'

const textSizes = [8, 9, 10, 11, 12, 14, 16, 18, 24, 36].map((size) => ({
  label: String(size),
  value: size,
}))

type Props = {
  queryControl: ReactNode
  isRefreshing: boolean
  onRefresh: () => void
}

export function SpreadsheetToolbar({ queryControl, isRefreshing, onRefresh }: Props) {
  const [sumOpen, setSumOpen] = useState(false)

  return (
    <div className={styles.navbar}>
      <div className={styles.buttonStyle}>
        <Button appearance="subtle" aria-label="Copy">
          <img src={copy} alt="" width={15} height={15} />
        </Button>
      </div>
      <div className={styles.buttonStyle}>
        <Button appearance="subtle" aria-label="Paste">
          <img src={paste} alt="" width={15} height={15} />
        </Button>
      </div>
      <div className={styles.buttonStyle}>
        <Button appearance="subtle" aria-label="Bold"><b>B</b></Button>
      </div>
      <div className={styles.buttonStyle}>
        <Button appearance="subtle" aria-label="Italic"><i>I</i></Button>
      </div>
      <div className={styles.fontSize}>
        <Select
          aria-label="Font size"
          options={textSizes}
          defaultValue={textSizes[3]}
          spacing="compact"
          isSearchable={false}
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
      <div className={styles.refreshButtonContainer}>
        <Button appearance="subtle" isDisabled={isRefreshing} onClick={onRefresh}>
          <span className={styles.refreshButtonContent}>
            ↻ {isRefreshing ? 'Refreshing...' : 'Refresh'}
          </span>
        </Button>
      </div>
    </div>
  )
}
