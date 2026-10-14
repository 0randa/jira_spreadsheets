import type { RunQueryRequest, RunQueryResponse } from '../../../shared/api'

const loadInvoke = async () => (await import('@forge/bridge')).invoke

export const runQuery = async (jql: string) => {
  const invoke = await loadInvoke()
  return invoke<RunQueryRequest, RunQueryResponse>('runQuery', {
    metric: 'count',
    jql,
  }) as Promise<RunQueryResponse>
}
