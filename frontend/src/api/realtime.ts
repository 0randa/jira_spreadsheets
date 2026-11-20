import type { RealtimeTokenResponse, SheetEvent } from '../../../shared/api'
import { loadInvoke } from './bridge'

/**
 * Checks that a realtime payload is a sheet event.
 * the payload comes off the wire, so its shape isn't trusted
 *
 * @param payload whatever the channel delivered
 * @returns true when it has a string sheetId and a known type
 */
const isSheetEvent = (payload: unknown): payload is SheetEvent =>
  typeof payload === 'object' && payload !== null &&
  'sheetId' in payload && typeof payload.sheetId === 'string' &&
  'type' in payload &&
  (payload.type === 'cell_changed' || payload.type === 'jira_changed' || payload.type === 'tabs_changed')

/**
 * Listens for "sheet changed" events on this project's channel.
 * Events carry ids only; the caller refetches. Subscribe again before
 * expiresAt (epoch seconds) or after onError.
 *
 * @param onEvent called with each valid sheet event
 * @param onError called when the channel reports an error
 * @returns unsubscribe to stop listening, and expiresAt for when to resubscribe
 * @throws if the getRealtimeToken resolver fails or replies without a token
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
