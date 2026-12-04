'use client'

import * as React from 'react'
import { Drawer as DrawerPrimitive } from '@base-ui/react/drawer'
import { StatusBarBand } from '@/components/ui/status-bar-band'
import { cn } from '@/lib/utils'

type DrawerContextProps = {
  hasSnapPoints: boolean
  modal: DrawerPrimitive.Root.Props['modal']
  showSwipeHandle: boolean
  swipeDirection: NonNullable<DrawerPrimitive.Root.Props['swipeDirection']>
}

const DrawerContext = React.createContext<DrawerContextProps | null>(null)

function useDrawer() {
  const context = React.useContext(DrawerContext)

  if (!context) {
    throw new Error('useDrawer must be used within a Drawer.')
  }

  return context
}

// Bottom drawers hold form fields, so every drawer keeps focused fields above the software
// keyboard through Base UI's VirtualKeyboardProvider, and DrawerContent rests on the keyboard
// through Base UI's `--drawer-keyboard-inset`, so the primary action stays reachable.
function Drawer({
  modal = true,
  showSwipeHandle = true,
  snapPoints,
  swipeDirection = 'down',
  children,
  ...props
}: Omit<DrawerPrimitive.Root.Props, 'children'> & {
  children?: React.ReactNode
  showSwipeHandle?: boolean
}) {
  const hasSnapPoints = snapPoints != null && snapPoints.length > 0
  const contextValue = React.useMemo(
    () => ({ hasSnapPoints, modal, showSwipeHandle, swipeDirection }),
    [hasSnapPoints, modal, showSwipeHandle, swipeDirection],
  )

  return (
    <DrawerContext.Provider value={contextValue}>
      <DrawerPrimitive.Root
        data-slot="drawer"
        modal={modal}
        snapPoints={snapPoints}
        swipeDirection={swipeDirection}
        {...props}
      >
        <DrawerPrimitive.VirtualKeyboardProvider>
          {children}
        </DrawerPrimitive.VirtualKeyboardProvider>
      </DrawerPrimitive.Root>
    </DrawerContext.Provider>
  )
}

function DrawerPortal({ ...props }: DrawerPrimitive.Portal.Props) {
  return <DrawerPrimitive.Portal data-slot="drawer-portal" {...props} />
}

function DrawerClose({ ...props }: DrawerPrimitive.Close.Props) {
  return <DrawerPrimitive.Close data-slot="drawer-close" {...props} />
}

// Cozy Care scrim: cocoa at 48%, no blur. It fades with swipe progress while dragging. On iOS
// Safari it is absolute so it covers the visual viewport; see the body rule in global.css.
// The scrim is a pseudo-element so the backdrop has no stacking context. The status bar band can
// then share its swipe progress and still sit above the drawer viewport, where iOS reads it.
function DrawerOverlay({ className, ...props }: DrawerPrimitive.Backdrop.Props) {
  return (
    <DrawerPrimitive.Backdrop
      data-slot="drawer-overlay"
      className={cn(
        // State, shared by the scrim and the band.
        '[--scrim-duration:320ms] [--scrim-level:max(var(--drawer-overlay-min-opacity,0),calc(1-var(--drawer-swipe-progress)))] data-ending-style:pointer-events-none data-ending-style:[--scrim-duration:calc(var(--drawer-swipe-strength)*320ms)] data-ending-style:[--scrim-level:0] data-snap-points:[--drawer-overlay-min-opacity:0.5] data-starting-style:[--scrim-level:0] data-swiping:[--scrim-duration:0ms]',
        // Scrim.
        'select-none before:fixed before:inset-0 before:z-50 before:min-h-dvh before:bg-drawer-scrim before:opacity-(--scrim-level) before:transition-opacity before:duration-(--scrim-duration) before:ease-calm motion-reduce:before:transition-none supports-[-webkit-touch-callout:none]:before:absolute',
        className,
      )}
      {...props}
    >
      <StatusBarBand className="z-51 bg-[color-mix(in_srgb,var(--color-drawer-scrim-on-background)_calc(var(--scrim-level)*100%),var(--color-background))] transition-colors duration-(--scrim-duration) ease-calm motion-reduce:transition-none" />
    </DrawerPrimitive.Backdrop>
  )
}

function DrawerSwipeHandle({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="drawer-swipe-handle"
      aria-hidden="true"
      className={cn(
        'relative z-10 flex shrink-0 cursor-grab transition-opacity duration-200 group-data-nested-drawer-open/drawer-popup:opacity-0 group-data-nested-drawer-swiping/drawer-popup:opacity-100 group-data-[swipe-axis=x]/drawer-popup:h-full group-data-[swipe-axis=x]/drawer-popup:w-3 group-data-[swipe-axis=x]/drawer-popup:items-center group-data-[swipe-axis=y]/drawer-popup:w-full group-data-[swipe-axis=y]/drawer-popup:justify-center group-data-[swipe-direction=down]/drawer-popup:pt-2.5 group-data-[swipe-direction=left]/drawer-popup:order-last group-data-[swipe-direction=left]/drawer-popup:justify-start group-data-[swipe-direction=right]/drawer-popup:justify-end group-data-[swipe-direction=up]/drawer-popup:order-last group-data-[swipe-direction=up]/drawer-popup:pb-2.5 after:block after:shrink-0 after:rounded-full after:bg-drawer-handle group-data-[swipe-axis=x]/drawer-popup:after:h-10 group-data-[swipe-axis=x]/drawer-popup:after:w-1.25 group-data-[swipe-axis=y]/drawer-popup:after:h-1.25 group-data-[swipe-axis=y]/drawer-popup:after:w-10 active:cursor-grabbing',
        className,
      )}
      {...props}
    />
  )
}

