/**
 * Turns whatever was thrown into text for the user.
 *
 * @param error whatever was thrown
 * @param fallback shown when it isn't an Error, otherwise the value as text
 * @returns the message to show
 */
export const errorMessage = (error: unknown, fallback?: string): string => {
  if (error instanceof Error) return error.message
  if (fallback !== undefined) return fallback
  return String(error)
}

/** A subscribe function for useSyncExternalStore when there is no store yet. */
export const noSubscription = () => () => {}
