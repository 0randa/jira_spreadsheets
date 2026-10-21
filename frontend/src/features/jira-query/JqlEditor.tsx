// Atlaskit and React: query submission controls and editor state
import Button from '@atlaskit/button/default/button'
import { useState } from 'react'

// Local frontend types: the raw-query execution callback
import type { JqlEditorProps } from './types'

// Local styles: the JQL input and request feedback
import styles from './QueryBuilder.module.css'

export const JqlEditor = ({ onRunJql, unavailableReason }: JqlEditorProps) => {
  const [jql, setJql] = useState('')
  const [isRunning, setIsRunning] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const handleRun = async () => {
    if (unavailableReason) return
    const query = jql.trim()

    if (!query) {
      setError('Enter a JQL query before running it.')
      return
    }

    setIsRunning(true)
    setError(null)

    try {
      await onRunJql(query)
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'The query could not be run. Please try again.',
      )
    } finally {
      setIsRunning(false)
    }
  }

  return (
    <div className={styles.filterJql}>
      <label className={styles.filterJqlLabel} htmlFor="raw-jql">
        JQL query
      </label>

      <textarea
        id="raw-jql"
        className={styles.filterJqlEditor}
        value={jql}
        onChange={(event) => {
          setJql(event.target.value)
          if (error) setError(null)
        }}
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

      <div className={styles.filterJqlActions}>
        <Button
          appearance="primary"
          type='button'
          onClick={handleRun}
          isDisabled={isRunning || !jql.trim() || Boolean(unavailableReason)}
        >
          {isRunning ? 'Running…' : 'Run query'}
        </Button>
      </div>
    </div>
  )
}
