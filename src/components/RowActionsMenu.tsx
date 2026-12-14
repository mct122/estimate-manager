'use client'

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'

export type RowAction = {
  key: string
  label: string
  onSelect: () => void
  danger?: boolean
}

type Props = {
  /** Accessible name of the "…" button, e.g. "More actions for Corporate site". */
  label: string
  actions: RowAction[]
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Items stay focusable but do nothing while another action runs. */
  disabled?: boolean
}

/** Space kept between the menu and the edge of the window, in CSS px. */
const EDGE = 8
const GAP = 4

/**
 * A "…" menu button for secondary row actions (WAI-ARIA menu button pattern).
 * Enter, Space and ArrowDown open it on the first item, ArrowUp on the last;
 * arrows, Home and End move; Escape closes and returns focus to the button;
 * Tab and a click outside close it. The parent owns `open`, so only one menu
 * on the page is open at a time.
 *
 * The menu is `position: fixed`, placed from the button's box, so the table's
 * horizontal scroll area cannot clip it and opening it never moves the layout.
 */
export default function RowActionsMenu({ label, actions, open, onOpenChange, disabled }: Props) {
  const id = useId()
  const menuId = `row-menu-${id}`
  const buttonRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLUListElement>(null)
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([])
  const [focusIndex, setFocusIndex] = useState<number | null>(null)

  const place = useCallback(() => {
    const button = buttonRef.current
    const menu = menuRef.current
    if (!button || !menu) return
    const box = button.getBoundingClientRect()
    const width = menu.offsetWidth
    const height = menu.offsetHeight
    const vw = document.documentElement.clientWidth || window.innerWidth
    const vh = window.innerHeight
    // Right edges line up (the button is the last thing in the row); stay inside the window.
    let left = box.right - width
    left = Math.max(EDGE, Math.min(left, vw - width - EDGE))
    // Below the button when it fits, otherwise above it.
    let top = box.bottom + GAP
    if (top + height > vh - EDGE && box.top - GAP - height >= EDGE) top = box.top - GAP - height
    top = Math.max(EDGE, Math.min(top, vh - height - EDGE))
    // Written straight to the element (not state), so it is placed before the
    // first paint and is focusable at once.
    menu.style.top = `${top}px`
    menu.style.left = `${left}px`
  }, [])

  useLayoutEffect(() => {
    if (open) place()
  }, [open, place])

  // Follow the button while the page or the table scrolls, and on resize.
  useEffect(() => {
    if (!open) return
    window.addEventListener('scroll', place, true)
    window.addEventListener('resize', place)
    return () => {
      window.removeEventListener('scroll', place, true)
      window.removeEventListener('resize', place)
    }
  }, [open, place])

  // A press anywhere outside the button and the menu closes it.
  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: Event) => {
      const target = event.target as Node | null
      if (target && (menuRef.current?.contains(target) || buttonRef.current?.contains(target))) return
      onOpenChange(false)
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('mousedown', onPointerDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('mousedown', onPointerDown)
    }
  }, [open, onOpenChange])

  // Move focus once the menu is shown.
  useEffect(() => {
    if (open && focusIndex !== null) itemRefs.current[focusIndex]?.focus()
  }, [open, focusIndex])

  const openAt = (index: number) => {
    setFocusIndex(index)
    onOpenChange(true)
  }
  const close = (returnFocus: boolean) => {
    onOpenChange(false)
    setFocusIndex(null)
    if (returnFocus) buttonRef.current?.focus()
  }

  const last = actions.length - 1

  const onButtonKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      openAt(0)
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      openAt(last)
    } else if (event.key === 'Escape' && open) {
      event.preventDefault()
      close(true)
    }
    // Enter and Space reach onClick as a native button click.
  }

  const onMenuKeyDown = (event: React.KeyboardEvent<HTMLUListElement>) => {
    const current = itemRefs.current.findIndex((el) => el === document.activeElement)
    const move = (index: number) => {
      event.preventDefault()
      setFocusIndex(index)
      itemRefs.current[index]?.focus()
    }
    switch (event.key) {
      case 'ArrowDown':
        move(current < 0 || current === last ? 0 : current + 1)
        break
      case 'ArrowUp':
        move(current <= 0 ? last : current - 1)
        break
      case 'Home':
      case 'PageUp':
        move(0)
        break
      case 'End':
      case 'PageDown':
        move(last)
        break
      case 'Escape':
        event.preventDefault()
        close(true)
        break
      case 'Tab':
        // Tab carries on from the button, so focus lands on the next control in the page.
        close(true)
        break
    }
  }

  const select = (action: RowAction) => {
    if (disabled) return
    close(true)
    action.onSelect()
  }

  return (
    <div className="row-menu-wrap">
      <button
        ref={buttonRef}
        type="button"
        className="btn btn-ghost btn-sm row-menu-button"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        onClick={() => (open ? close(false) : openAt(0))}
        onKeyDown={onButtonKeyDown}
      >
        <svg aria-hidden="true" focusable="false" width="18" height="18" viewBox="0 0 18 18" className="row-menu-dots">
          <circle cx="3.5" cy="9" r="1.6" fill="currentColor" />
          <circle cx="9" cy="9" r="1.6" fill="currentColor" />
          <circle cx="14.5" cy="9" r="1.6" fill="currentColor" />
        </svg>
      </button>
      <ul
        ref={menuRef}
        id={menuId}
        role="menu"
        aria-label={label}
        className="row-menu"
        hidden={!open}
        onKeyDown={onMenuKeyDown}
      >
        {actions.map((action, index) => (
          <li key={action.key} role="none">
            <button
              ref={(el) => {
                itemRefs.current[index] = el
              }}
              type="button"
              role="menuitem"
              tabIndex={-1}
              aria-disabled={disabled || undefined}
              className={`row-menu-item${action.danger ? ' row-menu-item-danger' : ''}`}
              onClick={() => select(action)}
            >
              {action.label}
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}
