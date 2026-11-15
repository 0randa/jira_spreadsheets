import type { RenameFailure } from './workbookState'
import type { KeyboardEvent, Ref } from 'react'
import { useCallback, useEffect, useId, useRef, useState } from 'react'
import Button from '@atlaskit/button/default/button'
import IconButton from '@atlaskit/button/icon/button'
import { Popup } from '@atlaskit/popup/compositional/popup'
import { PopupTrigger } from '@atlaskit/popup/compositional/popup-trigger'
import { PopupContent } from '@atlaskit/popup/compositional/popup-content'
import Textfield from '@atlaskit/textfield'
import { WorksheetRenameConflictDialog } from './WorksheetRenameConflictDialog'
import { AddIcon, ChevronLeftIcon, ChevronRightIcon } from './icons'
import styles from './WorksheetTabs.module.css'

/** A worksheet as the tab strip sees it. */
type Worksheet = { id: string; name: string }

/** Props for the tab strip. */
type Props = {
  sheet: Worksheet | null
  isChoosing: boolean
  onOpenSheet: () => void
  onAdd: () => void
  sheetButtonRef: Ref<HTMLButtonElement>
  isDisabled?: boolean
  worksheets?: Worksheet[]
  onSelectSheet?: (id: string) => void
  onCommitRename?: (id: string, name: string) => Promise<RenameFailure | null>
  onDeleteSheet?: (id: string) => void
}

/**
 * The "..." menu on a tab, with Delete and Rename.
 *
 * @param sheet - the worksheet the menu belongs to
 * @param onRename - called when Rename is picked
 * @param onDelete - called when Delete is picked
 * @param isDisabled - greys out the menu button
 * @returns the menu button and its popup
 */
function WorksheetActions({ sheet, onRename, onDelete, isDisabled }: {
  isDisabled: boolean
  sheet: Worksheet
  onRename: () => void
  onDelete: () => void
}) {
  const [isOpen, setIsOpen] = useState(false)
  const titleId = useId()
  return (
    <Popup isOpen={isOpen} role="dialog">
      <PopupTrigger>
        {(triggerProps) => (
          <Button {...triggerProps} isDisabled={isDisabled} appearance="subtle" spacing="compact"
            aria-label={`Actions for ${sheet.name}`}
            onClick={() => setIsOpen(!isOpen)}>
            <span aria-hidden="true">⋯</span>
          </Button>
        )}
      </PopupTrigger>
      {isOpen && <PopupContent
        onClose={() => setIsOpen(false)}
        placement="top-end"
        role="dialog"
        titleId={titleId}
      >
        {() => (
          <div id={titleId} className={styles.actions} aria-label={`Actions for ${sheet.name}`}>
            <Button appearance="subtle" data-action="delete" onClick={() => { setIsOpen(false); onDelete() }}>Delete</Button>
            <Button appearance="subtle" onClick={() => { setIsOpen(false); onRename() }}>Rename</Button>
          </div>
        )}
      </PopupContent>}
    </Popup>
  )
}

/**
 * The worksheet tab strip with scroll arrows, add button and inline rename.
 *
 * @param props - see Props
 * @returns the nav bar of tabs
 */
