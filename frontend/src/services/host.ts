import { invoke } from '@forge/bridge'
import type { PingResponse, ProjectContext } from '../../../shared/api'

export const ping = () => invoke<PingResponse>('ping') as Promise<PingResponse>

export const getContext = () =>
  invoke<ProjectContext>('getContext') as Promise<ProjectContext>


export type RefreshResult =
  | { cell: string; ok: true; count: number }
  | { cell: string; ok: false; error: string };

export type RefreshResponse = {
  results: RefreshResult[];
};

export const refreshSheet = async (): Promise<RefreshResponse> => {
  const response = await invoke<RefreshResponse>('refreshSheet');

  if ('body' in response) {
    return response.body;
  }

  return response;
};