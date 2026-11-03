import styles from './QueryBuilder.module.css'

// Shown under the JQL editor when the query fails
export const JqlError = ({ message }: { message: string }) => (
  <div className={styles.jqlError} role="alert">
    <span className={styles.jqlErrorTitle}>JQL error:</span>
    <span className={styles.jqlErrorMessage}>{message}</span>
  </div>
)
