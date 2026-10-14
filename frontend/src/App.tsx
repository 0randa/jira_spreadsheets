import { HotTable } from '@handsontable/react-wrapper'
import { registerAllModules } from 'handsontable/registry'
import 'handsontable/styles/handsontable.min.css'
import 'handsontable/styles/ht-theme-main.min.css'
import Button from '@atlaskit/button/default/button';
import paste from './assets/paste.png'
import copy from './assets/copy.png'
// import ChevronDownIcon from '@atlaskit/icon/core/chevron-down';
// import RefreshIcon from '@atlaskit/icon/core/refresh';
import Select from '@atlaskit/select';
import { useRef, useState, useEffect } from 'react';
import './App.css'
import fontColour from './assets/font-colour.png'
import { Popup } from '@atlaskit/popup/popup';
import { token } from '@atlaskit/tokens';
import { refreshSheet, runQuery } from './services/host';
import sum from './assets/sum.png'
import { ROW_COUNT, COL_COUNT } from './sheet/types'
import { useSheet } from './sheet/useSheet'
import { buildFilterJql, EMPTY_FILTER } from './components/filter/fields'
import { FilterPopup } from './components/filter/Filter'
import type { RunQueryResponse } from '../../shared/api'


registerAllModules()

const textSizes = [8, 9, 10, 11, 12, 14, 16, 18, 24, 36].map((size) => ({
  label: String(size),
  value: size,
}));

type FilterResult =
  | { state: 'loading' }
  | { state: 'success'; result: RunQueryResponse }
  | { state: 'error'; message: string }
  | null

