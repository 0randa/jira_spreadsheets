import type { ListSprintsResponse } from '../../../shared/api'
import { loadInvoke } from './bridge'

export const listSprints = async () => {
  const invoke = await loadInvoke()
  const response = await invoke<ListSprintsResponse>('listSprints')
  if ('sprints' in response) return response
  throw new Error('Unexpected sprint response.')
}
