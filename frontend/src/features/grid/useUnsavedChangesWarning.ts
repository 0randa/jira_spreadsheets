import { useEffect, useState } from 'react'
import type { CellState } from './cellState'

/**
 * Warn where the browser supports it; never try to flush a Forge save on unload.
 * also counts a cell editor that's open with text not yet committed
 *
 * @param unsaved whether any edit hasn't been saved
 * @param cells the worksheet's cell state, null before it has loaded
 * @returns whether a cell editor holds a draft that isn't committed
 */
export function useUnsavedChangesWarning(unsaved: boolean, cells: CellState | null) {
  const [hasDraft, setHasDraft] = useState(false)
  useEffect(() => {
    if (typeof window === 'undefined') return
    const warn = (event: BeforeUnloadEvent) => {
      if (!unsaved && !(cells?.hasDraft() ?? false)) return
      event.preventDefault()
      event.returnValue = ''
    }
    const sync = () => {
      const draft = (cells?.hasDraft() ?? false)
      setHasDraft(draft)
      if (unsaved || draft) window.addEventListener('beforeunload', warn)
      else window.removeEventListener('beforeunload', warn)
    }
    // The editor buffer is not a saved edit until Handsontable commits it.
    // Observe input/cancel/blur without installing a second editing model.
    document.addEventListener('input', sync)
    document.addEventListener('keyup', sync)
    document.addEventListener('focusout', sync)
    sync()
    return () => {
      document.removeEventListener('input', sync)
      document.removeEventListener('keyup', sync)
      document.removeEventListener('focusout', sync)
      window.removeEventListener('beforeunload', warn)
    }
  }, [unsaved, cells])
  return hasDraft
}
