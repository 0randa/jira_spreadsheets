/**
 * The times getSheet gave when this sheet was first opened in this tab.
 * lastSeenAt is the viewer's previous visit, null on a first visit
 */
export type SheetVisit = {
  lastSeenAt: string | null
  jiraChangedAt: string | null
  lastSyncedAt: string | null
}

/**
 * Reads a time from the backend as a Date.
 * forge sql can send "2026-11-02 10:00:09.123" with no zone; the database
 * stores utc, so a time without a zone is read as utc, not local time
 *
 * @param value an ISO time, or forge sql's "YYYY-MM-DD hh:mm:ss.sss" in utc
 * @returns the matching Date
 */
const parseServerTime = (value: string) => {
  if (value.includes('T')) return new Date(value)
  return new Date(`${value.replace(' ', 'T')}Z`)
}

/**
 * The "Last updated" text for the header.
 *
 * @param lastSyncedAt when every Jira part of the sheet last refreshed, or null
 * @returns e.g. "Last updated 10:42" in local time, or '' if it never has
 */
export const lastUpdatedLabel = (lastSyncedAt: string | null | undefined) => {
  if (!lastSyncedAt) return ''
  const time = parseServerTime(lastSyncedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  return `Last updated ${time}`
}
