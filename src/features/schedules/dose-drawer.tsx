'use client'

import { X } from 'lucide-react'
import { useRef, useState, type ReactNode, type RefObject } from 'react'
import { Button } from '@/components/ui/button'
import {
  Drawer,
  DrawerClose,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
} from '@/components/ui/drawer'
import { TypeTile } from '@/features/medicines/type-tile'
import type { MedicineType } from '@/lib/quantity-policy'
import { DiscardDoseChanges, type UnsavedDose } from './discard-dose-changes'

/** Whether a Reminder link's drawer took over focus, so the drawer it replaced leaves it there. */
export function openDrawerHasFocus() {
  return !!document.activeElement?.closest('[role="dialog"][data-open]')
}

// Every dismissal path (swipe, Close, backdrop, Escape) discards the draft through onClose and
// never saves. With unsaved changes each one stays open and asks first (715·A9); while a save is
// pending, all of them are refused. A refused swipe snaps back.
export function DoseDrawer({
  open,
  saving,
  triggerId,
  type,
  title,
  description,
  titleRef: givenTitleRef,
  initialFocus,
  finalFocus,
  onClose,
  children,
  footer,
  unsaved,
}: {
  open: boolean
  saving: boolean
  triggerId: string
  type?: MedicineType
  title: string
  description: string
  /** Lets the caller move focus to the title. */
  titleRef?: RefObject<HTMLHeadingElement | null>
  /** Replaces the title as the open target when it returns an element. */
  initialFocus?: () => HTMLElement | null
  finalFocus?: RefObject<HTMLElement | null>
  onClose: () => void
  children: ReactNode
  footer?: ReactNode
  /** What a dismissal would drop; without it the drawer closes at once. */
  unsaved?: UnsavedDose | null
}) {
  // The title takes focus on open, so nothing is chosen for her.
  const ownTitleRef = useRef<HTMLHeadingElement>(null)
  const titleRef = givenTitleRef ?? ownTitleRef
  const [asking, setAsking] = useState(false)
  // A closed drawer, or one whose changes went, has nothing left to ask about.
  if (asking && (!open || !unsaved)) setAsking(false)
  return (
    <Drawer
      open={open}
      triggerId={triggerId}
      disablePointerDismissal={saving}
      onOpenChange={(next, eventDetails) => {
        if (next) return
        if (saving) {
          eventDetails.cancel()
          return
        }
        if (unsaved) {
          eventDetails.cancel()
          setAsking(true)
          return
        }
        onClose()
      }}
    >
      <DrawerContent
        footer={footer}
        initialFocus={() => initialFocus?.() ?? titleRef.current}
        finalFocus={
          finalFocus && (() => (openDrawerHasFocus() ? false : (finalFocus.current ?? true)))
        }
      >
        <DrawerHeader className="flex-row items-center gap-3">
          {type && <TypeTile type={type} size="md" />}
          <div className="flex min-w-0 flex-1 flex-col gap-0.5 wrap-break-word">
            <DrawerTitle
              ref={titleRef}
              tabIndex={-1}
              className="[overflow-wrap:anywhere] text-[1.4375rem] leading-[1.1] outline-none"
            >
              {title}
            </DrawerTitle>
            <DrawerDescription>{description}</DrawerDescription>
          </div>
          <DrawerClose
            disabled={saving}
            render={<Button variant="outline" size="icon" className="rounded-full border-border" />}
            aria-label="Close dose details"
          >
            <X aria-hidden="true" data-icon="inline-start" />
          </DrawerClose>
        </DrawerHeader>
        {children}
        {asking && unsaved && (
          <DiscardDoseChanges
            unsaved={unsaved}
            titleRef={titleRef}
            onKeepEditing={() => setAsking(false)}
            onDiscard={() => {
              setAsking(false)
              onClose()
            }}
          />
        )}
      </DrawerContent>
    </Drawer>
  )
}
