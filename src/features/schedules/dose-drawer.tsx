'use client'

import { X } from 'lucide-react'
import { useRef, type ReactNode, type RefObject } from 'react'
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

// Every dismissal path (swipe, Close, backdrop, Escape) discards the draft through onClose and
// never saves. While a save is pending, all of them are refused; a refused swipe snaps back.
export function DoseDrawer({
  open,
  saving,
  triggerId,
  type,
  title,
  description,
  layout = 'record',
  titleRef: givenTitleRef,
  initialFocus,
  finalFocus,
  onClose,
  children,
  footer,
}: {
  open: boolean
  saving: boolean
  triggerId: string
  type: MedicineType
  title: string
  description: string
  /** A scheduled dose's drawer puts the Type tile, title and Close on one row (515·A1). */
  layout?: 'record' | 'review'
  /** Lets the caller move focus to the title. */
  titleRef?: RefObject<HTMLHeadingElement | null>
  /** Replaces the title as the open target when it returns an element. */
  initialFocus?: () => HTMLElement | null
  finalFocus?: RefObject<HTMLElement | null>
  onClose: () => void
  children: ReactNode
  footer?: ReactNode
}) {
  // The title takes focus on open, so nothing is chosen for her.
  const ownTitleRef = useRef<HTMLHeadingElement>(null)
  const titleRef = givenTitleRef ?? ownTitleRef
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
        onClose()
      }}
    >
      <DrawerContent
        footer={footer}
        initialFocus={() => initialFocus?.() ?? titleRef.current}
        finalFocus={finalFocus}
      >
        <DrawerHeader
          className={
            layout === 'review'
              ? 'flex-row items-center gap-3'
              : 'grid grid-cols-[1fr_auto] items-center gap-3.5'
          }
        >
          <TypeTile type={type} size={layout === 'review' ? 'md' : 'lg'} />
          <div
            className={
              layout === 'review'
                ? 'flex min-w-0 flex-1 flex-col gap-0.5 wrap-break-word'
                : 'order-3 col-span-full flex min-w-0 flex-col gap-0.75 wrap-break-word'
            }
          >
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
      </DrawerContent>
    </Drawer>
  )
}