function App() {
  const [filter, setFilter] = useState(EMPTY_FILTER)
  const [filterResult, setFilterResult] = useState<FilterResult>(null)
  const filterRequestRef = useRef(0)
  const selectedCellRef = useRef<{ rowIdx: number; colIdx: number } | null>(null)
  const [sumOpen, setSumOpen] = useState(false)
  const sheet = useSheet()
  const [isRefreshing, setIsRefreshing] = useState(false)
  const [refreshMessage, setRefreshMessage] = useState('')
  const hotRef = useRef<any>(null);
  const [selectedCell, setSelectedCell] = useState<{
    row: number
    col: number
  } | null>(null)

  const handleFilterChange = (next: typeof filter) => {
    filterRequestRef.current += 1
    setFilter(next)
    setFilterResult(null)
  }

  const handleApplyFilter = async () => {
    const selected = selectedCellRef.current
    const hot = hotRef.current?.hotInstance

    if (!selected) {
      setFilterResult({
        state: 'error',
        message: 'Select a spreadsheet cell first.',
      })
      return
    }

    if (!hot) {
      setFilterResult({
        state: 'error',
        message: 'Spreadsheet is not ready.',
      })
      return
    }

    const requestId = ++filterRequestRef.current
    const jql = buildFilterJql(filter)

    setFilterResult({ state: 'loading' })

    try {
      const result = await runQuery({
        metric: 'count',
        jql,
      })

      // Ignore stale results if the filter changed during execution.
      if (filterRequestRef.current !== requestId) return

      hot.setDataAtCell(
        selected.rowIdx,
        selected.colIdx,
        String(result.value),
        'jql-result',
      )

      sheet.enqueue([
        {
          rowIdx: selected.rowIdx,
          colIdx: selected.colIdx,
          kind: 'jql',
          value: { jql, metric: 'count' },
        },
      ])

      setFilterResult({ state: 'success', result })
    } catch (error) {
      if (filterRequestRef.current === requestId) {
        setFilterResult({
          state: 'error',
          message:
            error instanceof Error ? error.message : String(error),
        })
      }
    }
  }

  const handleRefresh = async () => {
    if (isRefreshing) return;

    setIsRefreshing(true);
    setRefreshMessage('');

    try {
      const response = await refreshSheet();
      const hot = hotRef.current?.hotInstance;

      if (!hot) {
        throw new Error('Spreadsheet is not ready.');
      }

      for (const result of response.results) {
        // Convert a cell reference like A1 into zero-based row/column indexes.
        const match = /^([A-Z]+)(\d+)$/.exec(result.cell);

        if (!match) continue;

        let col = 0;
        for (const char of match[1]) {
          col = col * 26 + char.charCodeAt(0) - 64;
        }

        const row = Number(match[2]) - 1;
        col -= 1;

        if (result.ok) {
          hot.setDataAtCell(row, col, result.count, 'refresh');
        } else {
          hot.setDataAtCell(row, col, `#ERROR: ${result.error}`, 'refresh');
        }
      }

      setRefreshMessage('Refresh completed.');
    } catch (error) {
      console.error('Failed to refresh sheet:', error);
      setRefreshMessage('Refresh failed. Please try again.');
    } finally {
      setIsRefreshing(false);
    }
  };

  useEffect(() => {
    if (sheet.load.state !== 'ready') return

    // Recalculate saved JQL cells when the sheet loads.
    void handleRefresh()
  }, [sheet.load.state])

  const handleRunJql = async (jql: string) => {
    const hot = hotRef.current?.hotInstance
    const selected = selectedCellRef.current

    if (!hot) {
      throw new Error('The spreadsheet is not ready yet.')
    }

    if (!selected) {
      throw new Error(
        'Please select a destination cell in the spreadsheet before running your query.',
      )
    }

    const { rowIdx, colIdx } = selected

    const response = await runQuery({
      metric: 'count',
      jql,
    })

    hot.setDataAtCell(
      rowIdx,
      colIdx,
      String(response.value),
      'jql-result',
    )

    sheet.enqueue([
      {
        rowIdx,
        colIdx,
        kind: 'jql',
        value: { jql, metric: 'count' },
      },
    ])
  }
  
  return (
    <div
        className=""
        style={{
          height: "100vh",
          backgroundColor: "#F8F8F8",
          border: "solid 1px #e5e5e5",
        }}
      >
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

        {/* <Button isSelected={filter} appearance='subtle' onClick={() => setFilter(!filter)}>Filter</Button> */}
        <FilterPopup
          value={filter}
          onChange={handleFilterChange}
          onRunJql={handleRunJql}
          isApplying={filterResult?.state === 'loading'}
          onApply={handleApplyFilter}
        />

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

        
        <div className="refreshButtonContainer">
          <Button
            appearance="subtle"
            isDisabled={isRefreshing}
            onClick={handleRefresh}
          >
            <span className="refreshButtonContent">
              ↻ {isRefreshing ? 'Refreshing...' : 'Refresh'}
            </span>
          </Button>
        </div>


      </div>

        {refreshMessage && (
          <div role="status" style={{ padding: '4px 10px', fontSize: '12px' }}>
            {refreshMessage}
          </div>
        )}

      {filterResult?.state === 'loading' && (
        <div role='status' style={{ padding: '4px 10px', fontSize: '12px' }}>
          Running filter…
        </div>
      )}

      {filterResult?.state === 'error' && (
        <div role='alert' style={{ padding: '4px 10px', fontSize: '12px', color: '#ae2e24' }}>
          Couldn't apply filter: {filterResult.message}
        </div>
      )}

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
          ref={hotRef}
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
          cells={(row, col) => ({
            readOnly: sheet.isJql(row, col),
            className:
              selectedCell?.row === row && selectedCell?.col === col
                ? 'query-target-cell'
                : '',
          })}
          afterChange={sheet.onAfterChange}
          afterSelection={(row, col) => {
            if (row >= 0 && col >= 0) {
              selectedCellRef.current = {
                rowIdx: row,
                colIdx: col,
              }

              setSelectedCell({ row, col })
            }
          }}
        />
      )}
    </div>

  )
}

export default App