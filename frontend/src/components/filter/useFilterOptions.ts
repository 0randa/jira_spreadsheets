import { useCallback, useEffect, useRef, useState } from 'react'
import { getFilterOptions } from '../../services/filter'
import { FIELD_CONFIG } from './fields'
import type { FilterField, FilterOption } from './types'

type Loaded =
  | { key: string; state: 'ready'; options: FilterOption[] }
  | { key: string; state: 'error'; message: string }

export type OptionsState =
  | { state: 'loading' }
  | { state: 'ready'; options: FilterOption[] }
  | { state: 'error'; message: string }

// long enough that typing a name is one search, not one per letter
const SEARCH_DELAY_MS = 250

/**
 * Loads the choices for the field that's open.
 * each list is fetched once and kept for as long as the filter is open
 */
export const useFilterOptions = (field: FilterField | null, search: string) => {
  const cache = useRef(new Map<string, FilterOption[]>())
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const [attempt, setAttempt] = useState(0)

  // fields that are filtered on the page load the same list whatever is typed
  const query = field && FIELD_CONFIG[field].remoteSearch ? search.trim() : ''
  const key = field ? `${field}:${query}` : ''

  useEffect(() => {
    if (!field) return

    // ignore a reply that comes back after the field or search changed
    let cancelled = false
    const cached = cache.current.get(key)

    const timer = setTimeout(
      () => {
        const request = cached
          ? Promise.resolve(cached)
          : getFilterOptions(field, query).then(({ options }) => options)

        request.then(
          (options) => {
            if (cancelled) return
            cache.current.set(key, options)
            setLoaded({ key, state: 'ready', options })
          },
          (err: unknown) => {
            if (cancelled) return
            const message = err instanceof Error ? err.message : String(err)
            setLoaded({ key, state: 'error', message })
          },
        )
      },
      cached || !query ? 0 : SEARCH_DELAY_MS,
    )

    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [field, query, key, attempt])

  const retry = useCallback(() => {
    setLoaded(null)
    setAttempt((n) => n + 1)
  }, [])

  const options: OptionsState =
    loaded && loaded.key === key ? loaded : { state: 'loading' }

  return { options, retry }
}
