# Frontend guide

The frontend (`frontend/`) is the React page inside Jira's Spreadsheets tab: a toolbar and a 200 × 26 grid (Handsontable). It loads the saved cells and saves every edit through the backend. It can't reach the database or Jira's data itself. Backend guide: [BACKEND.md](BACKEND.md).

```mermaid
flowchart LR
    A["App.tsx<br/>toolbar + grid"] --> H["sheet/useSheet.ts<br/>load + save"]
    H --> L["sheet/grid.ts<br/>sheet/saveQueue.ts"]
    H --> S["services/<br/>invoke()"]
    S --> B["Backend"]
```

**Words:**
- **Hook**: a `use…` function that gives a component state.
- **Handsontable**: the grid library; `HotTable` is its component.
- **Atlaskit**: Atlassian's buttons and pop-ups.
- **`invoke`**: calls a backend function by name, from `@forge/bridge`.
- **Bridge**: `@forge/bridge`, which only works inside Jira.
- **Strict mode**: React runs effects twice in development, to catch bugs.
- **Lint**: ESLint, which checks code without running it.

## Files and three rules

Paths below are inside `frontend/`.

| File | Job |
|---|---|
| `src/main.tsx` | Starts React (in strict mode) |
| `src/App.tsx` | Toolbar, loading and error messages, the grid |
| `src/sheet/useSheet.ts` | Loads the sheet and saves edits. Gives `App.tsx` everything it needs. |
| `src/sheet/grid.ts` | `cellsToGrid` (saved cells → grid) and `changesToInputs` (grid edits → cells to save) |
| `src/sheet/saveQueue.ts` | Sends saves one at a time, merges quick edits, keeps failed ones |
| `src/sheet/types.ts` | Re-exports shared types, plus `ROW_COUNT`, `COL_COUNT` and `cellKey` |
| `src/services/sheet.ts` | `getSheet()` and `saveCells()` |
| `src/services/host.ts` | `ping()` and `getContext()`, unused so far |
| `test/` | Vitest tests for `grid.ts` and `saveQueue.ts` |

1. **Only `services/` imports `@forge/bridge`.** The bridge throws as soon as it loads outside Jira, so `services/sheet.ts` loads it *inside* each function (`await import(...)`). Outside Jira, that turns a blank page into a "Couldn't load the sheet" message. `services/host.ts` still imports it at the top; fix that before using it.
2. **Logic goes in plain `.ts` files** with no React or bridge imports, so they can be tested.
3. **Request and reply types come from [`shared/api.ts`](shared/api.ts)**, the file the backend uses too, with `import type`. Never copy them. If the backend changes a type, `npm run build:frontend` fails.

## Loading

```mermaid
stateDiagram-v2
    [*] --> loading
    loading --> ready: getSheet worked
    loading --> error: getSheet failed
    error --> loading: Retry
```

- **Before `ready`:** the page shows "Loading sheet…", or the error and a **Retry** button. The grid isn't drawn, so nobody can type into an unloaded sheet.
- **Building the grid:** `cellsToGrid` fills a 200 × 26 grid.
  - Manual and formula cells show their text.
  - JQL cells show `JQL: <search>`, and the search is kept in a separate map.
- **⚠️ Never give the grid a new array.** Handsontable writes edits *into the array you passed it*. The array is built once, when `getSheet` answers, and never replaced. A new one would wipe everything typed on the next redraw. (The old `data={Array.from(...)}` did exactly that whenever Filter was clicked.)
- **Strict mode in development:** `getSheet` is called twice. A `cancelled` flag ignores the first answer.

## Saving

```mermaid
flowchart LR
    E["Edit"] --> A["afterChange(changes, source)"]
    A --> C["changesToInputs"]
    C --> Q["save queue"]
    Q --> B["invoke('saveCells')"]
```

**`changesToInputs` decides what to save:**
- **Only a person's edits.** The saved sources are `edit`, `CopyPaste.paste`, `CopyPaste.cut`, `Autofill.fill`, `UndoRedo.undo` and `UndoRedo.redo`. Handsontable fires `loadData` and `updateData` on every redraw, and those are ignored.
- **Skipped:** values that didn't really change, and **any JQL cell's position**.
- **Mapping:**
  - empty (`""` or `null`) becomes `{ kind: "empty" }`;
  - anything else becomes `{ kind: "manual", value: String(v) }`.
- **A paste is one save.** A pasted block arrives as one `afterChange`, so it becomes one save.

