import { HotTable } from '@handsontable/react-wrapper'
import { registerAllModules } from 'handsontable/registry'
import 'handsontable/styles/handsontable.min.css'
import 'handsontable/styles/ht-theme-main.min.css'
import Button from '@atlaskit/button/default/button';
import paste from './assets/paste.png'
import copy from './assets/copy.png'
import ChevronDownIcon from '@atlaskit/icon/core/chevron-down';
import Select from '@atlaskit/select';
import { useState } from 'react';
import './App.css'
import fontColour from './assets/font-colour.png'
import { Popup } from '@atlaskit/popup/popup';
import { token } from '@atlaskit/tokens';
import sum from './assets/sum.png'
import { ROW_COUNT, COL_COUNT } from './sheet/types'
import { useSheet } from './sheet/useSheet'

registerAllModules()

const textSizes = [8, 9, 10, 11, 12, 14, 16, 18, 24, 36].map((size) => ({
  label: String(size),
  value: size,
}));

// const contentStyles = cssMap({
//   root: {
//     paddingInlineStart: token('space.200'),
//     paddingInlineEnd: token('space.200'),
//     paddingBlockStart: token('space.200'),
//     paddingBlockEnd: token('space.200'),
//   },
// });

console.log(ChevronDownIcon)

function App() {
  const [filter, setFilter] = useState(false)
  const [sumOpen, setSumOpen] = useState(false)
  const sheet = useSheet()
  
  return (
    <div className=''style={{ height: "100vh", backgroundColor: "#F8F8F8", border: "solid 1px #e5e5e5" }}>
      <div className='navbar'>
        <div className='buttonStyle'>
          <Button appearance="subtle">
            <img 
              src={copy}
              style={{ width: "15px", height: "15px" }}
            />
          </Button>
        </div>

        <div className='buttonStyle'>
          <Button appearance="subtle">
            <img 
              src={paste}
              style={{ width: "15px", height: "15px" }}
            />
          </Button>
        </div>

        <div className='buttonStyle'>
          <Button appearance="subtle"><b>B</b></Button>
        </div>

        <div className='buttonStyle'>
          <Button appearance="subtle"><i>I</i></Button>
        </div>

        <div style={{ width: 72 }}>
          <Select
            options={textSizes}
            defaultValue={textSizes[3]}
            spacing="compact"
            isSearchable={false}
            menuPortalTarget={document.body}
            styles={{
              menuPortal: (base) => ({ ...base, zIndex: 9999 }),
            }}
            onChange={(option) => {
              if (option) console.log('Font size:', option.value);
            }}
          />
        </div>

        <div className='buttonStyle'>
          <Button appearance="subtle">
            <img 
              className='imgStyle'
              src={fontColour}
              style={{ width: "15px", height: "15px" }}
            />
          </Button>
        </div>

        <Button isSelected={filter} appearance='subtle' onClick={() => setFilter(!filter)}>Filter</Button>

        <Popup
          // shouldRenderToParent
          isOpen={sumOpen}
          onClose={() => setSumOpen(false)}
          content={() => <div style={{ padding: token('space.200') }}>Content</div>}
          trigger={(triggerProps) => (
            <Button {...triggerProps} isSelected={sumOpen} onClick={() => setSumOpen(!sumOpen)}>
              <img src={sum} style={{ width: "10px", height: "15px" }}/>
            </Button>
          )}
          placement="bottom-start"
        />
      </div>


      {sheet.saveError && (
        <div className='saveError' role='alert'>
          Couldn't save some changes: {sheet.saveError}
          <Button appearance='subtle' spacing='compact' onClick={sheet.retrySave}>
            Retry
          </Button>
        </div>
      )}

      {sheet.load.state === 'loading' && (
        <div className='sheetMessage'>Loading sheet…</div>
      )}

      {sheet.load.state === 'error' && (
        <div className='sheetMessage' role='alert'>
          Couldn't load the sheet: {sheet.load.message}
          <Button appearance='subtle' spacing='compact' onClick={sheet.retryLoad}>
            Retry
          </Button>
        </div>
      )}

      {sheet.load.state === 'ready' && (
        <HotTable
          // made once on load, handsontable edits it in place
          data={sheet.load.grid}
          minRows={ROW_COUNT}
          maxRows={ROW_COUNT}
          minCols={COL_COUNT}
          maxCols={COL_COUNT}
          rowHeaders
          colHeaders
          width="100%"
          height={"100%"}
          colWidths={"120px"}
          licenseKey="non-commercial-and-evaluation"
          // jql cells stay read-only until -23 can edit them properly
          cells={(row, col) => ({ readOnly: sheet.isJql(row, col) })}
          afterChange={sheet.onAfterChange}
          afterSelection={(row, col, row2, col2) => {
            console.log('Selected:', row, col, 'to', row2, col2);
          }}
        />
      )}
    </div>
  )
}

export default App