export function WorksheetTabs({ sheet, isChoosing, onOpenSheet, onAdd, sheetButtonRef,
  worksheets, onSelectSheet, onCommitRename, onDeleteSheet, isDisabled = false }: Props) {
  const tabs = worksheets ?? (sheet ? [sheet] : [])
  const stripRef = useRef<HTMLDivElement>(null)
  const tabListRef = useRef<HTMLDivElement>(null)
  const activeTabRef = useRef<HTMLDivElement | null>(null)
  const tabRefs = useRef(new Map<string, HTMLDivElement>())
  const [canScroll, setCanScroll] = useState({ left: false, right: false })
  const [editing, setEditing] = useState<{ id: string; name: string; error: RenameFailure | null } | null>(null)
  const [renamePending, setRenamePending] = useState(false)
  const busy = isDisabled || renamePending
  const nameRef = useRef<HTMLInputElement>(null)
  const renameFinished = useRef(false)
  const restoreTabFocus = useRef<{ id: string; nameButton: boolean } | null>(null)

  const startRename = (tab: Worksheet) => {
    if (busy) return
    renameFinished.current = false
    setEditing({ id: tab.id, name: tab.name, error: null })
  }

  useEffect(() => {
    if (editing?.id) {
      nameRef.current?.focus({ preventScroll: true })
      nameRef.current?.select()
    } else if (restoreTabFocus.current) {
      const tab = tabRefs.current.get(restoreTabFocus.current.id)
      const target = restoreTabFocus.current.nameButton ? tab?.querySelector<HTMLButtonElement>('button') : tab
      target?.focus({ preventScroll: true })
      restoreTabFocus.current = null
    }
  }, [editing?.id])

  /**
   * Closes the rename field.
   *
   * @param returnFocus - focus the tab again afterwards
   */
  const closeEditor = (returnFocus: boolean) => {
    restoreTabFocus.current = returnFocus && editing ? { id: editing.id, nameButton: false } : null
    setEditing(null)
  }

  const finishRename = async (returnFocus = false) => {
    if (!editing || editing.error?.kind === 'conflict' || !onCommitRename || renameFinished.current) return
    // Enter and its following blur represent one submission.
    renameFinished.current = true
    const name = editing.name.trim()
    if (!name || (!editing.error && name === tabs.find(tab => tab.id === editing.id)?.name)) {
      closeEditor(returnFocus)
      return
    }
    setRenamePending(true)
    try {
      const result = await onCommitRename(editing.id, name)
      if (result) {
        setEditing({ ...editing, error: result })
        renameFinished.current = false
        return
      }
      closeEditor(returnFocus)
    } catch {
      setEditing({ ...editing, error: { kind: 'error', message: 'Rename failed. Press Enter to retry.' } })
      renameFinished.current = false
    } finally {
      setRenamePending(false)
    }
  }

  const updateScroll = useCallback(() => {
    const strip = stripRef.current
    if (!strip) return
    // Allow for fractional pixel rounding at the end of the strip.
    const left = strip.scrollLeft > 1
    const right = strip.scrollWidth - strip.clientWidth - strip.scrollLeft > 1
    setCanScroll(previous => previous.left === left && previous.right === right ? previous : { left, right })
  }, [])

  const revealTab = useCallback((tab: HTMLElement | null) => {
    const strip = stripRef.current
    if (!strip || !tab) return
    const viewport = strip.getBoundingClientRect()
    const bounds = tab.getBoundingClientRect()
    let left = 0
    if (bounds.left < viewport.left) {
      left = bounds.left - viewport.left
    } else if (bounds.right > viewport.right) {
      // never scroll past the tab's own left edge
      left = Math.min(bounds.right - viewport.right, bounds.left - viewport.left)
    }
    // Only move this strip; scrollIntoView can also move Jira's outer page.
    if (left) strip.scrollBy({ left, behavior: 'auto' })
    updateScroll()
  }, [updateScroll])

  useEffect(() => {
    const strip = stripRef.current
    const list = tabListRef.current
    if (!strip || !list) return
    const observer = new ResizeObserver(() => {
      revealTab(activeTabRef.current)
      updateScroll()
    })
    observer.observe(strip)
    observer.observe(list)
    updateScroll()
    return () => observer.disconnect()
  }, [revealTab, updateScroll])

  useEffect(() => {
    if (!isChoosing) revealTab(activeTabRef.current)
    updateScroll()
  }, [sheet?.id, sheet?.name, tabs.length, isChoosing, revealTab, updateScroll])

  /**
   * Handles keys in the rename field: Enter saves, Escape cancels.
   *
   * @param event - the keydown event from the rename field
   */
  const handleRenameKey = (event: KeyboardEvent<HTMLInputElement>) => {
    event.stopPropagation()
    if (event.nativeEvent.isComposing || renamePending || !editing) return
    if (event.key === 'Enter') {
      event.preventDefault()
      void finishRename(true)
    } else if (event.key === 'Escape') {
      event.preventDefault()
      renameFinished.current = true
      restoreTabFocus.current = { id: editing.id, nameButton: true }
      setEditing(null)
    }
  }

  const scrollTabs = (direction: number) => {
    const strip = stripRef.current
    if (strip) strip.scrollBy({ left: direction * strip.clientWidth, behavior: 'auto' })
    updateScroll()
  }

  return (
    <nav className={styles.bar} aria-label="Worksheets">
      <div className={styles.controls}>
        <IconButton appearance="subtle" icon={ChevronLeftIcon} label="Scroll worksheets left"
          isDisabled={!canScroll.left} onClick={() => scrollTabs(-1)} />
        <IconButton appearance="subtle" icon={AddIcon} label="Add worksheet" isDisabled={busy}
          isSelected={isChoosing} aria-expanded={isChoosing} aria-controls="worksheet-content" onClick={onAdd} />
      </div>
      <div className={styles.strip} ref={stripRef} onScroll={updateScroll}>
        <div className={styles.tabs} ref={tabListRef}>
          {tabs.map((tab) => (
            <div className={tab.id === sheet?.id && !isChoosing ? `${styles.tab} ${styles.selectedTab}` : styles.tab}
              key={tab.id} role="group" aria-label={`${tab.name} worksheet`} tabIndex={-1} ref={element => {
                if (element) tabRefs.current.set(tab.id, element)
                else tabRefs.current.delete(tab.id)
                if (tab.id === sheet?.id) activeTabRef.current = element
              }}
              onFocus={event => revealTab(event.currentTarget)}>
              {editing?.id === tab.id ? (
                <div className={styles.renameField}>
                  <Textfield ref={nameRef} isCompact isReadOnly={renamePending} value={editing.name}
                    aria-label={`Rename ${tab.name}`} isInvalid={Boolean(editing.error)}
                    aria-describedby={editing.error ? 'worksheet-rename-error' : undefined}
                    onChange={event => setEditing({ ...editing, name: event.currentTarget.value, error: null })}
                    onBlur={() => { void finishRename() }}
                    onKeyDown={handleRenameKey} />
                </div>
              ) : <Button
                ref={tab.id === sheet?.id ? sheetButtonRef : undefined}
                appearance="subtle"
                isDisabled={busy}
                aria-current={tab.id === sheet?.id && !isChoosing ? 'page' : undefined}
                aria-controls="worksheet-content"
                onClick={() => onSelectSheet ? onSelectSheet(tab.id) : onOpenSheet()}
                onDoubleClick={onCommitRename ? () => startRename(tab) : undefined}
              >
                {tab.name}
              </Button>}
              {editing?.id !== tab.id && onCommitRename && onDeleteSheet && (
                <WorksheetActions sheet={tab} isDisabled={busy}
                  onRename={() => startRename(tab)} onDelete={() => onDeleteSheet(tab.id)} />
              )}
            </div>
          ))}
        </div>
      </div>
      <IconButton appearance="subtle" icon={ChevronRightIcon} label="Scroll worksheets right"
        isDisabled={!canScroll.right} onClick={() => scrollTabs(1)} />
      {tabs.length > 0 && <span className={styles.count}>{tabs.length} {tabs.length === 1 ? 'sheet' : 'sheets'}</span>}
      {renamePending && <span role="status">Renaming…</span>}
      {editing?.error?.kind === 'error' && <div role="alert" id="worksheet-rename-error">
        {editing.error.message}
        <Button appearance="subtle" isDisabled={busy} onClick={() => { void finishRename(true) }}>Retry rename</Button>
      </div>}
      {editing?.error?.kind === 'conflict' && tabs.some(tab => tab.id === editing.id) && (
        <WorksheetRenameConflictDialog message={editing.error.message} returnFocusRef={nameRef}
          onClose={() => setEditing({ ...editing, error: null })} />
      )}
    </nav>
  )
}
