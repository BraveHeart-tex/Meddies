import { cn } from '@/lib/utils'

/**
 * Colors the iOS status bar in the installed app. iOS copies the background color of the topmost
 * short fixed element at the top edge, follows it while it animates, and keeps the last color when
 * only full-height layers cover that edge. A full-screen layer over another band needs its own.
 * The band must be over 10px tall, and stays inside the top padding so it never covers a header.
 */
export function StatusBarBand({ className }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        'pointer-events-none fixed inset-x-0 top-0 hidden h-[calc(0.75rem+env(safe-area-inset-top,0px))] bg-background [@media(display-mode:standalone)]:block',
        className,
      )}
    />
  )
}
