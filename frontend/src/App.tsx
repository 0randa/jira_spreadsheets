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
import { refreshSheet } from './services/host';
import sum from './assets/sum.png'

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
  const [isRefreshing, setIsRefreshing] = useState(false)
  const [refreshMessage, setRefreshMessage] = useState('')

  const handleRefresh = async () => {
    if (isRefreshing) return;

    setIsRefreshing(true);
    setRefreshMessage('');

    try {
      const response = await refreshSheet();

      console.log('Refresh results:', response.results);

      setRefreshMessage('Refresh completed.');
    } catch (error) {
      console.error('Failed to refresh sheet:', error);
      setRefreshMessage('Refresh failed. Please try again.');
    } finally {
      setIsRefreshing(false);
    }
  };
  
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

        <Button
          appearance="primary"
          isDisabled={isRefreshing}
          onClick={handleRefresh}
        >
          {isRefreshing ? 'Refreshing...' : 'Refresh'}
        </Button>


        {refreshMessage && (
          <div role="status" style={{ padding: '4px 10px', fontSize: '12px' }}>
            {refreshMessage}
          </div>
        )}
        </div>

      <HotTable
        data={Array.from({ length: 40 }, () => Array(20).fill(''))}
        rowHeaders
        colHeaders
        width="100%"
        height={"100%"}
        colWidths={"120px"}
        licenseKey="non-commercial-and-evaluation"
        afterSelection={(row, col, row2, col2) => {
          console.log('Selected:', row, col, 'to', row2, col2);
        }}
      />
    </div>

  )
}

export default App