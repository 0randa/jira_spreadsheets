import type { RealtimeTokenResponse, SheetEvent } from '../../../shared/api'
import { loadInvoke } from './bridge'

const isSheetEvent = (payload: unknown): payload is SheetEvent =>
  typeof payload === 'object' && payload !== null &&
  'sheetId' in payload && typeof payload.sheetId === 'string' &&
  'type' in payload && (payload.type === 'cell_changed' || payload.type === 'jira_changed')

/**
 * Listens for "sheet changed" events on this project's channel.
 * Events carry ids only; the caller refetches. Subscribe again before
 * expiresAt (epoch seconds) or after onError.
 */
export const subscribeSheetEvents = async (onEvent: (event: SheetEvent) => void, onError: () => void) => {
  const invoke = await loadInvoke()
  const response = await invoke<RealtimeTokenResponse>('getRealtimeToken')
  if (!('token' in response)) throw new Error('Unexpected realtime response.')
  const { channel, token, expiresAt } = response
  const { realtime } = await import('@forge/bridge')
  const subscription = await realtime.subscribeGlobal(channel, (payload, error) => {
    if (error) onError()
    else if (isSheetEvent(payload)) onEvent(payload)
  }, { token })
  return { unsubscribe: () => subscription.unsubscribe(), expiresAt }
}