**The save queue:**
- **One save at a time.** Edits made while a save is running are merged per cell (last edit wins). They go out in one batch when that save **succeeds**.
- **Whole save fails:** the cells go back in the queue, unless you've edited them since. "Couldn't save some changes" and **Retry** appear. They're resent on your next edit or Retry, with no automatic retrying.
- **Backend rejects one cell** (e.g. too long): the message is `A1: <reason>`, one at a time. Retry can't fix it; edit the cell.
- **The error goes away** once every failed cell has saved.
- **No "Saving…/Saved" indicator** (that's -15). An edit made right before a page refresh may not have been sent yet.

## JQL cells

- **Protected:** JQL cells are read-only in the grid. `changesToInputs` also skips them, because undo and code writes can get past read-only.
- **Not built yet:**
  - creating a JQL cell from the UI;
  - showing the count instead of `JQL: …` (-23);
  - refreshing the counts (-29).
- **For -23 and -29:**
  - Save with `sheet.enqueue([{ rowIdx, colIdx, kind: "jql", value: { jql, metric: "count" } }])`. Don't call `invoke` yourself: `enqueue` updates the JQL list and goes through the same queue.
  - `enqueue` doesn't change the screen. Show counts with a cell renderer, or write them with a custom source, e.g. `hot.setDataAtCell(r, c, 7, "jqlCount")`. Writes from the default source get saved as text.

## Toolbar

Most buttons are placeholders:
- **Do nothing yet:** copy, paste, B, I and font colour.
- **Font size:** only logs to the console.
- **Filter:** only toggles its own highlight.
- **Σ:** opens a pop-up that says "Content".

Ctrl/Cmd + C and V already work inside the grid. Bold and the other formatting also need backend work, because `saveCells` only saves values.

## Adding a feature

1. **Types:** add them to `shared/api.ts`.
2. **Backend call:** add a function in `services/`. Load the bridge inside it, and tell TypeScript the reply type with `as Promise<…>`. (`invoke`'s own type allows `{ body }` too, which we never get.)
3. **Logic:** put it in a plain `.ts` file and test it in `frontend/test/`.
4. **Hook:** add a hook for the state.
5. **Screen:** add the component.

| Trap | Instead |
|---|---|
| A new array in `data` | Build it once and keep it |
| Saving every `afterChange` | Check `source` |
| Writing cells in code with the default source | Use a custom source |
| Returning only some keys from the `cells` callback | Return every key you ever set (Handsontable merges them) |
| `setState` at the top of a `useEffect` | Set state in `.then`/`.catch` or in a click handler |
| Reading `ref.current` while drawing | Read refs in handlers and effects only |
| Changing a `Map` or array that's in state | Copy it, or keep it in a `useRef` |
| `enum`, or `import { SomeType }` | String unions, and `import type` |

## Running and testing

Run `source ~/.nvm/nvm.sh && nvm use` (Node 24) from the repo root first.

| What | Command |
|---|---|
| All tests | `npx vitest run` (repo root) |
| Frontend tests | `npm run test:frontend` |
| Build: run before every MR. It type-checks `src/` (unused imports are errors) and builds. | `npm run build:frontend` |
| Lint | `npm run lint --prefix frontend` |
| Live in Jira | `npm run dev` in `frontend/`, then `forge tunnel` at the root, then open the Spreadsheets tab |

- **Opening `localhost:5173` directly:** you'll see the toolbar and "Couldn't load the sheet", because the bridge only exists in Jira.
- **Frontend logs:** look in the browser console, with the app's iframe picked in the context dropdown.
- **Tests:** they cover the plain logic only. `saveQueue` tests use a fake save that the test finishes by hand, to act out success and failure. Anything that needs Jira has to be checked through `forge tunnel`.

## Known gaps

- **Not tried in real Jira yet.** That needs Jason's `forge install --upgrade` first.
- **No "Saving…" indicator,** so edits made just before a refresh can be lost.
- **JQL cells and buttons:** JQL cells only show their search, and most toolbar buttons do nothing.
- **Formulas are plain text.**
- **The grid size is defined twice:** `ROW_COUNT`/`COL_COUNT` are in both `frontend/src/sheet/types.ts` and `src/services/sheet.ts` (`shared/` is types only). Change both together.
- **Retry appears for a rejected cell,** where it can't help.
- **`services/host.ts` imports the bridge at the top.**
- **Leftover console logs** in `App.tsx`. The bundle is also about 2 MB; Vite warns, but it builds.
