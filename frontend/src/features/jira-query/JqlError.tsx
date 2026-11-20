import styles from './QueryBuilder.module.css'

/**
 * Shown under the JQL editor when the query fails.
 *
 * @param props the error message, which is Jira's own
 * @returns the error box
 */
export const JqlError = ({ message }: { message: string }) => (
  <div className={styles.jqlError} role="alert">
    <span className={styles.jqlErrorTitle}>JQL error:</span>
    <span className={styles.jqlErrorMessage}>{message}</span>
  </div>
)
