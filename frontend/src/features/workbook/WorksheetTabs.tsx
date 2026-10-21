import type { Ref } from 'react'
import { useCallback, useEffect, useRef, useState } from 'react'
import Button from '@atlaskit/button/default/button'
import IconButton from '@atlaskit/button/icon/button'
import { Popup } from '@atlaskit/popup/popup'
import { AddIcon, ChevronLeftIcon, ChevronRightIcon } from './icons'
import styles from './WorksheetTabs.module.css'

type Worksheet = { id: string; name: string }

type Props = {
  sheet: Worksheet | null
  isChoosing: boolean
  onOpenSheet: () => void
  onAdd: () => void
  sheetButtonRef: Ref<HTMLButtonElement>
  worksheets?: Worksheet[]
  onSelectSheet?: (id: string) => void
  onRenameSheet?: (id: string) => void
  onDeleteSheet?: (id: string) => void
}

function WorksheetActions({ sheet, onRename, onDelete }: {
  sheet: Worksheet
  onRename: () => void
  onDelete: () => void
}) {
  const [isOpen, setIsOpen] = useState(false)
  return (
    <Popup
      isOpen={isOpen}
      onClose={() => setIsOpen(false)}
      placement="top-start"
      content={() => (
        <div className={styles.actions} aria-label={`Actions for ${sheet.name}`}>
          <Button appearance="subtle" onClick={() => { setIsOpen(false); onRename() }}>Rename</Button>
          <Button appearance="subtle" onClick={() => { setIsOpen(false); onDelete() }}>Delete</Button>
        </div>
      )}
      trigger={(triggerProps) => (
        <Button {...triggerProps} appearance="subtle" spacing="compact"
          aria-label={`Actions for ${sheet.name}`} aria-expanded={isOpen} aria-haspopup="dialog"
          onClick={() => setIsOpen(!isOpen)}>
          <span aria-hidden="true">⋯</span>
        </Button>
      )}
    />
  )
}

export function WorksheetTabs({ sheet, isChoosing, onOpenSheet, onAdd, sheetButtonRef,
  worksheets, onSelectSheet, onRenameSheet, onDeleteSheet }: Props) {
  const tabs = worksheets ?? (sheet ? [sheet] : [])
  const stripRef = useRef<HTMLDivElement>(null)
  const tabListRef = useRef<HTMLDivElement>(null)
  const activeTabRef = useRef<HTMLDivElement>(null)
  const [canScroll, setCanScroll] = useState({ left: false, right: false })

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
        <IconButton appearance="subtle" icon={AddIcon} label="Add worksheet"
          isSelected={isChoosing} aria-expanded={isChoosing} aria-controls="worksheet-content" onClick={onAdd} />
      </div>
      <div className={styles.strip} ref={stripRef} onScroll={updateScroll}>
        <div className={styles.tabs} ref={tabListRef}>
          {tabs.map((tab) => (
            <div className={tab.id === sheet?.id && !isChoosing ? `${styles.tab} ${styles.selectedTab}` : styles.tab}
              key={tab.id} ref={tab.id === sheet?.id ? activeTabRef : undefined}
              onFocus={event => revealTab(event.currentTarget)}>
              <Button
                ref={tab.id === sheet?.id ? sheetButtonRef : undefined}
                appearance="subtle"
                aria-current={tab.id === sheet?.id && !isChoosing ? 'page' : undefined}
                aria-controls="worksheet-content"
                onClick={() => onSelectSheet ? onSelectSheet(tab.id) : onOpenSheet()}
              >
                {tab.name}
              </Button>
              {onRenameSheet && onDeleteSheet && (
                <WorksheetActions sheet={tab}
                  onRename={() => onRenameSheet(tab.id)} onDelete={() => onDeleteSheet(tab.id)} />
              )}
            </div>
          ))}
        </div>
      </div>
      <IconButton appearance="subtle" icon={ChevronRightIcon} label="Scroll worksheets right"
        isDisabled={!canScroll.right} onClick={() => scrollTabs(1)} />
      {tabs.length > 0 && <span className={styles.count}>{tabs.length} {tabs.length === 1 ? 'sheet' : 'sheets'}</span>}
    </nav>
  )
}
