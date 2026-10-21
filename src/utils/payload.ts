/**
 * Pulls an optional sheetId out of a payload.
 * lives here, not in resolvers/, since index.ts would register it
 *
 * @param payload whatever the frontend sent
 * @returns the sheetId, or undefined if there isn't one
 * @throws if sheetId is there but isn't text
 */
export const readSheetId = (payload: unknown): string | undefined => {
  const sheetId = (payload as { sheetId?: unknown } | null)?.sheetId;
  if (sheetId === undefined) return undefined;
  if (typeof sheetId !== "string") throw new Error("sheetId must be text.");
  return sheetId;
};