// The keyboard covers the bottom safe area, so the last block's padding shrinks while it is open.
const safeAreaBottom =
  'pb-[max(1.5rem,calc(1.5rem+env(safe-area-inset-bottom,0px)-var(--drawer-keyboard-inset,0px)))]'

function DrawerContent({
  className,
  children,
  footer,
  ...props
}: DrawerPrimitive.Popup.Props & {
  /** Pinned below the scroll body, outside it, so its actions stay visible while content scrolls. */
  footer?: React.ReactNode
}) {
  const { hasSnapPoints, modal, showSwipeHandle, swipeDirection } = useDrawer()
  const swipeAxis = swipeDirection === 'down' || swipeDirection === 'up' ? 'y' : 'x'

  return (
    <DrawerPortal data-slot="drawer-portal">
      {modal === true && <DrawerOverlay data-snap-points={hasSnapPoints ? '' : undefined} />}
      <DrawerPrimitive.Viewport
        data-slot="drawer-viewport"
        data-modal={modal}
        className="pointer-events-none fixed inset-0 z-50 select-none data-[modal=true]:pointer-events-auto"
      >
        <DrawerPrimitive.Popup
          data-slot="drawer-popup"
          data-swipe-axis={swipeAxis}
          data-snap-points={hasSnapPoints ? '' : undefined}
          className={cn(
            // Base: Cozy Care cream surface, cocoa text, drawer radius and warm shadow.
            'group/drawer-popup pointer-events-auto fixed z-50 m-(--drawer-inset,0px) flex h-(--drawer-content-height) max-h-(--drawer-content-max-height,none) min-h-0 w-(--drawer-content-width,auto) transform-[translate3d(var(--translate-x,0px),var(--translate-y,0px),0)_scale(var(--stack-scale))] flex-col bg-background text-base text-foreground shadow-drawer transition-[transform,height,opacity,filter] duration-320 ease-calm will-change-transform outline-none select-none [interpolate-size:allow-keywords] motion-reduce:transition-none data-[swipe-direction=down]:rounded-t-4xl data-[swipe-direction=left]:rounded-r-4xl data-[swipe-direction=right]:rounded-l-4xl data-[swipe-direction=up]:rounded-b-4xl',
            // Nested.
            'data-nested-drawer-open:overflow-hidden data-nested-drawer-open:brightness-95',
            // Bleed: fills the gap below the drawer when it is pulled past its resting edge.
            'after:pointer-events-none after:absolute after:bg-(--drawer-bleed-background,var(--color-background)) data-[swipe-axis=x]:after:inset-y-0 data-[swipe-axis=x]:after:w-(--bleed) data-[swipe-axis=y]:after:inset-x-0 data-[swipe-axis=y]:after:h-(--bleed) data-[swipe-direction=down]:after:top-full data-[swipe-direction=left]:after:right-full data-[swipe-direction=right]:after:left-full data-[swipe-direction=up]:after:bottom-full',
            // Sizing: content height, capped below the top of the viewport and at a readable width.
            // A bottom drawer sits on the software keyboard and its cap shrinks by the keyboard inset,
            // so content that fits above the keyboard shows whole, footer included, and taller
            // content scrolls to its end above it. The inset is not animated: Base UI measures the
            // lifted frame in the same pass that sets it.
            '[--drawer-content-height:var(--drawer-height,auto)] data-[swipe-axis=x]:[--drawer-content-width:75%] data-[swipe-axis=y]:[--drawer-content-max-height:calc(100dvh-6rem-var(--drawer-keyboard-inset,0px))] data-[swipe-axis=y]:data-snap-points:[--drawer-content-height:100dvh] data-[swipe-axis=x]:sm:[--drawer-content-width:24rem]',
            // Stack.
            '[--bleed:3rem] [--peek:1rem] [--stack-height:var(--drawer-frontmost-height,var(--drawer-height,0px))] [--stack-peek-offset:max(0px,calc((var(--nested-drawers)-var(--stack-progress))*var(--peek)))] [--stack-progress:clamp(0,var(--drawer-swipe-progress),1)] [--stack-scale-base:max(0,calc(1-(var(--nested-drawers)*var(--stack-step))))] [--stack-scale:clamp(0,calc(var(--stack-scale-base)+(var(--stack-step)*var(--stack-progress))),1)] [--stack-shrink:calc(1-var(--stack-scale))] [--stack-step:0.05]',
            // Transitions: release speed follows the swipe strength.
            'data-ending-style:transform-(--closed-transform) data-ending-style:opacity-[0.9999] data-ending-style:duration-[calc(var(--drawer-swipe-strength)*320ms)] data-nested-drawer-swiping:duration-0 data-ending-style:data-nested-drawer-swiping:duration-[calc(var(--drawer-swipe-strength)*320ms)] data-starting-style:transform-(--closed-transform) data-swiping:duration-0 data-ending-style:data-swiping:duration-[calc(var(--drawer-swipe-strength)*320ms)]',
            // Axis: y.
            'data-[swipe-axis=y]:inset-x-0 data-[swipe-axis=y]:mx-auto data-[swipe-axis=y]:max-w-2xl data-[swipe-axis=y]:data-nested-drawer-open:h-(--stack-height)',
            // Axis: x.
            'data-[swipe-axis=x]:inset-y-0 data-[swipe-axis=x]:flex-row',
            // Direction: down.
            'data-[swipe-direction=down]:bottom-(--drawer-keyboard-inset,0px) data-[swipe-direction=down]:origin-bottom data-[swipe-direction=down]:[--closed-transform:translate3d(0,calc(100%+var(--drawer-inset,0px)+2px),0)] data-[swipe-direction=down]:[--translate-y:calc(var(--drawer-snap-point-offset,0px)+var(--drawer-swipe-movement-y)-var(--stack-peek-offset)-(var(--stack-shrink)*var(--stack-height)))]',
            // Direction: up.
            'data-[swipe-direction=up]:top-0 data-[swipe-direction=up]:origin-top data-[swipe-direction=up]:[--closed-transform:translate3d(0,calc(-100%-var(--drawer-inset,0px)-2px),0)] data-[swipe-direction=up]:[--translate-y:calc(var(--drawer-snap-point-offset,0px)+var(--drawer-swipe-movement-y)+var(--stack-peek-offset)+(var(--stack-shrink)*var(--stack-height)))]',
            // Direction: left.
            'data-[swipe-direction=left]:left-0 data-[swipe-direction=left]:origin-left data-[swipe-direction=left]:[--closed-transform:translate3d(calc(-100%-var(--drawer-inset,0px)-2px),0,0)] data-[swipe-direction=left]:[--translate-x:calc(var(--drawer-swipe-movement-x)+var(--stack-peek-offset)+(var(--stack-shrink)*100%))]',
            // Direction: right.
            'data-[swipe-direction=right]:right-0 data-[swipe-direction=right]:origin-right data-[swipe-direction=right]:[--closed-transform:translate3d(calc(100%+var(--drawer-inset,0px)+2px),0,0)] data-[swipe-direction=right]:[--translate-x:calc(var(--drawer-swipe-movement-x)-var(--stack-peek-offset)-(var(--stack-shrink)*100%))]',
            className,
          )}
          {...props}
        >
          {showSwipeHandle && <DrawerSwipeHandle />}
          {/* The scroll body. Touch drags swipe the drawer only once it is scrolled to the top. */}
          <DrawerPrimitive.Content
            data-slot="drawer-content"
            className={cn(
              'flex min-h-0 flex-1 flex-col gap-4.5 overflow-y-auto overscroll-contain rounded-[inherit] px-5 transition-opacity duration-320 ease-calm select-text group-data-nested-drawer-open/drawer-popup:opacity-0 group-data-nested-drawer-swiping/drawer-popup:opacity-100 group-data-swiping/drawer-popup:select-none group-data-[swipe-direction=down]/drawer-popup:pt-4.5 motion-reduce:transition-none',
              footer ? 'pb-4.5' : safeAreaBottom,
            )}
          >
            {children}
          </DrawerPrimitive.Content>
          {footer && (
            <div
              data-slot="drawer-footer"
              className={cn(
                'flex shrink-0 flex-col gap-1.5 bg-background px-5 pt-3',
                safeAreaBottom,
              )}
            >
              {footer}
            </div>
          )}
        </DrawerPrimitive.Popup>
      </DrawerPrimitive.Viewport>
    </DrawerPortal>
  )
}

function DrawerHeader({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="drawer-header"
      className={cn('flex shrink-0 flex-col gap-0.75', className)}
      {...props}
    />
  )
}

function DrawerTitle({ className, ...props }: DrawerPrimitive.Title.Props) {
  return (
    <DrawerPrimitive.Title
      data-slot="drawer-title"
      className={cn('font-heading text-title font-extrabold text-foreground', className)}
      {...props}
    />
  )
}

function DrawerDescription({ className, ...props }: DrawerPrimitive.Description.Props) {
  return (
    <DrawerPrimitive.Description
      data-slot="drawer-description"
      className={cn('text-body-sm font-semibold text-muted-foreground', className)}
      {...props}
    />
  )
}

export {
  Drawer,
  DrawerPortal,
  DrawerOverlay,
  DrawerSwipeHandle,
  DrawerClose,
  DrawerContent,
  DrawerHeader,
  DrawerTitle,
  DrawerDescription,
}
