/**
 * Pulls the sheetId out of a payload.
 * lives here, not in resolvers/, since index.ts would register it
 *
 * @param payload whatever the frontend sent
 * @returns the sheetId
 * @throws if sheetId is missing or isn't text
 */
export const readSheetId = (payload: unknown): string => {
  const sheetId = (payload as { sheetId?: unknown } | null)?.sheetId;
  if (typeof sheetId !== "string") throw new Error("sheetId is required.");
  return sheetId;
};
