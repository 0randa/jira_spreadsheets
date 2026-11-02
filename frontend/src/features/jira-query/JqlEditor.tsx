// Local frontend types: the controlled raw-query editor
import type { JqlEditorProps } from './types'

// Local styles: the JQL input and request feedback
import styles from './QueryBuilder.module.css'

/** Raw JQL input; the dialog footer's Save runs it. */
export const JqlEditor = ({ jql, onJqlChange, error, isRunning }: JqlEditorProps) => (
  <>
    <label className={styles.filterJqlLabel} htmlFor="raw-jql">
      JQL query
    </label>

    <textarea
      id="raw-jql"
      className={styles.filterJqlEditor}
      value={jql}
      onChange={(event) => onJqlChange(event.target.value)}
      placeholder="e.g. project = MYPROJECT AND status = Done"
      rows={5}
      spellCheck={false}
    />

    {error && (
      <div className={styles.filterMessage} role="alert">
        {error}
      </div>
    )}

    {isRunning && (
      <div className={styles.filterMessage} role="status">
        Running query…
      </div>
    )}
  </>
)
