import type { Request } from "@forge/resolver";
import type { RealtimeTokenResponse } from "../../shared/api";
import { signSubscribeToken } from "../clients/realtime";
import { getProjectContext } from "../utils/context";

/**
 * Gets a token to listen for changes to this project's sheets.
 * frontend calls: invoke("getRealtimeToken"), then subscribeGlobal with it.
 * ask again before expiresAt
 *
 * @param req the request forge passes in
 * @returns { channel, token, expiresAt }
 * @throws if there's no project in context or forge won't sign
 */
export const getRealtimeToken = async (
  req: Request,
): Promise<RealtimeTokenResponse> => {
  const { projectId } = getProjectContext(req);
  return signSubscribeToken(projectId);
};
