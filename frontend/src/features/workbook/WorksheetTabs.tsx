import type { Ref } from 'react'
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

type Worksheet = { id: string; name: string }

type Props = {
  sheet: Worksheet | null
  isChoosing: boolean
  onOpenSheet: () => void
  onAdd: () => void
  sheetButtonRef: Ref<HTMLButtonElement>
  isDisabled?: boolean
  worksheets?: Worksheet[]
  onSelectSheet?: (id: string) => void
  onCommitRename?: (id: string, name: string) => string | null
  onDeleteSheet?: (id: string) => void
}

function WorksheetActions({ sheet, onRename, onDelete }: {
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
          <Button {...triggerProps} appearance="subtle" spacing="compact"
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

export function WorksheetTabs({ sheet, isChoosing, onOpenSheet, onAdd, sheetButtonRef,
  worksheets, onSelectSheet, onCommitRename, onDeleteSheet, isDisabled = false }: Props) {
  const tabs = worksheets ?? (sheet ? [sheet] : [])
  const stripRef = useRef<HTMLDivElement>(null)
  const tabListRef = useRef<HTMLDivElement>(null)
  const activeTabRef = useRef<HTMLDivElement | null>(null)
  const tabRefs = useRef(new Map<string, HTMLDivElement>())
  const [canScroll, setCanScroll] = useState({ left: false, right: false })
  const [editing, setEditing] = useState<{ id: string; name: string; error: string | null } | null>(null)
  const nameRef = useRef<HTMLInputElement>(null)
  const renameFinished = useRef(false)
  const restoreTabFocus = useRef<string | null>(null)

  const startRename = (tab: Worksheet) => {
    renameFinished.current = false
    setEditing({ id: tab.id, name: tab.name, error: null })
  }

  useEffect(() => {
    if (editing?.id) {
      nameRef.current?.focus({ preventScroll: true })
      nameRef.current?.select()
    } else if (restoreTabFocus.current) {
      tabRefs.current.get(restoreTabFocus.current)?.querySelector<HTMLButtonElement>('button')?.focus({ preventScroll: true })
      restoreTabFocus.current = null
    }
  }, [editing?.id])

  const finishRename = (returnFocus = false) => {
    if (!editing || editing.error || !onCommitRename || renameFinished.current) return
    // An empty inline edit cancels without changing the worksheet's stored name.
    const error = editing.name.trim() ? onCommitRename(editing.id, editing.name) : null
    if (error) {
      setEditing({ ...editing, error })
      return
    }
    // Enter can be followed by blur; commit this edit only once.
    renameFinished.current = true
    restoreTabFocus.current = returnFocus ? editing.id : null
    setEditing(null)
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
    const left = bounds.left < viewport.left ? bounds.left - viewport.left
      : bounds.right > viewport.right ? Math.min(bounds.right - viewport.right, bounds.left - viewport.left) : 0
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
        <IconButton appearance="subtle" icon={AddIcon} label="Add worksheet" isDisabled={isDisabled}
          isSelected={isChoosing} aria-expanded={isChoosing} aria-controls="worksheet-content" onClick={onAdd} />
      </div>
      <div className={styles.strip} ref={stripRef} onScroll={updateScroll}>
        <div className={styles.tabs} ref={tabListRef}>
          {tabs.map((tab) => (
            <div className={tab.id === sheet?.id && !isChoosing ? `${styles.tab} ${styles.selectedTab}` : styles.tab}
              key={tab.id} ref={element => {
                if (element) tabRefs.current.set(tab.id, element)
                else tabRefs.current.delete(tab.id)
                if (tab.id === sheet?.id) activeTabRef.current = element
              }}
              onFocus={event => revealTab(event.currentTarget)}>
              {editing?.id === tab.id ? (
                <div className={styles.renameField}>
                  <Textfield ref={nameRef} isCompact value={editing.name}
                    aria-label={`Rename ${tab.name}`} isInvalid={Boolean(editing.error)}
                    aria-describedby={editing.error ? 'worksheet-rename-error' : undefined}
                    onChange={event => setEditing({ ...editing, name: event.currentTarget.value, error: null })}
                    onBlur={() => finishRename()}
                    onKeyDown={event => {
                      event.stopPropagation()
                      if (event.nativeEvent.isComposing) return
                      if (event.key === 'Enter') {
                        event.preventDefault()
                        finishRename(true)
                      } else if (event.key === 'Escape') {
                        event.preventDefault()
                        renameFinished.current = true
                        restoreTabFocus.current = editing.id
                        setEditing(null)
                      }
                    }} />
                </div>
              ) : <Button
                ref={tab.id === sheet?.id ? sheetButtonRef : undefined}
                appearance="subtle"
                isDisabled={isDisabled}
                aria-current={tab.id === sheet?.id && !isChoosing ? 'page' : undefined}
                aria-controls="worksheet-content"
                onClick={() => onSelectSheet ? onSelectSheet(tab.id) : onOpenSheet()}
                onDoubleClick={onCommitRename ? () => startRename(tab) : undefined}
              >
                {tab.name}
              </Button>}
              {editing?.id !== tab.id && onCommitRename && onDeleteSheet && (
                <WorksheetActions sheet={tab}
                  onRename={() => startRename(tab)} onDelete={() => onDeleteSheet(tab.id)} />
              )}
            </div>
          ))}
        </div>
      </div>
      <IconButton appearance="subtle" icon={ChevronRightIcon} label="Scroll worksheets right"
        isDisabled={!canScroll.right} onClick={() => scrollTabs(1)} />
      {tabs.length > 0 && <span className={styles.count}>{tabs.length} {tabs.length === 1 ? 'sheet' : 'sheets'}</span>}
      {editing?.error && tabs.some(tab => tab.id === editing.id) && (
        <WorksheetRenameConflictDialog message={editing.error} returnFocusRef={nameRef}
          onClose={() => setEditing({ ...editing, error: null })} />
      )}
    </nav>
  )
}
