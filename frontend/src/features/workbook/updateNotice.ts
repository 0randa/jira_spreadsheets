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
 * Whether the sheet's Jira data changed after the viewer last looked at it.
 * a first visit has nothing to compare against, so it's false
 *
 * @param visit the times from the first load, or null before it loads
 * @returns true when jiraChangedAt is later than lastSeenAt
 */
export const hasChangedSinceVisit = (visit: SheetVisit | null) => {
  if (!visit?.lastSeenAt || !visit.jiraChangedAt) return false
  return parseServerTime(visit.jiraChangedAt).getTime() > parseServerTime(visit.lastSeenAt).getTime()
}

/**
 * The "Last refreshed" text for the header.
 *
 * @param lastSyncedAt when every Jira part of the sheet last refreshed, or null
 * @returns e.g. "Last refreshed 10:42" in local time, or '' if it never has
 */
export const lastRefreshedLabel = (lastSyncedAt: string | null | undefined) => {
  if (!lastSyncedAt) return ''
  const time = parseServerTime(lastSyncedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  return `Last refreshed ${time}`
}
