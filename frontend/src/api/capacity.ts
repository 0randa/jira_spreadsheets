import type { ListSprintsResponse } from '../../../shared/api'
import { loadInvoke } from './bridge'

/**
 * Gets the sprints a Sprint Capacity sheet can pick from.
 * calls the listSprints resolver
 *
 * @returns the sprint list response
 * @throws if the call fails or the reply has no sprints
 */
export const listSprints = async () => {
  const invoke = await loadInvoke()
  const response = await invoke<ListSprintsResponse>('listSprints')
  if ('sprints' in response) return response
  throw new Error('Unexpected sprint response.')
}
