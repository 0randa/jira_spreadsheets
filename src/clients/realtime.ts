import { publishGlobal, signRealtimeToken } from "@forge/realtime";
import type { RealtimeTokenResponse, SheetEvent } from "../../shared/api";

/**
 * Gets a project's realtime channel name, one channel per project.
 * global channels are open to anyone who knows
 * the name, so every token carries the project id and only matches its own
 *
 * @param projectId the project from forge's context
 * @returns the channel name
 */
const channelFor = (projectId: string) => `sheets:${projectId}`;

/**
 * Signs a token that lets a browser listen to its project's channel.
 * subscribe only, so a browser can't send fake events
 *
 * @param projectId the project from forge's context, never the payload
 * @returns { channel, token, expiresAt } expiresAt is in epoch seconds
 * @throws if forge doesn't give back a token
 */
export const signSubscribeToken = async (
  projectId: string,
): Promise<RealtimeTokenResponse> => {
  const channel = channelFor(projectId);
  const { token, expiresAt } = await signRealtimeToken(
    channel,
    { projectId },
    ["subscribe"],
  );
  if (!token) throw new Error("Could not sign a realtime token.");
  return { channel, token, expiresAt };
};

/**
 * Tells everyone with the project open that a sheet changed.
 * call it only after the change is saved. the event has ids only,
 * viewers refetch the sheet themselves.
 * a failed publish is logged and swallowed, the save still counts
 *
 * @param projectId the sheet's project
 * @param sheetId the sheet that changed
 * @param type what kind of change it was
 */
export const notifySheet = async (
  projectId: string,
  sheetId: string,
  type: SheetEvent["type"],
): Promise<void> => {
  const channel = channelFor(projectId);
  const event: SheetEvent = { type, sheetId };
  try {
    const { token } = await signRealtimeToken(channel, { projectId }, [
      "publish",
    ]);
    if (!token) throw new Error("no token");
    const { errors } = await publishGlobal(channel, event, { token });
    if (errors) throw new Error("publish returned errors");
  } catch (err) {
    // ids and the message only, never sheet data
    const message = err instanceof Error ? err.message : String(err);
    console.error(`Realtime notify for sheet ${sheetId} failed: ${message}`);
  }
};
