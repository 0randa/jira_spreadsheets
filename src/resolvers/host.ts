import { getProjectContext } from '../utils/context.js';

// Checks that the frontend can reach the backend.
export const ping = () => ({ ok: true });

export const getContext = (req) => getProjectContext(req);
