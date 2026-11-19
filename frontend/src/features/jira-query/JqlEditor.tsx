import type { JqlEditorProps } from './types'
import { JqlError } from './JqlError'
import styles from './QueryBuilder.module.css'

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
      aria-invalid={Boolean(error)}
    />

    {error && <JqlError message={error} />}

    {isRunning && (
      <div className={styles.filterMessage} role="status">
        Running query…
      </div>
    )}
  </>
)
